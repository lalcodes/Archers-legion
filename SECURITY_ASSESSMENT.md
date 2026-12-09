# Security Assessment (`SECURITY_ASSESSMENT.md`)

This document is maintained incrementally across each build phase (Section 13 & Section 14).

---

## Phase 1 (P1): Authentication, Authorization, and Roles Review

### Cloud Functions Inventory & Access Control

| Function | Trigger / limit | App Check | Auth / revocation | Authorization |
|---|---|---|---|---|
| `ensurePlayerProfile` | Callable v2; max 20 instances | Enforced when deployed | Required; checks disabled account and revoked tokens | Any signed-in Phone-OTP user with verified `phone_number`; it does not grant admin membership |
| `revokeAdminSession` | Callable v2; max 5 instances | Enforced when deployed | Required; checks disabled account and revoked tokens | Active admin in the requested sport |
| `adminClearData` | Callable v2; max 5 instances | Enforced when deployed | Required; checks disabled account and revoked tokens | Active admin in the requested sport |
| `adminRemoveFromEvent` | Callable v2; max 20 instances | Enforced when deployed | Required; checks disabled account and revoked tokens | Active admin in the requested sport |
| `enrollTournamentPlayer` | Callable v2; max 20 instances | Enforced when deployed | Required; checks disabled account and revoked tokens | Active admin in the requested sport |
| `onCheckinCreated` | Firestore check-in create trigger | N/A (event trigger) | N/A (not callable by a user) | Source writes are constrained by Firestore Rules; function uses the Admin SDK to write derived fields and audit data |
| `onRoundEventCreated` | Firestore round-event create trigger | N/A (event trigger) | N/A (not callable by a user) | Source event writes are constrained by Firestore Rules; function validates the event and updates derived state transactionally |
| `onSessionUpdated` | Firestore session update trigger | N/A (event trigger) | N/A (not callable by a user) | Source session writes are constrained by Firestore Rules; function recalculates check-in round fields |
| `onTournamentAttemptCreated` | Firestore tournament-attempt create trigger | N/A (event trigger) | N/A (not callable by a user) | Source attempt writes are constrained by Firestore Rules; function validates attempts and updates derived tournament state |

### P1 Checklist & Controls Verified

1. **Admin account creation (no public sign-up path):**
   - No email/password sign-up UI exists. Admin accounts are provisioned only via `functions/src/seed.ts` (min 12-char password).
   - Any self-registered email/password account created via the Firebase Auth REST API has no `sports/{sportId}/members/{uid}` document, no `adminSports` claim, and no `phone_number` claim: Firestore Security Rules deny all access, and `ensurePlayerProfile` rejects it with `FAILED_PRECONDITION`.
   - *Production recommendation:* Disable public Email/Password sign-up in Firebase Console / Identity Platform.
2. **Password policy & reset flow:**
   - Seed script enforces >= 12 characters. Admin password recovery uses Firebase Auth email reset.
3. **Token lifetime & refresh-token revocation:**
   - `revokeAdminSession` calls `auth.revokeRefreshTokens(uid)` and logs `admin_session_revoked` to `auditLog`.
   - `requireAuth` checks `user.disabled` and `auth_time < floor(tokensValidAfterTime / 1000)` on every sensitive callable. Verified by P1 emulator test.
4. **Phone OTP abuse protections:**
   - App Check (`ReCaptchaEnterpriseProvider`) is initialized in `apps/web/src/lib/firebase.ts` when `VITE_RECAPTCHA_SITE_KEY` is configured; callable Functions enforce App Check in deployed environments. The emulator bypass is limited to `FUNCTIONS_EMULATOR === 'true'`.
   - `ensurePlayerProfile` never reveals whether a phone number was previously registered as a walk-in; it only links/creates the caller's own verified phone record.
   - *Production ops:* Configure an SMS region allow-list, register the reCAPTCHA Enterprise site key for App Check, and review billing budgets in Firebase Console / Google Cloud Console.
5. **Custom claims / membership protection:**
   - `sports/{sportId}/members/{uid}` has `allow write: if false;` in `firestore.rules`. No client can grant or escalate roles.
   - `auditLog/{id}` has `allow write: if false;` and `allow read` scoped to `isSportAdmin(resource.data.sportId)`.

