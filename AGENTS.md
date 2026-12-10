# Project Guide

## Overview

Archers Legion is a mobile-first React Progressive Web App for sports training administration. Archery is the first sport module. Admins manage sessions, check-ins, live round progress, players, and tournaments; players sign in by phone OTP and view their sessions and progress. Firebase Auth, Firestore, and Cloud Functions provide identity, storage, realtime updates, validation, and derived progress.

## Structure and data flow

- `apps/web`: React 19, TypeScript, Vite, Tailwind CSS 4, Firebase client SDK, and PWA configuration. `src/pages` contains admin/player screens, `src/components` shared UI, `src/repositories` Firestore access, `src/lib` Firebase/auth helpers, and `src/modules` sport-specific UI.
- `functions`: Firebase Cloud Functions v2 in TypeScript. `src` contains auth (`ensurePlayerProfile`, `revokeAdminSession`), check-in, round, tournament (`enrollTournamentPlayer`, `onTournamentAttemptCreated`), and admin (`adminClearData`, `adminRemoveFromEvent`) handlers, plus audit helpers. `src/seed.ts` creates an admin and initial sport membership; it is emulator-only unless non-emulator seeding is explicitly enabled.
- `packages/shared`: Zod schemas, shared types, sport module contracts/registry, and domain helpers used by both web and Functions.
- `tests`: Vitest unit, Firestore Rules, Functions, and security suites organized by phase.
- Root Firebase configuration, `firestore.rules`, and `firestore.indexes.json` configure emulators/deployment and database access. Hosting uses deploy target `main`, mapped in `.firebaserc` to the `archerslegion` site for the `prod` project only.
- `docs/ADDING_A_SPORT.md`, `DECISIONS.md`, and `SECURITY_ASSESSMENT.md` contain design and security guidance. Read these before changing related behavior.

Typical data flow: the web app authenticates with Firebase Auth, reads the active sport's membership and scoped Firestore data, and subscribes to live updates. Admin actions write validated session/check-in/round/tournament data through repositories or callable Functions. Firestore Rules authorize direct client access; Cloud Functions process trusted onboarding and append-only event records, update derived counts transactionally, and write audit records. Player pages query records scoped to the signed-in UID and sport. Firestore uses memory-only web caching to prevent private records from persisting between users; the service worker caches only app-shell assets.

Tournament rules: challenge points are nonnegative and each challenge contributes its points at most once per player's score, even if the final challenge is passed repeatedly. Fails score zero; Undo replays the remaining attempt history. A player's local tournament day is based on the `Asia/Kolkata` date of the server `createdAt` timestamp. The UI distinguishes completed entries from players who have run out of rounds for the day. See `docs/TOURNAMENT_SCORING.md` for the scoring and progress details.

## Prerequisites and commands

- Node.js 22.9 or newer (Cloud Functions runtime Node 22); Java 17 or newer for Firebase emulators.
- Install dependencies from the repository root with `npm install` (CI uses `npm ci`).
- Copy `.env.example` to `.env`; use emulator settings for local development. Set a unique `SEED_ADMIN_PASSWORD` of at least 12 characters before seeding. Never commit `.env` or real credentials. The seed script requires both Auth and Firestore emulator hosts, unless explicitly authorized for a development project.
- `npm run build`: build shared package, Functions, and web app.
- `npm run typecheck`: type-check all workspaces.
- `npm run dev`: start the Vite web development server.
- Local emulator note: `npm run emulators` currently starts Auth, Firestore, Functions, and Hosting, but fails target validation because Hosting target `main` is mapped only for `prod`, while the default project is `archers-legion-dev`. For local app development, build the Functions source and start only the needed services:
  ```powershell
  npm run build:functions:deploy
  npx firebase emulators:start --only auth,firestore,functions --project archers-legion-dev
  ```
  Run the Vite app separately with `npm run dev`. Do not point local emulators at `prod` to work around the target mismatch.
- Seed while emulators are running (PowerShell): `$env:FIRESTORE_EMULATOR_HOST='127.0.0.1:8080'; $env:FIREBASE_AUTH_EMULATOR_HOST='127.0.0.1:9099'; npm run seed`. Configure the seed account through `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, and `SEED_ADMIN_NAME` in local environment; seed passwords must be at least 12 characters.
- `npm test`: runs all discovered suites and requires Auth, Firestore, and Functions emulators for emulator-backed tests. `npm run test:p1`, `npm run test:p2`, `npm run test:p3`, and `npm run test:functions` orchestrate their required emulators. `npm run test:p2b` and `npx vitest run tests/p5` are emulator-independent. CI also runs P4 through `npx firebase emulators:exec --only auth,firestore,functions "vitest run tests/p4"`; there is no root `test:p4` script.

## App Check and Hosting deployment

- The web client currently initializes Firebase App Check with `ReCaptchaEnterpriseProvider` using `VITE_RECAPTCHA_SITE_KEY`; it is not currently configured with `ReCaptchaV3Provider`. Emulator Functions disable App Check enforcement because the Emulator Suite has no App Check emulator; deployed callable Functions enforce it.
- `.firebaserc` maps Hosting target `main` to Hosting site `archerslegion` only under project `archers-legion-prod` (`prod` alias). For the configured target, deploy with `npx firebase deploy --only hosting:main --project prod`. Do not use `hosting:main` with the `dev` alias unless a dev target mapping is intentionally added.

## Conventions

- Preserve the existing design, stack, and structure unless the user asks to change them.
- Make small, focused changes that fit the current workspace boundaries and patterns.
- Ask before deleting files or adding dependencies.
- Run the build or relevant tests after each change, as requested by the project owner. Prefer the narrow relevant test first; emulator suites need their emulators running.
- Use TypeScript and shared Zod validation at trust boundaries. Keep sport data under `sports/{sportId}/...`; use shared sport path validation and preserve Firestore Rules authorization.
- Keep server-derived fields and privileged role changes server-controlled. Keep event/audit histories append-only where current rules require it.
- Render untrusted strings as normal React text; do not introduce `dangerouslySetInnerHTML`. Do not cache authenticated Firebase responses in the service worker.
- Follow existing formatting, naming, and repository conventions. Update relevant docs when behavior or commands change.

## Known repository observations

- `.env` is local and ignored by Git. Do not inspect, print, or commit its values; seed passwords must be unique and at least 12 characters.
- This guide is the project-level `AGENTS.md`. At the time it was created, no separate `GEMINI.md`, `.agent`, or `.agents` project notes were present.
- The package manifests use semver ranges and the lockfile pins installed versions. CI runs `npm audit --omit=dev --audit-level=high` for deployable dependencies; development and emulator tooling may still have audit findings and should be tracked separately.
- `apps/web/dist`, `functions/lib`, and `packages/shared/dist` are generated build outputs; do not edit them by hand.
