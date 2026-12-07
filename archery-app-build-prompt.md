# Build Prompt: Universal Training Session Management Platform (Archery module first)


## 1. Role and goal

You are a senior full-stack engineer, product designer and security-minded architect. Build a **universal training session management platform** as a **Progressive Web App (PWA)** on **Firebase**, with an **Admin side** and a **User (player) side**. The platform manages training sessions, attendance/check-in, per-session progress tracking and tournaments/challenges for any game or sport.

**Right now we build and ship ONE sport module: Archery.** Archery is the first module on top of a sport-agnostic core. More games/sports will be added later as new modules without rewriting the core.

Principles:
- Build the universal core once; sport-specific behaviour lives in pluggable sport modules.
- **Mobile is the primary device.** The admin runs the range from a phone, standing, often outdoors, one-handed. Design for that first, then scale up to tablet and desktop.
- Modern, sleek, fast UI (Section 9).
- Admin actions are the single source of truth; the user side reflects them live.
- Security and data integrity are first-class requirements, not an afterthought.
- Keep business logic separate from UI so it can move to a native app later.
- Do NOT build features for other sports now. Only make sure adding one later is cheap.

## 2. Scope

**In scope (MVP):** the universal core (accounts, sport profiles, sessions, check-in, progress tracking, tournaments/challenges, realtime, offline-tolerant admin, audit) plus the **Archery module** (rounds of 6 arrows tracked as played / not played, archery challenge tiers), one admin, QR/manual check-in, player history, live sync.

**Architecture-ready but NOT built now:** additional sport modules, multiple admins, multi-factor authentication (MFA), slot capacity limits, scoring, Bluetooth P2P sync, push notifications, native app, MakeMyPass webhook/export automation.

## 2A. Platform architecture: universal core + sport modules

**Sport profiles**
- A user (admin or player) can hold several sport profiles (Archery now; others later). Each profile has its own data. Switching profile switches the interface, features and data shown.
- Data saved under one sport profile stays intact when the user switches to another profile and back.
- All sport data lives under a sport-scoped path (`sports/{sportId}/...`, Section 5) and every Security Rule and Function checks the actor's access to that `sportId`. No code path may mix data across sports.
- For MVP only the Archery profile exists and is auto-selected, but the profile selector, `sportId` path scoping and profile-aware routing are built from day one.

**Universal core (sport-agnostic)**
- Accounts, authentication, roles, sport profiles and per-profile membership.
- Training sessions (date, time, status) and publishing to the user side.
- Check-in (QR or manual), attendance, live status.
- Allotment and tracking of a session "play unit" (Archery label: *Round* = 6 arrows).
- Tournaments and ordered challenge tiers with pass / fail / promote logic.
- Realtime sync, offline queue, audit log, permissions.

**Sport module contract (what each sport supplies)**
A typed interface/config; the Archery module is the reference implementation:
- `id` and display name (`archery`, "Archery"), icon, accent theme.
- Terminology: play unit label (`Round`), unit description (`6 arrows`), tier label (`Challenge`).
- Tracking mode for play units (Archery: played / not played only; other sports may add scores or times later).
- Default session settings (default rounds per player).
- Tournament/challenge tier fields (Archery: name + rule text such as "8M shoot", "10M shoot", "Grouping shoot: hit marked bars"; pass/fail decided manually by the admin).
- Sport-specific UI components registered with the core through a registry, so the core renders whatever the active profile's module provides.
- Feature flags (e.g. `scoring: false`, `tiers: true`).
- Validation schemas (Zod) for sport-specific fields.

Rules for the module system:
- Core code never references a specific sport by name; it asks the active module.
- Adding a sport = one new module folder + registration + (only if needed) sport-specific Firestore collections under that sport's path and matching Rules. No core changes.
- Provide `docs/ADDING_A_SPORT.md` explaining how to add a module, with Archery as the worked example.

## 3. Tech stack

