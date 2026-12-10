import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import {
  AttemptResult,
  calculateTournamentAttemptCounts,
  evaluateTournamentAttempts,
  getTournamentDateKey,
} from '@archers-legion/shared';
import { db, FieldValue, FUNCTIONS_REGION } from '../lib/firebase';
import { writeAuditLog } from '../lib/audit';

function getAttemptDateKey(createdAt: unknown, fallback: string): string {
  const toDate = (createdAt as { toDate?: () => Date } | undefined)?.toDate;
  if (typeof toDate !== 'function') return fallback;
  const date = toDate.call(createdAt);
  return date instanceof Date && Number.isFinite(date.getTime())
    ? getTournamentDateKey(date)
    : fallback;
}

export const onTournamentAttemptCreated = onDocumentCreated(
  {
    document: 'sports/{sportId}/tournaments/{tournamentId}/entries/{playerId}/attempts/{attemptId}',
    region: FUNCTIONS_REGION,
  },
  async (event) => {
    const snap = event.data;
    if (!snap) return;

    const { sportId, tournamentId, playerId, attemptId } = event.params;
    const tournamentRef = db
      .collection('sports')
      .doc(sportId)
      .collection('tournaments')
      .doc(tournamentId);
    const entryRef = tournamentRef.collection('entries').doc(playerId);

    const txResult = await db.runTransaction(async (tx) => {
      const [freshAttempt, tSnap, tiersSnap, entrySnap, allAttemptsSnap] =
        await Promise.all([
          tx.get(snap.ref),
          tx.get(tournamentRef),
          tx.get(tournamentRef.collection('tiers').orderBy('orderIndex', 'asc')),
          tx.get(entryRef),
          tx.get(entryRef.collection('attempts').orderBy('createdAt', 'asc')),
        ]);

      if (!freshAttempt.exists || !entrySnap.exists || !tSnap.exists) {
        return { processed: false as const };
      }

      const attData = freshAttempt.data()!;
      if (typeof attData.rejected === 'boolean') {
        return { processed: false as const };
      }

      const result = attData.result as AttemptResult;
      const actorUid = typeof attData.by === 'string' ? attData.by : 'unknown';
      const dateKey = getAttemptDateKey(attData.createdAt, String(attData.date ?? ''));

      if (tSnap.data()?.status !== 'live') {
        tx.update(snap.ref, {
          rejected: true,
          rejectReason: 'Tournament is not live.',
          at: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
        return { processed: true as const, rejected: true, result, actorUid };
      }

      const tiers = tiersSnap.docs.map((d) => ({
        id: d.id,
        orderIndex: Number(d.data().orderIndex ?? 0),
      }));
      const totalRoundsPerDay = Number(tSnap.data()?.totalRoundsPerDay ?? 1);

      const acceptedAttempts = allAttemptsSnap.docs
        .filter((d) => d.id !== attemptId && d.data().rejected === false)
        .map((d) => ({
          tierId: String(d.data().tierId ?? ''),
          date: getAttemptDateKey(d.data().createdAt, String(d.data().date ?? '')),
          result: d.data().result as AttemptResult,
        }));

      const evaluation = evaluateTournamentAttempts(
        tiers,
        totalRoundsPerDay,
        dateKey,
        acceptedAttempts,
        {
          tierId: String(attData.tierId ?? ''),
          date: dateKey,
          result,
        }
      );

      if (!evaluation.valid) {
        tx.update(snap.ref, {
          rejected: true,
          rejectReason: evaluation.reason,
          at: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
        return { processed: true as const, rejected: true, result, actorUid };
      }

      tx.update(snap.ref, {
        date: dateKey,
        rejected: false,
        rejectReason: null,
        at: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      const counts = calculateTournamentAttemptCounts([
        ...acceptedAttempts,
        { result },
      ]);

      tx.update(entryRef, {
        currentTierId: evaluation.state.currentTierId,
        status: evaluation.state.status,
        staged: evaluation.state.staged,
        roundsUsedToday: evaluation.state.roundsUsedToday,
        ...counts,
        updatedAt: FieldValue.serverTimestamp(),
      });

      tx.set(
        entryRef.collection('days').doc(dateKey),
        {
          roundsUsed: evaluation.state.roundsUsedToday,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

      return { processed: true as const, rejected: false, result, actorUid };
    });

    if (txResult.processed) {
      await writeAuditLog({
        sportId,
        action:
          txResult.result === 'attempt_undo'
            ? 'tournament_attempt_undone'
            : 'tournament_attempt_recorded',
        actorUid: txResult.actorUid,
        actorRole: 'admin',
        targetPath: `sports/${sportId}/tournaments/${tournamentId}/entries/${playerId}/attempts/${attemptId}`,
        metadata: { rejected: txResult.rejected },
      });
    }
  }
);
