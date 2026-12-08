import { onDocumentUpdated } from 'firebase-functions/v2/firestore';
import { evaluateRoundEvents, RoundEventType } from '@archers-legion/shared';
import { db, FieldValue, FUNCTIONS_REGION } from '../lib/firebase';

/**
 * When `roundsPerPlayer` is edited on a session, recomputes `roundsAllotted`,
 * `roundsRemaining`, and `status` for all already checked-in players.
 */
export const onSessionUpdated = onDocumentUpdated(
  {
    document: 'sports/{sportId}/sessions/{sessionId}',
    region: FUNCTIONS_REGION,
  },
  async (event) => {
    const before = event.data?.before.data();
    const after = event.data?.after.data();
    if (!before || !after) return;

    const newRoundsPerPlayer = Number(after.roundsPerPlayer ?? 0);
    if (before.roundsPerPlayer === newRoundsPerPlayer || newRoundsPerPlayer < 1) {
      return;
    }

    const checkinsSnap = await event.data!.after.ref.collection('checkins').get();
    await Promise.all(
      checkinsSnap.docs.map(async (checkinDoc) => {
        const sessionRef = event.data!.after.ref;
        await db.runTransaction(async (tx) => {
          const [currentSession, currentCheckin, eventsSnap] = await Promise.all([
            tx.get(sessionRef),
            tx.get(checkinDoc.ref),
            tx.get(checkinDoc.ref.collection('events').orderBy('createdAt', 'asc')),
          ]);
          if (!currentSession.exists || !currentCheckin.exists) return;

          const currentRoundsPerPlayer = Number(currentSession.data()?.roundsPerPlayer ?? 0);
          if (currentRoundsPerPlayer < 1) return;
          const acceptedEvents = eventsSnap.docs
            .filter((d) => d.data().rejected === false)
            .map((d) => ({
              type: d.data().type as RoundEventType,
              delta: (d.data().delta as number | null) ?? null,
            }));
          const evaluation = evaluateRoundEvents(currentRoundsPerPlayer, acceptedEvents);

          tx.update(checkinDoc.ref, {
            roundsAllotted: currentRoundsPerPlayer,
            roundsPlayed: evaluation.state.roundsPlayed,
            roundsRemaining: evaluation.state.roundsRemaining,
            status: evaluation.state.status,
            updatedAt: FieldValue.serverTimestamp(),
          });
        });
      })
    );
  }
);