- **Language:** TypeScript everywhere (app, Cloud Functions, Rules tests).
- **Frontend:** React + Vite, React Router, **Tailwind CSS + shadcn/ui (Radix)** for accessible components, **Framer Motion** for light transitions, **lucide-react** icons, font **Inter** (variable). PWA via `vite-plugin-pwa` (Workbox).
- **Firebase services:**
  - **Authentication:** phone number OTP for players; email + password for the admin (admin accounts are created by a seed script, never by public sign-up).
  - **Cloud Firestore** with **offline persistence enabled** (IndexedDB, multi-tab) as the primary database and realtime layer.
  - **Cloud Functions (2nd gen, TypeScript):** server-side enforcement of business rules (Firestore triggers and a few callables), linking walk-in players to accounts, audit logging.
  - **Firebase Hosting** (PWA, security headers).
  - **App Check** (reCAPTCHA Enterprise or v3 for web) to block non-app clients from Auth, Firestore and Functions.
  - Custom claims for roles; **Firestore Security Rules** as the main access-control layer.
  - **Emulator Suite** (Auth, Firestore, Functions) for all local dev and tests.
  - Firebase Cloud Messaging is deferred (push notifications later).
  - Note: Cloud Functions and phone Auth at scale require the Blaze (pay-as-you-go) plan. Set budget alerts.
- **QR scanning:** native `BarcodeDetector` with `html5-qrcode` or `zxing-js` fallback, plus manual entry.
- **Validation:** Zod schemas shared by app and Functions.
- **Testing:** Vitest, `@firebase/rules-unit-testing` against the emulator, Playwright for E2E (mobile and desktop viewports).
- You may change any choice if you explain why in `DECISIONS.md`.

## 4. Roles and permissions

| Role | Capabilities |
|---|---|
| **Admin** (exactly one for now; role is stored per sport so more admins can be added later) | Create/edit/cancel sessions and tournaments, check in players, allot/adjust rounds, mark rounds played/undo, mark challenge pass/fail, add walk-in players, view all data of that sport |
| **Player** | View published sessions and tournaments; view **only their own** check-in status, rounds remaining, tournament tier/attempts and history |

Roles are enforced by Security Rules (via `sports/{sportId}/members/{uid}` and/or custom claims), never by hiding UI. Players can never write game data. Every admin write records the actor and timestamp.

## 5. Data model (Firestore, sport-scoped paths)

All sport data lives under `sports/{sportId}/...` (MVP `sportId`: `archery`). Every document has `createdAt`, `updatedAt` (server timestamps). Field values below are the minimum.

- `users/{uid}`: global identity: `name`, `phone`. A user can edit only their own name.
- `sports/{sportId}`: sport meta/config (read for members; written only by the seed script).
- `sports/{sportId}/members/{uid}`: `role` (`admin` | `player`), `status`. Written only by Functions/seed. All access checks go through this.
- `sports/{sportId}/players/{playerId}`: `playerId` = normalized phone (E.164 without `+`, e.g. `919876543210`), so phone uniqueness is free. Fields: `name`, `phone`, `uid` (null until the player logs in; a Function links it on first OTP login by matching phone), `source` (`walk-in` | `ticket` | `self`).
- `sports/{sportId}/sessions/{sessionId}`: `date`, `startTime`, `endTime`, `roundsPerPlayer`, `notes`, `status` (`scheduled` | `open` | `closed` | `cancelled`).
- `sports/{sportId}/sessions/{sessionId}/checkins/{playerId}`: **document ID = playerId** (guarantees one check-in per player per session). Fields: `playerUid`, `method` (`qr` | `manual`), `ticketRef` (nullable), `status` (`waiting` | `shooting` | `done`), `roundsAllotted`, and **derived fields written only by Functions**: `roundsPlayed`, `roundsRemaining`.
- `.../checkins/{playerId}/events/{eventId}`: **append-only event log**, the source of truth for rounds. `type` (`round_played` | `round_undone` | `adjustment`), `delta` (for adjustments), `reason`, `by`, `at`, `clientTs`, `rejected` (set by Function), `rejectReason`. `eventId` is a client-generated UUID (idempotency key). Events are never updated or deleted by clients; undo is a new event.
- `sports/{sportId}/tournaments/{tournamentId}`: `name`, `startDate`, `endDate` (one or many days), `totalRoundsPerDay`, `status` (`draft` | `live` | `completed`).
- `.../tournaments/{tournamentId}/tiers/{tierId}`: `orderIndex`, `name`, `ruleText`.
- `.../tournaments/{tournamentId}/entries/{playerId}`: `playerUid`, `currentTierId`, `status` (`active` | `completed` | `out_of_rounds_today` | `withdrawn`) written by Functions.
- `.../entries/{playerId}/days/{yyyy-mm-dd}`: `roundsUsed` (Function-written; rounds reset daily, tier progress carries over).
- `.../entries/{playerId}/attempts/{attemptId}`: append-only: `tierId`, `date`, `result` (`pass` | `fail`), `undone` via a follow-up `attempt_undo` event, `by`, `at`, `rejected`, `rejectReason`. `attemptId` is a client UUID.
- `auditLog/{id}` (top-level or per sport): append-only, written only by Functions, readable only by the admin.

