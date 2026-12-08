import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { db, FieldValue, FUNCTIONS_REGION } from '../lib/firebase';
import { writeAuditLog } from '../lib/audit';

/**
 * Triggered when a check-in document is created by an admin.
 * Sets server-derived fields (`roundsPlayed`, `roundsRemaining`) and
 * writes an append-only audit log entry.
 */
export const onCheckinCreated = onDocumentCreated(
  {
    document: 'sports/{sportId}/sessions/{sessionId}/checkins/{playerId}',
    region: FUNCTIONS_REGION,
  },
  async (event) => {
    const snap = event.data;
    if (!snap) return;

    const { sportId, sessionId, playerId } = event.params;
    const data = snap.data();
    const roundsAllotted =
      typeof data.roundsAllotted === 'number' ? data.roundsAllotted : 0;

    let initialized = false;
    await db.runTransaction(async (tx) => {
      const fresh = await tx.get(snap.ref);
      if (!fresh.exists) return;
      const freshData = fresh.data();
      if (typeof freshData?.roundsPlayed === 'number') {
        return; // Idempotent guard
      }
      tx.update(snap.ref, {
        roundsPlayed: 0,
        roundsRemaining: roundsAllotted,
        updatedAt: FieldValue.serverTimestamp(),
      });
      initialized = true;
    });

    if (initialized) {
      await writeAuditLog({
        sportId,
        action: 'player_checked_in',
        actorUid: 'system',
        actorRole: 'system',
        targetPath: `sports/${sportId}/sessions/${sessionId}/checkins/${playerId}`,
        metadata: {
          method: typeof data.method === 'string' ? data.method : 'manual',
          roundsAllotted,
        },
      });
    }
  }
);
