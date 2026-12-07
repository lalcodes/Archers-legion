import { onDocumentUpdated } from 'firebase-functions/v2/firestore';
import { evaluateRoundEvents, RoundEventType } from '@archers-legion/shared';
import { db, FieldValue } from '../lib/firebase';

/**
 * When `roundsPerPlayer` is edited on a session, recomputes `roundsAllotted`,
 * `roundsRemaining`, and `status` for all already checked-in players.
 */
export const onSessionUpdated = onDocumentUpdated(
  'sports/{sportId}/sessions/{sessionId}',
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
        const eventsSnap = await checkinDoc.ref
          .collection('events')
          .orderBy('createdAt', 'asc')
          .get();

        const acceptedEvents = eventsSnap.docs
          .filter((d) => d.data().rejected === false)
          .map((d) => ({
            type: d.data().type as RoundEventType,
            delta: (d.data().delta as number | null) ?? null,
          }));

        const evaluation = evaluateRoundEvents(newRoundsPerPlayer, acceptedEvents);
        await db.runTransaction(async (tx) => {
          tx.update(checkinDoc.ref, {
            roundsAllotted: newRoundsPerPlayer,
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