### P1 Findings

- **P1-01 (Resolved):** `auth_time` (1-second resolution) vs `tokensValidAfterTime` (millisecond resolution in Auth Emulator) caused false-positive revocation rejections. Fixed in `functions/src/lib/auth.ts` by comparing in whole seconds (`Math.floor(validAfterMs / 1000)`).
- **P1-02 (Resolved):** `enforceAppCheck: true` blocked emulator tests because the Firebase Emulator Suite lacks an App Check emulator. Fixed by setting `enforceAppCheck: process.env.FUNCTIONS_EMULATOR !== 'true'` while keeping strict enforcement in deployed environments.

---

## Phase 1b (P2b): Sport Module System & Registry Review

### P2b Checklist & Controls Verified

1. **No hard-coded sport branches in core:**
   - Verified by static assertion in `tests/p2b/sport-modules.test.ts`: `contract.ts`, `registry.ts`, `SportProfileContext.tsx`, and `main.tsx` contain zero references to `archery`.
2. **Namespace isolation:**
   - `sportScopedPath(sportId, ...segments)` validates `sportId` against `^[a-z][a-z0-9_-]{1,31}$` and rejects `..`, `/`, empty segments, and leading/trailing whitespace.
3. **Config validation & XSS safety:**
   - `validateSportModule()` and `SportModuleRegistry.tryRegister()` validate every field with Zod (`SportModuleConfigSchema`, `SportTierConfigSchema`) and fail safely without crashing.
   - All module strings (`displayName`, `name`, `ruleText`) are rendered via React JSX text nodes; `dangerouslySetInnerHTML` is forbidden.
4. **Stub second sport:**
   - `badminton_stub` registers and resolves in `tests/p2b/sport-modules.test.ts` with zero core changes.

---

## Phase 3 (P2): Firestore Security Rules Audit (Sessions, Players, Sport Isolation)

### P2 Checklist & Controls Verified (`tests/p2/rules-audit.test.ts`)

1. **Cross-player isolation:** Verified that a player cannot `get` or `list` another player's `players/{playerId}` (including phone number), `checkins/{playerId}`, or `entries/{playerId}`.
2. **Player write denial:** Verified that players cannot create, update, or delete any session, player, check-in, event, or tournament document.
3. **Unknown & derived fields:** Verified that unknown fields, derived fields (`roundsPlayed`, `roundsRemaining`, `entries`, `days`), closed-session check-ins, and forged `by` fields are all rejected by `firestore.rules`.
4. **Sport isolation & collection-group queries:** With `other_sport` seeded, verified that an `archery` admin cannot read/write `other_sport`, and collection-group `onSnapshot` / `getDocs` queries fail closed when `sportId` is omitted or targets `other_sport`.

---

## Phase 4 (P3): QR & Manual Check-in Threat Model & Controls

### P3 Checklist & Controls Verified (`tests/p3/checkin-security.test.ts`)

1. **Untrusted QR payloads:** `parseUntrustedQrPayload()` enforces <= 512 chars, rejects URLs/`javascript:`/`data:`/HTML tags and malformed JSON, and never executes or navigates to QR strings.
2. **Duplicate & simultaneous scans:** Check-in document ID equals normalized `playerId`; `firestore.rules` sets `allow update: if false;` on `checkins` and `checkInPlayer()` uses a transaction, making duplicates impossible.
3. **Cross-session tickets:** `DefaultTicketResolver` verifies `ticket.sessionId === currentSessionId` and rejects tickets belonging to a different session.
4. **Session-open enforcement & derived fields:** `firestore.rules` enforces `isSessionOpen(sportId, sessionId)` on check-in create; `onCheckinCreated` initializes `roundsPlayed = 0` and `roundsRemaining = roundsAllotted` server-side and logs `player_checked_in` to `auditLog`.
5. **Camera permission & CSV limits:** `QrScannerView` degrades gracefully to manual entry if camera permission is denied; `parseTicketCsv` caps imports at 500 rows.

---

## Phase 5 (P4): Round Events, Undo & Adjustments Review

### P4 Checklist & Controls Verified (`tests/p4/rounds-security.test.ts`)

