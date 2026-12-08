# Archers Legion — Universal Training Session Management Platform

A mobile-first Progressive Web App (PWA) on Firebase for managing training sessions, attendance/check-in, per-session progress tracking, and tournaments/challenges. **Archery** is the first sport module on top of a sport-agnostic core.

## Workspace Structure

- `packages/shared` — Shared Zod schemas, phone normalization, and TypeScript types.
- `functions` — Firebase Cloud Functions (2nd gen, TypeScript) and admin seed script.
- `apps/web` — React + Vite + TypeScript PWA.
- `tests/` — Vitest unit, Firestore Rules, Cloud Functions, and security test suites.

## Prerequisites

- Node.js `>= 22.9.0` (Cloud Functions deploy on Node 22)
- Java JDK `>= 17` (required for the Firebase Emulator Suite)
- `npm install` at the repository root

## Local Development (Firebase Emulator Suite)

1. Copy `.env.example` to `.env` (never commit `.env`):
   ```bash
   Copy-Item .env.example .env
   ```
   Set a unique `SEED_ADMIN_PASSWORD` of at least 12 characters in `.env` before seeding. The seed script refuses non-emulator use unless explicitly enabled for a development project.
2. Build workspaces:
   ```bash
   npm run build
   ```
3. Start the Firebase Emulator Suite (Auth, Firestore, Functions, Hosting):
   ```bash
   npm run emulators
   ```
4. Seed the default Archery sport and Admin user (in another terminal while emulators are running):
   ```bash
   `$env:FIRESTORE_EMULATOR_HOST='127.0.0.1:8080'; $env:FIREBASE_AUTH_EMULATOR_HOST='127.0.0.1:9099'; npm run seed`
   ```
5. Start the web app:
   ```bash
   npm run dev
   ```

## Running Tests

Run the Phase 1 security, Rules, and Functions tests against the Emulator Suite:

```bash
npm run test:p1
```

`npm run test:p2`, `npm run test:p3`, and `npm run test:functions` also start the required emulators. `npm run test:p2b` and `npx vitest run tests/p5` are emulator-independent. `npm test` runs all discovered suites and therefore requires the Firebase emulators to be running.