Player history is read through `playerUid`-matched check-in and entry documents (collection-group queries with matching Rules, or Function-maintained per-player summaries, your choice, documented in `DECISIONS.md`).

**Why events + Functions:** the admin must be able to work offline. Firestore queues offline writes and replays them with their client IDs, so each event is applied once. A Firestore trigger validates each new event against the business rules (Section 11), recomputes the derived fields in a transaction, and marks invalid events `rejected` with a reason. The admin UI shows the optimistic local result immediately and a clear notice if the server rejects it.

## 6. Feature spec: Admin side

**6.0 Sport profile selector**
- Admin chooses the active sport profile; interface and features come from that sport's module. MVP shows only Archery (auto-selected) but the selector and profile-aware routing exist.
- Switching profiles never alters or loses data of any profile.

**6.1 Sessions**
- Create a practice session: date, time window, default rounds per player, notes.
- Edit/cancel. Published sessions appear on the player side immediately.
- Open/close a session. Check-ins and round events are only allowed while the session is open.

**6.2 Check-in**
- Scan the player's booking QR with the phone camera. Match to a player through a pluggable `TicketResolver` adapter (MakeMyPass format/export is TBD). MVP supports matching by a ticket-ref list imported via CSV, or by phone number.
- Manual entry: search a player by name/phone; if not found, **quick-add walk-in** (name + phone), then check in.
- Duplicates are impossible by construction (check-in doc ID = playerId); show a friendly "already checked in" message.
- On check-in the player's side updates live (status "Checked in", rounds allotted).
- Record method (`qr` / `manual`).

**6.3 Round allotment and tracking (live floor view)**
- Default allotment = the session's `roundsPerPlayer`; the admin can add/remove rounds per player with a reason (adjustment event).
- One round = 6 arrows. Track only played / not played.
- Live floor list per player: name, status (waiting / shooting / done), rounds played, rounds remaining.
- Primary action: **"Mark round played"** (one tap, big target). **Undo** for the last action via toast and history. Confirm only for destructive changes.
- Status flow: waiting → shooting → done; auto-done when remaining = 0.
- Cannot mark beyond allotted rounds unless the admin explicitly adds rounds (server rejects otherwise).
- The player side updates live after each action.

**6.4 Tournaments**
- Create a tournament: name, date(s), total rounds per player per day (irrespective of challenge), number of tiers, tier names and rule text, order.
- Enroll players (from checked-in players or manually).
- Live tournament board: player, current tier, rounds left today, status.
- **Pass:** records an attempt, consumes one round, promotes the player to the next tier.
- **Fail:** records an attempt, consumes one round, the player stays on the same tier for their next round.
- Rounds left today = 0 → "finished for the day" (even mid-tier); tier progress carries to the next day for multi-day tournaments.
- Passing the final tier → `completed` (stops shooting even if rounds remain).
- Undo for the last Pass/Fail (restores tier and round).
- Tournament rounds are separate from practice-session rounds.

