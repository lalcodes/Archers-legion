# Project Guide

## Overview

Archers Legion is a mobile-first React Progressive Web App for sports training administration. Archery is the first sport module. Admins manage sessions, check-ins, live round progress, players, and tournaments; players sign in by phone OTP and view their sessions and progress. Firebase Auth, Firestore, and Cloud Functions provide identity, storage, realtime updates, validation, and derived progress.

## Structure and data flow

- `apps/web`: React 19, TypeScript, Vite, Tailwind CSS 4, Firebase client SDK, and PWA configuration. `src/pages` contains admin/player screens, `src/components` shared UI, `src/repositories` Firestore access, `src/lib` Firebase/auth helpers, and `src/modules` sport-specific UI.
- `functions`: Firebase Cloud Functions v2 in TypeScript. `src` contains auth, check-in, round, tournament, admin, and audit handlers. `src/seed.ts` creates a local/dev admin and initial sport membership.
- `packages/shared`: Zod schemas, shared types, sport module contracts/registry, and domain helpers used by both web and Functions.
- `tests`: Vitest unit, Firestore Rules, Functions, and security suites organized by phase.
- Root Firebase configuration, `firestore.rules`, and `firestore.indexes.json` configure emulators/deployment and database access.
- `docs/ADDING_A_SPORT.md`, `DECISIONS.md`, and `SECURITY_ASSESSMENT.md` contain design and security guidance. Read these before changing related behavior.

Typical data flow: the web app authenticates with Firebase Auth, reads the active sport's membership and scoped Firestore data, and subscribes to live updates. Admin actions write validated session/check-in/round/tournament data through repositories or callable Functions. Firestore Rules authorize direct client access; Cloud Functions process trusted onboarding and append-only event records, update derived counts transactionally, and write audit records. Player pages query records scoped to the signed-in UID and sport. Firestore persistence and the service worker support offline use; authenticated API responses must not be added to service worker caching.

## Prerequisites and commands

- Node.js 20 or newer; Java 17 or newer for Firebase emulators.
- Install dependencies from the repository root with `npm install` (CI uses `npm ci`).
- Copy `.env.example` to `.env`; use emulator settings for local development. Never commit `.env` or real credentials. The seed script can create/update an admin, so run it only against the intended emulator or explicitly configured development project.
- `npm run build`: build shared package, Functions, and web app.
- `npm run typecheck`: type-check all workspaces.
- `npm run dev`: start the Vite web development server.
- `npm run emulators`: start Auth, Firestore, Functions, and Hosting emulators (plus the Emulator UI).
- Seed while emulators are running (PowerShell): `$env:FIRESTORE_EMULATOR_HOST='127.0.0.1:8080'; $env:FIREBASE_AUTH_EMULATOR_HOST='127.0.0.1:9099'; npm run seed`. Configure the seed account through `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, and `SEED_ADMIN_NAME` in local environment; seed passwords must be at least 12 characters.
- `npm test`: run all Vitest tests that do not require emulator orchestration. Phase scripts include `npm run test:p1`, `npm run test:p2`, `npm run test:p2b`, and `npm run test:p3`; `tests/p4` and `tests/p5` can be run with `npx vitest run tests/p4` and `npx vitest run tests/p5`. Emulator-dependent suites require the corresponding Firebase emulators.
- The README's `npm run test:p1` is the documented emulator security test entry point. `package.json` also has `test:rules` and `test:functions` scripts whose paths (`tests/rules`, `tests/functions`) do not match the current `tests/p*` layout; do not rely on these without correcting them.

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

- `.env` exists locally and is ignored by Git, but currently contains the documented default seed password. Replace it with a unique local value and never use that default in a deployed project.
- No `AGENTS.md`, `GEMINI.md`, `.agent`, or `.agents` project notes were present when this guide was created.
- The package manifests use semver ranges and the lockfile pins installed versions. CI runs `npm audit --audit-level=high`; verify dependency freshness/security through that workflow rather than assuming a version is outdated from its number alone.
- `apps/web/dist`, `functions/lib`, and `packages/shared/dist` are generated build outputs; do not edit them by hand.
