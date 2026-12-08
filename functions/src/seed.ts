import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { SportIdSchema } from '@archers-legion/shared';

async function seed(): Promise<void> {
  const firestoreEmulator = process.env.FIRESTORE_EMULATOR_HOST;
  const authEmulator = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  const usingEmulators = Boolean(firestoreEmulator && authEmulator);
  if (Boolean(firestoreEmulator) !== Boolean(authEmulator)) {
    throw new Error('Set both Firebase Auth and Firestore emulator hosts before seeding.');
  }

  if (!usingEmulators) {
    if (process.env.SEED_ALLOW_NON_EMULATOR !== 'true') {
      throw new Error(
        'Seeding is emulator-only by default. To seed a development project, explicitly set SEED_ALLOW_NON_EMULATOR=true and GCLOUD_PROJECT.'
      );
    }
    if (!process.env.GCLOUD_PROJECT?.trim()) {
      throw new Error('GCLOUD_PROJECT is required when seeding outside the emulators.');
    }
    console.warn(`Non-emulator seed explicitly enabled for project '${process.env.GCLOUD_PROJECT}'.`);
  }

  const projectId =
    process.env.GCLOUD_PROJECT ||
    process.env.FIREBASE_PROJECT_ID ||
    'archers-legion-dev';

  const adminEmail = process.env.SEED_ADMIN_EMAIL?.trim();
  const adminPassword = process.env.SEED_ADMIN_PASSWORD;
  if (!adminEmail || !adminPassword) {
    throw new Error('Set SEED_ADMIN_EMAIL and a unique SEED_ADMIN_PASSWORD before seeding.');
  }
  const adminName = process.env.SEED_ADMIN_NAME || 'Range Admin';
  const sportId = SportIdSchema.parse(process.env.SEED_SPORT_ID || 'archery');

  if (adminPassword.length < 12) {
    throw new Error('SEED_ADMIN_PASSWORD must be at least 12 characters.');
  }

  if (getApps().length === 0) {
    initializeApp({ projectId });
  }

  const auth = getAuth();
  const db = getFirestore();

  let adminUid: string;
  try {
    const existing = await auth.getUserByEmail(adminEmail);
    adminUid = existing.uid;
    await auth.updateUser(adminUid, {
      password: adminPassword,
      displayName: adminName,
      emailVerified: true,
    });
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code;
    if (code !== 'auth/user-not-found') {
      throw err;
    }
    const created = await auth.createUser({
      email: adminEmail,
      password: adminPassword,
      displayName: adminName,
      emailVerified: true,
    });
    adminUid = created.uid;
  }

  await auth.setCustomUserClaims(adminUid, {
    adminSports: { [sportId]: true },
  });

  const sportRef = db.collection('sports').doc(sportId);
  await sportRef.set(
    {
      name: sportId === 'archery' ? 'Archery' : sportId,
      active: true,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  await db
    .collection('users')
    .doc(adminUid)
    .set(
      {
        name: adminName,
        phone: null,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );

  await sportRef
    .collection('members')
    .doc(adminUid)
    .set(
      {
        role: 'admin',
        status: 'active',
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );

  await db.collection('auditLog').add({
    sportId,
    action: 'admin_seeded',
    actorUid: 'seed-script',
    actorRole: 'system',
    targetPath: `sports/${sportId}/members/${adminUid}`,
    at: FieldValue.serverTimestamp(),
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });

  console.log(
    `Seeded admin (${adminUid}) for sport '${sportId}' on project '${projectId}'.`
  );
}

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
