import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { EnrollTournamentPlayerSchema } from '@archers-legion/shared';
import { db, FieldValue, FUNCTIONS_REGION } from '../lib/firebase';
import { requireAuth, requireSportAdmin } from '../lib/auth';
import { writeAuditLog } from '../lib/audit';

export const enrollTournamentPlayer = onCall(
  {
    region: FUNCTIONS_REGION,
    enforceAppCheck: process.env.FUNCTIONS_EMULATOR !== 'true',
    maxInstances: 20,
  },
  async (request) => {
    const caller = await requireAuth(request, { checkRevoked: true });
    const parsed = EnrollTournamentPlayerSchema.safeParse(request.data);
    if (!parsed.success) {
      throw new HttpsError('invalid-argument', 'Invalid enrollment request.');
    }

    const { sportId, tournamentId, playerId } = parsed.data;
    await requireSportAdmin(caller.uid, sportId);

    const sportRef = db.collection('sports').doc(sportId);
    const tournamentRef = sportRef.collection('tournaments').doc(tournamentId);
    const playerRef = sportRef.collection('players').doc(playerId);
    const entryRef = tournamentRef.collection('entries').doc(playerId);

    const [tSnap, tiersSnap, playerSnap, entrySnap] = await Promise.all([
      tournamentRef.get(),
      tournamentRef.collection('tiers').orderBy('orderIndex', 'asc').limit(1).get(),
      playerRef.get(),
      entryRef.get(),
    ]);

    if (!tSnap.exists) {
      throw new HttpsError('not-found', 'Tournament not found.');
    }
    if (tiersSnap.empty) {
      throw new HttpsError('failed-precondition', 'Tournament has no tiers.');
    }
    if (!playerSnap.exists) {
      throw new HttpsError('not-found', 'Player not found.');
    }
    if (entrySnap.exists) {
      return { enrolled: true, alreadyEnrolled: true, playerId };
    }

    const firstTierId = tiersSnap.docs[0].id;
    const playerUid = (playerSnap.data()?.uid as string | null) ?? null;

    await entryRef.set({
      sportId,
      tournamentId,
      playerUid,
      currentTierId: firstTierId,
      status: 'active',
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    await writeAuditLog({
      sportId,
      action: 'tournament_enrolled',
      actorUid: caller.uid,
      actorRole: 'admin',
      targetPath: `sports/${sportId}/tournaments/${tournamentId}/entries/${playerId}`,
    });

    return { enrolled: true, alreadyEnrolled: false, playerId };
  }
);
