import { HttpsError, CallableRequest } from 'firebase-functions/v2/https';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { logger } from 'firebase-functions/v2';
import { auth, db } from './firebase';
import { MemberDocSchema, SportId } from '@archers-legion/shared';

export interface VerifiedCaller {
  uid: string;
  token: DecodedIdToken;
}

/**
 * Verifies the caller is authenticated and (by default) checks that their
 * Firebase refresh tokens have not been revoked (`checkRevoked: true`) and
 * that the account is not disabled.
 */
export async function requireAuth(
  request: CallableRequest,
  options: { checkRevoked?: boolean } = { checkRevoked: true }
): Promise<VerifiedCaller> {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Authentication is required.');
  }

  const checkRevoked = options.checkRevoked ?? true;
  if (checkRevoked) {
    const user = await auth.getUser(request.auth.uid);
    if (user.disabled) {
      throw new HttpsError('unauthenticated', 'Account is disabled.');
    }
    if (user.tokensValidAfterTime) {
      const validAfterSec = Math.floor(
        new Date(user.tokensValidAfterTime).getTime() / 1000
      );
      const authTimeSec = request.auth.token.auth_time ?? 0;
      if (authTimeSec < validAfterSec) {
        logger.warn('Rejected revoked ID token', { uid: request.auth.uid });
        throw new HttpsError(
          'unauthenticated',
          'Session has been revoked. Please sign in again.'
        );
      }
    }
  }

  return {
    uid: request.auth.uid,
    token: request.auth.token,
  };
}

/**
 * Verifies the caller is an active admin for the given `sportId`.
 * Authoritative check reads `sports/{sportId}/members/{uid}`.
 */
export async function requireSportAdmin(
  uid: string,
  sportId: SportId
): Promise<void> {
  const memberSnap = await db
    .collection('sports')
    .doc(sportId)
    .collection('members')
    .doc(uid)
    .get();

  if (!memberSnap.exists) {
    throw new HttpsError('permission-denied', 'Insufficient permissions.');
  }

  const parsed = MemberDocSchema.safeParse(memberSnap.data());
  if (!parsed.success || parsed.data.role !== 'admin' || parsed.data.status !== 'active') {
    throw new HttpsError('permission-denied', 'Insufficient permissions.');
  }
}
