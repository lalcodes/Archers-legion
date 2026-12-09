import { initializeApp, getApps } from 'firebase/app';
import { getAuth, connectAuthEmulator } from 'firebase/auth';
import {
  initializeFirestore,
  memoryLocalCache,
  clearIndexedDbPersistence,
  connectFirestoreEmulator,
} from 'firebase/firestore';
import { getFunctions, connectFunctionsEmulator } from 'firebase/functions';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';

const useEmulators = import.meta.env.VITE_USE_EMULATORS === 'true';
const functionsRegion = 'asia-east2';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || (useEmulators ? 'demo-api-key' : ''),
  authDomain:
    import.meta.env.VITE_FIREBASE_AUTH_DOMAIN ||
    (useEmulators ? 'archers-legion-dev.firebaseapp.com' : ''),
  projectId:
    import.meta.env.VITE_FIREBASE_PROJECT_ID ||
    (useEmulators ? 'archers-legion-dev' : ''),
  storageBucket:
    import.meta.env.VITE_FIREBASE_STORAGE_BUCKET ||
    (useEmulators ? 'archers-legion-dev.appspot.com' : ''),
  messagingSenderId:
    import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID ||
    (useEmulators ? '000000000000' : ''),
  appId:
    import.meta.env.VITE_FIREBASE_APP_ID ||
    (useEmulators ? '1:000000000000:web:0000000000000000000000' : ''),
};

export const app =
  getApps().length === 0 ? initializeApp(firebaseConfig) : getApps()[0];

if (typeof window !== 'undefined') {
  if (useEmulators) {
    (
      window as unknown as { FIREBASE_APPCHECK_DEBUG_TOKEN?: boolean }
    ).FIREBASE_APPCHECK_DEBUG_TOKEN = true;
  }

  const siteKey = import.meta.env.VITE_RECAPTCHA_SITE_KEY;
  if (siteKey) {
    initializeAppCheck(app, {
      provider: new ReCaptchaEnterpriseProvider(siteKey),
      isTokenAutoRefreshEnabled: true,
    });
  }
}

export const auth = getAuth(app);

export const db = initializeFirestore(app, {
  // Keep player and roster documents out of persistent browser storage. Firebase
  // recommends memory-only caching for data that must not survive user sessions.
  localCache: memoryLocalCache(),
});

// Remove IndexedDB data left by app versions that enabled persistent caching.
export const clearLegacyFirestoreCache = clearIndexedDbPersistence(db).catch((error: unknown) => {
  console.warn('Could not clear legacy Firestore cache:', error);
});

export const functions = getFunctions(app, functionsRegion);

if (useEmulators) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  connectFunctionsEmulator(functions, '127.0.0.1', 5001);
}