**6.5 Admin extras**
- Search/filter players, session history, tournament results CSV export, audit log viewer.

## 7. Feature spec: Player side

- Phone OTP login. Simple profile (name, phone).
- Upcoming sessions and tournaments published by the admin (live).
- **Today card** (the hero of the home screen): Not checked in / Checked in / Shooting / Done, with rounds allotted, played and **remaining** shown large, updating live.
- Tournament view: current tier name + rule, attempts history (pass/fail), rounds left today, overall status.
- History: sessions attended, rounds played per session, tournament progress.
- Read-only. A player sees only their own records.

## 8. Realtime and offline behaviour

- Realtime: Firestore `onSnapshot` listeners. Players listen only to their own check-in/entry documents and the published sessions list, which keeps reads (and cost) low and private.
- Admin offline: Firestore offline persistence queues writes; every event uses a client-generated UUID document ID so replays are idempotent. Show a visible "Offline: changes will sync" banner and a per-item "pending" indicator; show "Synced" when the server confirms.
- Server rejections (e.g. the session was closed, rounds exceeded) surface as a clear notice on the affected item with the reason and a one-tap resolve.
- Players see a "last updated" indicator and a stale-data hint when offline.
- Wrap data access behind a repository/service layer (not raw Firestore calls inside components) so a Bluetooth P2P sync or another backend can be added later.

## 9. UI/UX requirements (modern, sleek, mobile-first)

**Design language**
- Clean, modern, sleek: generous spacing, soft rounded corners (12-16px), subtle shadows and borders, crisp typography (Inter), restrained colour with one accent per sport module (Archery accent), clear hierarchy. Light and dark themes (follow system, with a manual toggle). High contrast so it stays readable in direct sunlight.
- Define design tokens (colour, spacing, radius, type scale, elevation) once in Tailwind config / CSS variables. Status colours are consistent everywhere: waiting (amber), shooting (blue), done (green), rejected/error (red). Never rely on colour alone; pair with icon/label.
- Micro-interactions: quick (150-250ms) transitions, press states, optimistic updates, skeleton loaders instead of spinners, haptic feedback (`navigator.vibrate`) on key admin actions where supported. Respect `prefers-reduced-motion`.

**Mobile first (primary)**
- Design every screen at 360-430px wide first. Single-column layouts, **bottom tab navigation** (Admin: Sessions, Floor, Tournaments, Players, More; Player: Home, Sessions, Tournament, History), sticky bottom action bars, **bottom sheets** instead of modals, pull-to-refresh where useful.
- One-handed use: primary actions in the thumb zone (lower half of the screen), touch targets at least 48x48px with 8px+ spacing, no hover-only interactions, no tiny icon-only buttons without labels for core actions.
- **Admin Floor screen (most important):** a scrollable list of player cards, each showing name, status chip, `played / allotted` and a large "Mark round" button. Swipe actions or a long-press menu for Undo, Add rounds, Mark done. A sticky top bar shows session name, checked-in count and an always-visible **Scan QR** button. Search/filter chips (Waiting, Shooting, Done).
- **QR check-in screen:** full-screen camera view with a clear viewfinder, instant success/fail feedback (colour, vibration, sound optional), a "Enter manually" fallback in the same screen, and a one-field walk-in quick-add sheet.
- **Tournament board (mobile):** player cards grouped or filterable by tier, with big **Pass** and **Fail** buttons, the tier's rule text visible on the card, rounds-left indicator and a one-tap Undo toast.
- **Player Today card:** large numerals for rounds remaining, a clear status chip, a progress ring or segmented bar for played vs allotted, updating with a subtle animation.
- Respect safe-area insets (notches, home indicator); use `100dvh`; prevent accidental pinch-zoom/scroll on action screens; large type that scales with system font size.
- Install-ready: web manifest, maskable icons, splash screen, standalone display, theme-colour matched.

