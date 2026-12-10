# Archers Legion

A mobile-first app for running archery training sessions and tournaments.

**Live app:** [archerslegion.web.app](https://archerslegion.web.app)

## What it does

- Admins create sessions and tournaments, check players in, and track progress live.
- Players sign in by phone and view their sessions and progress.
- Designed for archery clubs, coaches, and range administrators.

## Screenshots

Placeholder previews; replace these with real screenshots when ready.

| Admin dashboard | Mobile view |
| --- | --- |
| ![Admin dashboard placeholder](docs/images/dashboard-placeholder.svg) | ![Mobile app placeholder](docs/images/mobile-placeholder.svg) |

## Tech

React, TypeScript, Vite, Tailwind CSS, Firebase Authentication, Firestore, Cloud Functions, and Firebase Hosting.

## Run locally

Requires Node.js 22.9+, Java 17+, and npm. Local development uses Firebase emulators.

1. Install dependencies and configure local environment:

   ```powershell
   npm install
   Copy-Item .env.example .env
   ```

   Set a unique `SEED_ADMIN_PASSWORD` of at least 12 characters in `.env`.

2. Start Auth, Firestore, and Functions emulators in one terminal:

   ```powershell
   npm run build:functions:deploy
   npx firebase emulators:start --only auth,firestore,functions --project archers-legion-dev
   ```

3. Seed a local admin from another terminal:

   ```powershell
   $env:FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080'
   $env:FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099'
   npm run seed
   ```

4. Start the web app in a third terminal:

   ```powershell
   npm run dev
   ```

The local sign-in account is the seed email and password from `.env`. Emulator accounts and data are separate from production.

## Tests

Run `npm run test:p2b` and `npx vitest run tests/p5` for emulator-independent suites. Other security suites require the Firebase emulators.