1. **Section 11 math & bounds:** `evaluateRoundEvents()` enforces `roundsRemaining = roundsAllotted + sum(adjustments) - roundsPlayed >= 0`, rejects over-marking or negative-remaining adjustments, and derives `shooting` from an active `stage` event; a played round alone remains `waiting` until no rounds remain, when status becomes `done`.
2. **Append-only events & actor integrity:** `firestore.rules` enforces `allow update, delete: if false;` on `events`, `by == request.auth.uid`, and `isSessionOpen(sportId, sessionId)`.
3. **Server-side trigger validation:** `onRoundEventCreated` processes each event idempotently in a transaction, marks invalid events `rejected: true`, updates derived fields (`roundsPlayed`, `roundsRemaining`, `status`), and writes an `auditLog` entry.

---

## Phase 6 (P5): Tournament Engine Review

### P5 Checklist & Controls Verified (`tests/p5/tournament-engine.test.ts`)

1. **State transitions & bounds:** Table-driven tests verify pass promotion, fail retention, `out_of_rounds_today`, final-tier `completed`, `attempt_undo` exact restoration, and multi-day daily round reset with tier carry-over.
2. **Server-side enforcement:** `enrollTournamentPlayer` (callable, `requireSportAdmin`) and `onTournamentAttemptCreated` (transactional `onDocumentCreated` trigger) enforce `live` status, wrong-tier rejection, `roundsLeftToday == 0` rejection, idempotency, and `auditLog` recording. Derived fields on `entries` and `days` are blocked from client writes in `firestore.rules`.

---

## Phase 7 (P6): Offline Sync & PWA Security Audit

### P6 Checklist & Controls Verified

1. **Idempotent offline replays:** Every round event (`roundsRepository.ts`) and tournament attempt (`tournamentsRepository.ts`) uses a client-generated `crypto.randomUUID()` document ID; `onRoundEventCreated` and `onTournamentAttemptCreated` check `typeof data.rejected === 'boolean'` inside a transaction so replayed writes are never applied twice.
2. **Logout cache & persistence:** Firestore uses `memoryLocalCache()` in `apps/web/src/lib/firebase.ts`; private Firestore documents are not persisted to IndexedDB by this app. Startup attempts `clearIndexedDbPersistence()` to remove legacy cache from earlier versions, and Firebase auth sign-out reloads other tabs so in-memory records are discarded. Service-worker cache entries are only app-shell assets. The Firestore clear API is best-effort cleanup, not a guarantee of secure physical erasure.
3. **Service worker caching rules:** `apps/web/vite.config.ts` sets `runtimeCaching: []` and precaches only static app-shell assets (`js`, `css`, `html`, `svg`, `png`, `woff2`)—no authenticated Firestore/Functions/Auth responses are cached by Workbox.
4. **Offline & sync UX:** `useOnlineStatus()` + `OfflineBanner` + Firestore `hasPendingWrites` (`Pending sync…` / `Synced`) + `fromCache` hints on `PlayerHomePage`.

---

## Phase 8 (P7): UI Security, Accessibility & Performance Review

### P7 Checklist & Controls Verified

1. **XSS & unsafe rendering:** Zero `dangerouslySetInnerHTML`, `eval`, or unescaped HTML sinks; all user/module strings (`name`, `ruleText`, `notes`) render via React JSX text nodes.
2. **CSV formula injection:** `handleExportCsv` in `AdminTournamentsPage.tsx` neutralizes cells starting with `=`, `+`, `-`, `@`, `\t`, or `\r` by prefixing `'`.
3. **PII masking:** `AdminPlayersPage.tsx` and `AdminCheckinPage.tsx` mask phone numbers in lists (`••••1234`).
4. **Performance & A11y:** All Admin/Player pages and `QrScannerView` are lazy-loaded via `React.lazy`; 48px+ touch targets, `aria-label` / `aria-current="page"` / `role="progressbar"` / `role="dialog"` / `prefers-reduced-motion` are enforced.

---

## Phase 9 (P8): Pre-Release Hardening, STRIDE & OWASP Top 10

### 14.1 Threat Model (STRIDE)

