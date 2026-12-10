import { readFile } from 'node:fs/promises';

const firebaseRc = JSON.parse(await readFile(new URL('../.firebaserc', import.meta.url), 'utf8'));
const stagingProject = firebaseRc.projects?.staging;

if (!stagingProject || stagingProject === firebaseRc.projects?.prod) {
  throw new Error('The staging alias must point to a separate Firebase project.');
}

if (process.env.GCLOUD_PROJECT && process.env.GCLOUD_PROJECT !== stagingProject) {
  throw new Error('Deploy the staging config to the staging Firebase project.');
}

if (
  process.env.VITE_FIREBASE_PROJECT_ID !== stagingProject ||
  process.env.VITE_FIREBASE_AUTH_DOMAIN !== `${stagingProject}.firebaseapp.com` ||
  process.env.VITE_USE_EMULATORS !== 'false'
) {
  throw new Error('Staging requires the staging project ID and Auth domain, with emulators disabled. Check .env.staging.local and shell overrides.');
}

console.log(`Staging web config verified for Firebase project '${stagingProject}'.`);