**Responsive scaling**
- Breakpoints: mobile (< 640px), tablet (640-1024px), desktop (>= 1024px). Layout adapts, features stay identical.
- Tablet: two-column where it helps (list + detail).
- Desktop: collapsible left sidebar navigation instead of bottom tabs, multi-pane admin layouts (e.g. live floor list on the left, selected player detail and activity feed on the right), data tables with sorting/filtering for sessions, players and tournament results, keyboard shortcuts for frequent admin actions (e.g. `/` search, `M` mark round on the focused player, `Z` undo).
- Max content width on large screens; no stretched mobile layouts.

**Quality bars**
- Performance: target LCP < 2.5s on mid-range phone over 4G, route-level code splitting, lazy-load the QR scanner, keep initial JS lean, Lighthouse Performance and PWA scores >= 90 on mobile.
- Accessibility: WCAG 2.1 AA (contrast, focus states, labels, screen reader names, keyboard navigation on desktop).
- Always provide empty, loading, error and offline states with helpful copy.
- Common admin actions in at most 2 taps.

## 10. Core screens checklist

Admin: login, session list/create/edit, session detail (check-ins), QR scan + manual/walk-in, live floor, tournament list/builder, tournament live board, players list/detail, audit log, settings (sign out).
Player: OTP login, home (Today card + upcoming), sessions list, tournament view, history, profile.

## 11. Business rules (enforced server-side via Security Rules and Cloud Functions, not only in the UI)

1. `roundsRemaining = roundsAllotted + sum(adjustments) - roundsPlayed` (non-undone); never below 0. An event that would break this is marked `rejected`.
2. One check-in per player per session (document ID).
3. Check-in and round events only while the session is `open`.
4. A tournament attempt consumes exactly one daily round; no attempt if rounds left = 0, and the attempt's tier must equal the entry's current tier.
5. Pass → next tier; Fail → same tier; last-tier pass → `completed`.
6. Undo reverses exactly the last action and is logged as its own event.
7. Players cannot modify anything.
8. Phone numbers are unique and normalized (document ID).
9. Every read/write is scoped to a `sportId` the actor has a membership for; cross-sport access is impossible.
10. The core never contains sport-specific branches; behaviour comes from the sport module.
11. Derived fields (`roundsPlayed`, `roundsRemaining`, entry tier/status, day counters) can only be written by Cloud Functions; Rules reject client writes to them.

## 12. Security requirements

**Authentication and sessions**
- Admin: email + password (strong password policy, no public sign-up; admin created via seed script; password reset via email). Short-lived Firebase ID tokens; the admin can **sign out and revoke refresh tokens** (`revokeRefreshTokens`) from a settings screen or script, and Functions verify with `checkRevoked` for sensitive actions. MFA is intentionally deferred; keep the auth layer abstracted so Firebase MFA (TOTP) can be added later without refactoring.
- Players: Firebase phone OTP. Protect against SMS abuse (SMS pumping): App Check enforced, reCAPTCHA verification, an SMS region allow-list limited to expected countries, per-IP/per-phone throttling, usage quota and billing alerts. Do not reveal whether a phone number is registered. Test phone numbers only in the emulator/dev project.
- Custom claims/membership docs set only by trusted server code or the seed script.

**Authorization (Security Rules, deny by default)**
- Start from `allow read, write: if false;` and open only what is needed.
- Admin of sport X can read/write sport X data (within field and shape validation); players can read only their own check-ins/entries (match `playerUid == request.auth.uid`), published sessions and tournaments of sports they belong to.
- Rules validate shape and types (allowed keys, value ranges, string lengths), forbid client writes to derived fields, allow only `create` (no update/delete) on `events`, `attempts`, `auditLog`, and block unknown fields.
- Prevent IDOR: a client changing a document ID or `sportId` must fail closed.
- Never rely on client-supplied role or UI hiding.