| Asset | Threat | Existing Controls | Residual Risk |
|---|---|---|---|
| **Player PII** (`name`, `phone`) | Unauthorized read / enumeration | `firestore.rules` restricts `players/{id}` to sport admin or `uid == request.auth.uid`; phone masked in UI (`••••1234`) | Low (requires compromised admin account) |
| **Admin Account** | Credential stuffing / stolen device | No public sign-up; 12+ char seed policy; `revokeAdminSession` + `checkRevoked: true`; `signOutAndClear()` | Medium without MFA (TOTP MFA planned post-MVP) |
| **Round & Attempt Integrity** | Client tampering / replay / negative rounds | `firestore.rules` blocks derived fields & updates/deletes; `onRoundEventCreated` & `onTournamentAttemptCreated` validate in transactions with UUID idempotency | Low |
| **Audit Log** | Tampering or deletion | `allow write: if false;` in `firestore.rules`; written only by Admin SDK; readable only by sport admin | Low |
| **Firebase Project / Billing** | SMS pumping / runaway listeners | App Check enforced in deployed envs; `maxInstances` caps on Functions; scoped `onSnapshot` listeners | Medium until GCP budget alerts & SMS region allow-list are configured in Console |

### 14.2 OWASP Top 10 (2021) Checklist

- **A01 Broken Access Control:** Mitigated (`firestore.rules` deny-by-default, sport-scoped paths, `requireSportAdmin`, verified in `tests/p1`–`tests/p4`).
- **A02 Cryptographic Failures:** Mitigated (HTTPS/HSTS in `firebase.json`, no secrets in repo/bundle).
- **A03 Injection:** Mitigated (Zod validation client+server, no `dangerouslySetInnerHTML`, QR payload sanitization, CSV formula-injection neutralization).
- **A04 Insecure Design:** Mitigated (append-only events + transactional triggers, `doc ID = playerId` uniqueness).
- **A05 Security Misconfiguration:** Mitigated (Hosting CSP, `X-Frame-Options: DENY`, `Permissions-Policy`, `runtimeCaching: []`).
- **A06 Vulnerable Components:** CI runs `npm audit --omit=dev --audit-level=high`. This checks production dependencies only; it does not establish that development/emulator tooling is vulnerability-free. See the current dependency-audit note below.
- **A07 Identification & Authentication Failures:** Mitigated (`checkRevoked: true`, `revokeRefreshTokens`, no public admin sign-up).
- **A08 Software & Data Integrity Failures:** Mitigated (lockfile committed, CI gates, UUID idempotency).
- **A09 Logging & Monitoring Failures:** Mitigated (`auditLog` + PII-free structured Cloud Logging).
- **A10 SSRF:** N/A for MVP (no outbound URL fetching in Functions).

### P8 Pre-Release Ops Checklist (Staging/Prod)
1. Confirm the production web app is registered for **App Check** with reCAPTCHA Enterprise and the matching production site key is available as `VITE_RECAPTCHA_SITE_KEY`. Callable Functions enforce App Check in deployed environments. Check Firebase Console enforcement separately for other services; it is not configured by this repository.
2. Restrict Browser API Key by HTTP referrer in GCP Console.
3. Configure and periodically review the **SMS region allow-list** and **Cloud Billing budget alerts** in the console; repository configuration cannot confirm their current state.
4. If production backups/exports are required, configure a restricted Cloud Storage destination, retention, access controls, and a budget. Automated exports are not configured in this repository and may incur charges.

### Current dependency-audit scope (10 December 2026)

- The CI gate in `.github/workflows/ci.yml` runs `npm audit --omit=dev --audit-level=high`. The production-only audit was last confirmed with zero high-severity findings; the full development dependency graph is excluded from that gate.
- A full audit of the current lockfile reported **1 high and 15 moderate findings**, all through development/build tooling. The high finding is `tar@7.5.24`, pulled in by `firebase-tools@15.38.1` and its `superstatic` / `node-gyp` dependency path. The moderate findings include transitive `@opentelemetry/core`, `glob`, `minimatch`, and `uuid` packages.
- Do not force `tar` to version 8 as a local override: it is a breaking major for the Firebase CLI / `node-gyp` dependency chain. Track the upstream Firebase CLI fix and update the lockfile when a compatible release is available. This is a known residual risk in tooling; the production-only audit does not resolve it.
- The web dependency tree now resolves `@grpc/grpc-js@1.14.7` through Firebase 13.5.0. The earlier nested 1.9.x Firestore dependency is no longer present.
