import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { z } from 'zod';
import { SportIdSchema } from '@archers-legion/shared';
import { db, FUNCTIONS_REGION } from '../lib/firebase';
import { requireAuth, requireSportAdmin } from '../lib/auth';
import { writeAuditLog } from '../lib/audit';

const ClearDataInputSchema = z.object({
  sportId: SportIdSchema,
  scope: z.enum(['events', 'players']),
});

export const adminClearData = onCall(
  {
    region: FUNCTIONS_REGION,
    enforceAppCheck: process.env.FUNCTIONS_EMULATOR !== 'true',
    maxInstances: 5,
  },
  async (request) => {
    const caller = await requireAuth(request, { checkRevoked: true });
    const parsed = ClearDataInputSchema.safeParse(request.data);
    if (!parsed.success) {
      throw new HttpsError('invalid-argument', 'Invalid clear data request.');
    }

    const { sportId, scope } = parsed.data;
    await requireSportAdmin(caller.uid, sportId);

    const sportRef = db.collection('sports').doc(sportId);

    if (scope === 'events') {
      await Promise.all([
        db.recursiveDelete(sportRef.collection('sessions')),
        db.recursiveDelete(sportRef.collection('tournaments')),
        db.recursiveDelete(sportRef.collection('tickets')),
      ]);
    } else {
      await db.recursiveDelete(sportRef.collection('players'));
    }

    await writeAuditLog({
      sportId,
      action: scope === 'events' ? 'session_updated' : 'player_deleted',
      actorUid: caller.uid,
      actorRole: 'admin',
      targetPath: `sports/${sportId}/${scope}`,
      metadata: { scope },
    });

    return { cleared: true, scope };
  }
);