**Input and data**
- Validate every input with Zod in the client and again in Functions. QR payloads are untrusted: validate format and length, never `eval` or navigate to them.
- Output encoding to prevent XSS; strict Content Security Policy; no `dangerouslySetInnerHTML` with user/module data (tier names and rule text are untrusted strings).
- Idempotency via client UUID document IDs; Functions ignore duplicates and reject out-of-policy replays.

**Platform and transport**
- HTTPS only with HSTS; Hosting headers: CSP, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy` (camera only for the app origin), `frame-ancestors 'none'`.
- Firebase web config keys are public by design: restrict the browser API key by HTTP referrer and enable only the needed APIs; security comes from Rules + App Check, so enforce App Check on Firestore, Functions and Auth.
- Service worker: cache the app shell and static assets only; never cache authenticated API responses beyond Firestore's own persistence; on logout clear Firestore persistence (`clearIndexedDbPersistence`/terminate) and caches.
- Functions: least-privilege service account/IAM, input validation, no secrets in code, `maxInstances` limits, App Check enforced on callables.
- No service account keys in the repo or client. Secrets in Firebase config/Secret Manager. `.env.example` provided, `.env` ignored.

**Privacy and ops**
- Minimize PII (name, phone). Mask phone numbers in lists where possible. Provide a data deletion path (delete player + related docs via Function).
- Append-only audit log of all admin actions, written by Functions.
- Dependency hygiene: lockfile committed, `npm audit`/OSV in CI, Dependabot or Renovate.
- Cost-abuse controls ("denial of wallet"): budget alerts, limits on listeners and query size, Functions concurrency caps.
- Scheduled Firestore export for backups and a tested restore.
- Structured logging without PII or tokens; generic errors to users, detailed errors only in logs.

## 13. Security check prompts (run after each phase)

Ask the assistant to produce findings with severity, file/line, exploit scenario and fix, then apply the fixes.

**P1: After Auth and Roles**
> Review authentication and authorization. Check: admin account creation (no public sign-up path), password policy and reset flow, token lifetime and refresh-token revocation, `checkRevoked` use in Functions, phone OTP abuse protections (App Check, reCAPTCHA, region allow-list, throttling, no phone enumeration), custom claims/membership only set by trusted code, and that no client path can grant itself a role. List every Function and state who may call it. Write failing tests for any gap, then fix.

**P2: After Sessions, Players and the player view**
> Audit all Firestore Security Rules. Using `@firebase/rules-unit-testing` against the emulator, prove: a player cannot read another player's check-ins, rounds, entries or phone number by changing IDs or by direct SDK/REST calls; a player cannot write anything; unknown fields are rejected; derived fields cannot be written by clients. Also prove sport isolation: with a second dummy sport seeded in tests, a user with only an Archery membership cannot read or write that sport's data, and omitting or tampering with `sportId` fails closed. Include collection-group queries and realtime listeners.

**P2b: After the sport module system**
> Review the sport module registry and contract. Check that the core has no hard-coded sport names or branches, that a module cannot touch paths or Rules outside its own sport namespace, that module-supplied config and rule text are validated and escaped (no XSS through tier names or rule text), and that a malformed module config fails safely. Confirm a stub second sport needs no core changes.

**P3: After QR and manual check-in**
> Threat-model the check-in flow. Test: forged or malformed QR payloads, replayed or duplicate scans, a ticket for a different session, two simultaneous scans of the same player, oversized input, walk-in creation abuse (duplicate phones, injection characters), check-in on a closed session, and camera permission handling. Confirm uniqueness (doc ID = playerId) and session-open checks are enforced in Rules/Functions, not just the UI.

**P4: After rounds tracking and realtime**
> Review round events, undo and adjustments. Try to push remaining below zero, mark rounds on a closed session, replay the same event twice, write to derived fields directly, update or delete events, and forge another actor's `by` field. Check that listeners are scoped so a player cannot subscribe to another player's data. Verify the trigger marks invalid events rejected, recomputes derived fields correctly under concurrent events, and every change writes an audit entry.

**P5: After tournaments**
> Review the tournament engine: pass/fail transitions, daily round reset, attempts without rounds left, wrong-tier attempts, double promotion from a retried or duplicate event, undo restoring state exactly, multi-day carry-over, concurrent attempts. Write table-driven or property-based tests covering every transition, and confirm invalid transitions are rejected server-side.

**P6: After offline sync and PWA**
> Audit offline behaviour. Check idempotency of replayed writes, ordering and late replays after long offline periods, handling of server rejections after reconnect, cross-user data left in IndexedDB or caches after logout, service worker caching rules (no authenticated responses cached), and stale-data exposure. Test with the network toggled in Playwright.

**P7: After UI**
> Review the UI for security and quality: XSS sinks, unsafe rendering of tier/rule text, CSP compatibility, leaked data in the DOM or logs, camera permission behaviour, plus accessibility (AA contrast, focus order, labels) and mobile performance (Lighthouse). Fix issues.

**P8: Pre-release hardening**
> Perform a full pre-release review: Rules coverage report, App Check enforcement on every product, API key restrictions, Hosting security headers and CSP, dependency audit, secrets scan of repo and bundle, Functions IAM and limits, SMS and billing abuse controls and alerts, backup and restore, logging of PII/tokens, and environment config. Output a prioritized remediation list and fix all high/critical items.

## 14. Vulnerability assessment

Ask the assistant to produce and maintain `SECURITY_ASSESSMENT.md` containing:

**14.1 Threat model (STRIDE)** for these assets: player PII, admin account, round and attempt integrity, tournament results, audit log, Firebase project/billing. For each: threats, existing controls, residual risk.

**14.2 OWASP Top 10 (2021) checklist** with status and evidence:
- A01 Broken Access Control (Security Rules gaps, IDOR, cross-sport access, listener leaks)
- A02 Cryptographic Failures (TLS, secrets handling, token handling)
- A03 Injection (XSS via tier/rule text, QR payload, Function inputs)
- A04 Insecure Design (business-rule bypass, race conditions, offline replay)
- A05 Security Misconfiguration (open Rules, missing App Check, unrestricted API key, headers, CORS, debug config)
- A06 Vulnerable Components (dependency audit)
- A07 Identification and Authentication Failures (OTP abuse, SMS pumping, admin password attacks, session revocation)
- A08 Software and Data Integrity Failures (unsigned builds, CI integrity, replayed queued writes)
- A09 Logging and Monitoring Failures (audit completeness, alerts on anomalies and cost spikes)
- A10 SSRF (any URL fetching in Functions, e.g. a future MakeMyPass integration)

**14.3 Firebase-specific checks**
- Rules: no `if true`, no rules relying on client data for authorization, tested coverage of every path.
- App Check enforced (not just monitored) on Auth, Firestore and Functions.
- API key restrictions, authorized domains list, disabled unused sign-in providers.
- Firestore export permissions and bucket access.
- Cost abuse: runaway listeners, large queries, Function loops (a trigger that writes to the same collection it listens to must not retrigger infinitely), SMS cost caps.

**14.4 Abuse cases to test** (automate where possible):
- Player tries to read or alter another player's rounds.
- Same QR scanned on two phones at once.
- Photographed or shared QR reused by someone else.
- OTP brute force / SMS pumping.
- Offline admin action replayed twice, or replayed after the session closed.
- Negative or huge round adjustments.
- Promotion without a recorded attempt.
- Walk-in spam creating thousands of players.
- Direct SDK calls bypassing the UI.
- Stolen admin device: confirm token revocation and remote sign-out work and that data is cleared on logout.

**14.5 Testing methods:** Rules unit tests in the emulator, static analysis (ESLint security plugins, Semgrep), dependency scanning (`npm audit`, OSV), secrets scanning (gitleaks), dynamic scan (OWASP ZAP baseline) against a staging deploy, Playwright security-flow tests. Wire the automated ones into CI so the build fails on high-severity findings.

**14.6 Reporting format** per finding: ID, title, severity (Critical/High/Medium/Low), affected component, description, proof of concept, fix, status, retest result.

## 15. Build phases (do one at a time; stop for review after each)

1. **Foundation:** Firebase project setup (dev/staging/prod), emulator config, Auth (admin email/password via seed, player phone OTP), memberships and roles, deny-by-default Rules, App Check, audit logging Function. Run P1.
1b. **Sport module system:** module contract, registry, profile selector, Archery module config (labels, round = 6 arrows, tier fields, feature flags) and a stub second sport used only in tests. Run P2b.
2. **Design system and shell:** tokens, themes, responsive layout (bottom tabs on mobile, sidebar on desktop), PWA manifest and service worker, shared components. 
3. **Sessions and player view:** admin create/edit sessions; the player sees them live via the active sport module. Run P2.
4. **Check-in:** QR scan, manual entry, walk-in quick-add, duplicate protection, live status on the player side. Run P3.
5. **Rounds:** allotment, mark played, undo, adjustments, waiting/shooting/done, live remaining on the player side, server validation via triggers. Run P4.
6. **Tournaments:** builder, enrollment, tier board, pass/fail/undo, daily reset, completion. Run P5.
7. **Offline and PWA polish:** offline banners, pending/synced indicators, rejection handling, install flow. Run P6.
8. **History, exports, polish:** player history, CSV export, accessibility, performance tuning. Run P7.
9. **Hardening and release:** full assessment document, CI security gates, backups, budget alerts. Run P8.

## 16. Testing requirements

- Unit tests for Section 11 rules (rounds math, tier transitions).
- Rules tests (emulator) for every collection: allowed and denied cases, including cross-player and cross-sport.
- Function tests for triggers (valid, invalid, duplicate, concurrent events).
- E2E (Playwright, mobile viewport first and desktop): admin creates session → player sees it → admin checks in → admin marks rounds → player sees remaining update live.
- E2E for tournaments: pass, fail, run out of rounds, finish the final tier, undo.
- Offline test: perform actions offline, reconnect, verify each is applied exactly once.
- Visual/responsive checks at 375px, 768px and 1280px; Lighthouse CI on mobile.

## 17. Deliverables

- Working PWA (admin and player) with the above features, deployed on Firebase Hosting (staging at minimum).
- `README.md` (setup, env/config, emulator usage, deploy), `.env.example`.
- `firestore.rules`, `firestore.indexes.json`, `storage` rules if used, Functions source, seed script (1 admin, sample players, 1 open session, 1 tournament with 3 tiers).
- `SECURITY_ASSESSMENT.md` per Section 14.
- Test suites and CI config including security gates.
- `DECISIONS.md` listing assumptions and trade-offs.
- `docs/ADDING_A_SPORT.md` describing the module contract and steps to add a sport, with Archery as the worked example.

## 18. Assumptions to confirm (state the default and proceed)

- Tournaments can span one or more days; rounds reset daily, tier progress carries over.
- Player login is by phone OTP; admin by email + password. MFA is deferred and can be added later.
- Admin role is per sport.
- MakeMyPass integration is unknown, so the `TicketResolver` adapter plus CSV import is used until the export/webhook details arrive.
- Slot capacity is not enforced; capacity is simply the number of check-ins.
- Round top-ups are supported through logged adjustments.
- The product is a universal training platform; only the Archery module ships now.
- One user identity (phone) can later hold profiles in multiple sports, each with isolated data.
- Admin password recovery is via email reset.

## 19. Working rules for the assistant

- Ask before making any decision that changes the rules in Section 11.
- Never put secrets or service account keys in code, logs or the client bundle. Never skip server-side validation.
- Design and test mobile first; check every screen at 375px before scaling up.
- Keep commits small and phase-scoped; explain Rules and schema changes.
- If a requirement is ambiguous, propose the simplest option, note it in `DECISIONS.md`, and continue.
