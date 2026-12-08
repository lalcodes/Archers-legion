import { onCall, HttpsError } from 'firebase-functions/v2/https';
import {
  EnsurePlayerProfileInputSchema,
  normalizePhone,
} from '@archers-legion/shared';
import { db, FieldValue, FUNCTIONS_REGION } from '../lib/firebase';
import { requireAuth } from '../lib/auth';
import { writeAuditLog } from '../lib/audit';

/**
 * Idempotently creates or links a player's global `users/{uid}` profile,
 * `sports/{sportId}/members/{uid}` membership (role: 'player'), and
 * `sports/{sportId}/players/{playerId}` record after Phone OTP sign-in.
 *
 * Security:
 * - Enforces App Check
 * - Verifies token with `checkRevoked: true`
 * - Requires `sign_in_provider === 'phone'` and a verified `phone_number`
 * - Never overwrites an existing `admin` membership
 */
export const ensurePlayerProfile = onCall(
  {
    region: FUNCTIONS_REGION,
    enforceAppCheck: process.env.FUNCTIONS_EMULATOR !== 'true',
    maxInstances: 20,
  },
  async (request) => {
    const caller = await requireAuth(request, { checkRevoked: true });

    const signInProvider = caller.token.firebase?.sign_in_provider;
    const rawPhone = caller.token.phone_number;
    if (signInProvider !== 'phone' || typeof rawPhone !== 'string' || !rawPhone) {
      throw new HttpsError(
        'failed-precondition',
        'Phone authentication is required for player onboarding.'
      );
    }

    const parsedInput = EnsurePlayerProfileInputSchema.safeParse(request.data);
    if (!parsedInput.success) {
      throw new HttpsError('invalid-argument', 'Invalid onboarding request.');
    }

    const { sportId, name } = parsedInput.data;
    const { playerId, e164 } = normalizePhone(rawPhone);

    const sportRef = db.collection('sports').doc(sportId);
    const sportSnap = await sportRef.get();
    if (!sportSnap.exists) {
      throw new HttpsError('not-found', 'Sport not found.');
    }

    const userRef = db.collection('users').doc(caller.uid);
    const memberRef = sportRef.collection('members').doc(caller.uid);
    const playerRef = sportRef.collection('players').doc(playerId);

    const outcome = await db.runTransaction(async (tx) => {
      const [userSnap, memberSnap, playerSnap] = await Promise.all([
        tx.get(userRef),
        tx.get(memberRef),
        tx.get(playerRef),
      ]);

      const resolvedName =
        name ??
        (userSnap.exists ? (userSnap.data()?.name as string | undefined) : undefined) ??
        (playerSnap.exists ? (playerSnap.data()?.name as string | undefined) : undefined) ??
        'Player';

      if (!userSnap.exists) {
        tx.set(userRef, {
          name: resolvedName,
          phone: e164,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      } else if (name && userSnap.data()?.name !== name) {
        tx.update(userRef, {
          name,
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      if (!memberSnap.exists) {
        tx.set(memberRef, {
          role: 'player',
          status: 'active',
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      } else if (memberSnap.data()?.status === 'suspended') {
        throw new HttpsError('permission-denied', 'Account is suspended.');
      }

      if (playerSnap.exists) {
        const existingUid = playerSnap.data()?.uid as string | null | undefined;
        if (existingUid && existingUid !== caller.uid) {
          throw new HttpsError(
            'failed-precondition',
            'This phone number is already linked to another account.'
          );
        }
        if (!existingUid) {
          tx.update(playerRef, {
            uid: caller.uid,
            historyBackfillComplete: false,
            updatedAt: FieldValue.serverTimestamp(),
          });
          return { action: 'player_linked' as const, needsBackfill: true };
        }
        return {
          action: null,
          needsBackfill: playerSnap.data()?.historyBackfillComplete !== true,
        };
      }

      tx.set(playerRef, {
        name: resolvedName,
        phone: e164,
        uid: caller.uid,
        source: 'self',
        historyBackfillComplete: false,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
      return { action: 'player_onboarded' as const, needsBackfill: true };
    });

    if (outcome.needsBackfill) {
      // Repair all historical check-ins and tournament entries for this verified phone.
      const sessionsSnap = await sportRef.collection('sessions').get();
      await Promise.all(
        sessionsSnap.docs.map(async (sessDoc) => {
          const checkinRef = sessDoc.ref.collection('checkins').doc(playerId);
          const checkinSnap = await checkinRef.get();
          if (checkinSnap.exists && !checkinSnap.data()?.playerUid) {
            await checkinRef.update({
              playerUid: caller.uid,
              updatedAt: FieldValue.serverTimestamp(),
            });
          }
        })
      );

      const tournamentsSnap = await sportRef.collection('tournaments').get();
      await Promise.all(
        tournamentsSnap.docs.map(async (tournamentDoc) => {
          const entryRef = tournamentDoc.ref.collection('entries').doc(playerId);
          const entrySnap = await entryRef.get();
          if (entrySnap.exists && !entrySnap.data()?.playerUid) {
            await entryRef.update({
              playerUid: caller.uid,
              updatedAt: FieldValue.serverTimestamp(),
            });
          }
        })
      );

      await playerRef.update({
        historyBackfillComplete: true,
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    if (outcome.action) {
      await writeAuditLog({
        sportId,
        action: outcome.action,
        actorUid: caller.uid,
        actorRole: 'player',
        targetPath: `sports/${sportId}/players/${playerId}`,
      });
    }

    return {
      uid: caller.uid,
      sportId,
      playerId,
    };
  }
);
