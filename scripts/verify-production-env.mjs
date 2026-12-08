import { readFile } from 'node:fs/promises';

const firebaseRc = JSON.parse(await readFile(new URL('../.firebaserc', import.meta.url), 'utf8'));
const expectedProjectId = firebaseRc.projects?.prod;
if (!expectedProjectId) {
  throw new Error('The prod project alias is missing from .firebaserc.');
}

const requiredVariables = [
  'VITE_FIREBASE_API_KEY',
  'VITE_FIREBASE_AUTH_DOMAIN',
  'VITE_FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_STORAGE_BUCKET',
  'VITE_FIREBASE_MESSAGING_SENDER_ID',
  'VITE_FIREBASE_APP_ID',
  'VITE_RECAPTCHA_SITE_KEY',
];
const missingVariables = requiredVariables.filter((name) => !process.env[name]?.trim());
if (missingVariables.length) {
  throw new Error(
    `Production web config is incomplete. Set these in .env.production.local: ${missingVariables.join(', ')}`
  );
}

if (process.env.VITE_USE_EMULATORS !== 'false') {
  throw new Error('Set VITE_USE_EMULATORS=false in .env.production.local before deploying Hosting.');
}
if (process.env.VITE_FIREBASE_PROJECT_ID !== expectedProjectId) {
  throw new Error(
    `Production web config targets '${process.env.VITE_FIREBASE_PROJECT_ID}', but the prod Firebase alias targets '${expectedProjectId}'.`
  );
}
if (process.env.GCLOUD_PROJECT && process.env.GCLOUD_PROJECT !== expectedProjectId) {
  throw new Error(
    `Firebase CLI selected '${process.env.GCLOUD_PROJECT}', but the production web config targets '${expectedProjectId}'.`
  );
}
if (process.env.VITE_FIREBASE_API_KEY === 'demo-api-key') {
  throw new Error('The demo Firebase API key cannot be used for a production build.');
}

console.log(`Production web config verified for Firebase project '${expectedProjectId}'.`);
