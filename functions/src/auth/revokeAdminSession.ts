import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { z } from 'zod';
import { SportIdSchema } from '@archers-legion/shared';
import { auth, FUNCTIONS_REGION } from '../lib/firebase';
import { requireAuth, requireSportAdmin } from '../lib/auth';
import { writeAuditLog } from '../lib/audit';

const RevokeAdminSessionInputSchema = z.object({
  sportId: SportIdSchema,
});

/**
 * Revokes all refresh tokens for the calling admin (`revokeRefreshTokens`),
 * forcing sign-out on all devices (e.g., lost/stolen range phone).
 */
export const revokeAdminSession = onCall(
  {
    region: FUNCTIONS_REGION,
    enforceAppCheck: process.env.FUNCTIONS_EMULATOR !== 'true',
    maxInstances: 5,
  },
  async (request) => {
    const caller = await requireAuth(request, { checkRevoked: true });

    const parsed = RevokeAdminSessionInputSchema.safeParse(request.data);
    if (!parsed.success) {
      throw new HttpsError('invalid-argument', 'Invalid sportId.');
    }

    const { sportId } = parsed.data;
    await requireSportAdmin(caller.uid, sportId);

    await auth.revokeRefreshTokens(caller.uid);

    await writeAuditLog({
      sportId,
      action: 'admin_session_revoked',
      actorUid: caller.uid,
      actorRole: 'admin',
      targetPath: `users/${caller.uid}`,
    });

    return { revoked: true };
  }
);
