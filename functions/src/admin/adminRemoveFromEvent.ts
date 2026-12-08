import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { z } from 'zod';
import { SportIdSchema } from '@archers-legion/shared';
import { db, FUNCTIONS_REGION } from '../lib/firebase';
import { requireAuth, requireSportAdmin } from '../lib/auth';
import { writeAuditLog } from '../lib/audit';

const RemoveTargetSchema = z.object({
  sportId: SportIdSchema,
  targetType: z.enum(['session_checkin', 'tournament_entry', 'registered_player']),
  eventId: z.string().min(1).max(128).optional(),
  playerId: z.string().regex(/^[1-9]\d{7,14}$/),
});

export const adminRemoveFromEvent = onCall(
  {
    region: FUNCTIONS_REGION,
    enforceAppCheck: process.env.FUNCTIONS_EMULATOR !== 'true',
    maxInstances: 20,
  },
  async (request) => {
    const caller = await requireAuth(request, { checkRevoked: true });
    const parsed = RemoveTargetSchema.safeParse(request.data);
    if (!parsed.success) {
      throw new HttpsError('invalid-argument', 'Invalid remove request.');
    }

    const { sportId, targetType, eventId, playerId } = parsed.data;
    await requireSportAdmin(caller.uid, sportId);

    const sportRef = db.collection('sports').doc(sportId);
    let targetPath = '';

    if (targetType === 'session_checkin') {
      if (!eventId) throw new HttpsError('invalid-argument', 'eventId is required.');
      const ref = sportRef
        .collection('sessions')
        .doc(eventId)
        .collection('checkins')
        .doc(playerId);
      targetPath = ref.path;
      await db.recursiveDelete(ref);
    } else if (targetType === 'tournament_entry') {
      if (!eventId) throw new HttpsError('invalid-argument', 'eventId is required.');
      const ref = sportRef
        .collection('tournaments')
        .doc(eventId)
        .collection('entries')
        .doc(playerId);
      targetPath = ref.path;
      await db.recursiveDelete(ref);
    } else {
      const ref = sportRef.collection('players').doc(playerId);
      targetPath = ref.path;
      await db.recursiveDelete(ref);
    }

    await writeAuditLog({
      sportId,
      action: 'player_deleted',
      actorUid: caller.uid,
      actorRole: 'admin',
      targetPath,
      metadata: { targetType },
    });

    return { removed: true };
  }
);
