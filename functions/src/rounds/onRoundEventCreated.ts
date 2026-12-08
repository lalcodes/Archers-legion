import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { evaluateRoundEvents, RoundEventType } from '@archers-legion/shared';
import { db, FieldValue, FUNCTIONS_REGION } from '../lib/firebase';
import { writeAuditLog } from '../lib/audit';

/**
 * Processes append-only round events (`round_played`, `round_undone`, `adjustment`),
 * validates business rules in a transaction, updates derived fields on `checkins/{playerId}`,
 * marks invalid events `rejected: true`, and writes an audit log entry.
 */
export const onRoundEventCreated = onDocumentCreated(
  {
    document: 'sports/{sportId}/sessions/{sessionId}/checkins/{playerId}/events/{eventId}',
    region: FUNCTIONS_REGION,
  },
  async (event) => {
    const snap = event.data;
    if (!snap) return;

    const { sportId, sessionId, playerId, eventId } = event.params;
    const sessionRef = db
      .collection('sports')
      .doc(sportId)
      .collection('sessions')
      .doc(sessionId);
    const checkinRef = sessionRef.collection('checkins').doc(playerId);
    const eventsCol = checkinRef.collection('events');

    const txResult = await db.runTransaction(async (tx) => {
      const [freshEvent, sessionSnap, checkinSnap, allEventsSnap] =
        await Promise.all([
          tx.get(snap.ref),
          tx.get(sessionRef),
          tx.get(checkinRef),
          tx.get(eventsCol.orderBy('createdAt', 'asc')),
        ]);

      if (!freshEvent.exists || !checkinSnap.exists) {
        return { processed: false as const };
      }
      const evData = freshEvent.data()!;
      if (typeof evData.rejected === 'boolean') {
        return { processed: false as const }; // Idempotent guard
      }

      const eventType = evData.type as RoundEventType;
      const actorUid = typeof evData.by === 'string' ? evData.by : 'unknown';

      if (!sessionSnap.exists || sessionSnap.data()?.status !== 'open') {
        tx.update(snap.ref, {
          rejected: true,
          rejectReason: 'Session is not open.',
          at: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
        return { processed: true as const, rejected: true, eventType, actorUid };
      }

      const roundsAllotted = Number(checkinSnap.data()?.roundsAllotted ?? 0);
      const acceptedEvents = allEventsSnap.docs
        .filter((d) => d.id !== eventId && d.data().rejected === false)
        .map((d) => ({
          type: d.data().type as RoundEventType,
          delta: (d.data().delta as number | null) ?? null,
        }));

      const evaluation = evaluateRoundEvents(roundsAllotted, acceptedEvents, {
        type: eventType,
        delta: (evData.delta as number | null) ?? null,
      });

      if (!evaluation.valid) {
        tx.update(snap.ref, {
          rejected: true,
          rejectReason: evaluation.reason,
          at: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
        return { processed: true as const, rejected: true, eventType, actorUid };
      }

      tx.update(snap.ref, {
        rejected: false,
        rejectReason: null,
        at: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      tx.update(checkinRef, {
        roundsPlayed: evaluation.state.roundsPlayed,
        roundsRemaining: evaluation.state.roundsRemaining,
        status: evaluation.state.status,
        updatedAt: FieldValue.serverTimestamp(),
      });

      return { processed: true as const, rejected: false, eventType, actorUid };
    });

    if (txResult.processed) {
      const auditAction =
        txResult.eventType === 'round_undone'
          ? 'round_undone'
          : txResult.eventType === 'adjustment'
            ? 'round_adjusted'
            : 'round_played';

      await writeAuditLog({
        sportId,
        action: auditAction,
        actorUid: txResult.actorUid,
        actorRole: 'admin',
        targetPath: `sports/${sportId}/sessions/${sessionId}/checkins/${playerId}/events/${eventId}`,
        metadata: {
          rejected: txResult.rejected,
        },
      });
    }
  }
);
