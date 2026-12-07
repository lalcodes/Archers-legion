# Architecture & Design Decisions

## Phase 1: Foundation

1. **Workspace Layout (`npm workspaces`)**:
   - `packages/shared`: Zod schemas, normalized phone helpers, shared types used by both the web PWA (`apps/web`) and Cloud Functions (`functions`).
   - `functions`: Firebase Cloud Functions v2 (TypeScript) + seed script (`src/seed.ts`).
   - `apps/web`: React + Vite + TypeScript PWA.

2. **Player Onboarding via `ensurePlayerProfile` Callable (instead of GCIP `beforeUserCreated`)**:
   - Firebase Auth v2 blocking triggers (`beforeUserCreated`) require Google Cloud Identity Platform (GCIP). To keep local development 100% compatible with the standard Firebase Emulator Suite and avoid GCIP lock-in, player profile creation and walk-in phone linking are handled by an idempotent `onCall` Function (`ensurePlayerProfile`) invoked immediately after Phone OTP sign-in.
   - Security is preserved because `ensurePlayerProfile` verifies `request.auth.token.firebase.sign_in_provider === 'phone'` and uses the verified `phone_number` claim from Firebase Auth.

3. **Admin Account Creation & No Public Sign-Up**:
   - There is no email/password sign-up UI. Admin accounts are created exclusively via `functions/src/seed.ts` (or Firebase Admin SDK).
   - Even if an attacker calls the Firebase Auth `accounts:signUp` REST endpoint with email/password, the resulting account has no `sports/{sportId}/members/{uid}` document, no `adminSports` custom claim, and no `phone_number` claim — so Firestore Security Rules deny all reads/writes and `ensurePlayerProfile` rejects it.
   - For production hardening, we also recommend disabling public Email/Password sign-up in Identity Platform / Firebase Console.

4. **Refresh Token Revocation (`checkRevoked: true`)**:
   - Sensitive Cloud Functions verify the bearer ID token with `auth.verifyIdToken(token, true)` (`checkRevoked: true`).
   - `revokeAdminSession` calls `auth.revokeRefreshTokens(uid)` and logs `admin_session_revoked` to `auditLog`.

5. **Audit Log Path (`auditLog/{id}`)**:
   - Top-level `auditLog` collection with a required `sportId` field, append-only via Functions/seed, readable only by the active `admin` of that `sportId`.

6. **App Check in Emulator vs Deployed Environments**:
   - The Firebase Emulator Suite does not include an App Check emulator, so callable Functions set `enforceAppCheck: process.env.FUNCTIONS_EMULATOR !== 'true'`. App Check is strictly enforced in all deployed environments (dev/staging/prod).
