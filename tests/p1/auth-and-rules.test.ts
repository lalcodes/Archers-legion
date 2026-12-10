import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  initializeTestEnvironment,
  RulesTestEnvironment,
  assertFails,
  assertSucceeds,
} from '@firebase/rules-unit-testing';
import {
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  query,
  where,
  serverTimestamp,
} from 'firebase/firestore';
import { initializeApp as initializeAdminApp, getApps, deleteApp } from 'firebase-admin/app';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';
import { getFirestore as getAdminFirestore, FieldValue } from 'firebase-admin/firestore';
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';

const PROJECT_ID = 'demo-archers-legion';
const FUNCTIONS_REGION = 'asia-east2';
const AUTH_EMULATOR = 'http://127.0.0.1:9099';
const FUNCTIONS_EMULATOR = `http://127.0.0.1:5001/${PROJECT_ID}/${FUNCTIONS_REGION}`;

let testEnv: RulesTestEnvironment;

async function signInWithCustomTokenRest(customToken: string): Promise<string> {
  const res = await fetch(
    `${AUTH_EMULATOR}/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=demo-api-key`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: customToken, returnSecureToken: true }),
    }
  );
  if (!res.ok) {
    throw new Error(`Custom token sign-in failed: ${await res.text()}`);
  }
  const data = (await res.json()) as { idToken: string };
  return data.idToken;
}

async function callFunction(
  name: string,
  idToken: string | null,
  data: Record<string, unknown>
): Promise<{ status: number; body: Record<string, unknown> }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (idToken) {
    headers['Authorization'] = `Bearer ${idToken}`;
  }
  const res = await fetch(`${FUNCTIONS_EMULATOR}/${name}`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ data }),
  });
  const body = (await res.json()) as Record<string, unknown>;
  return { status: res.status, body };
}

describe('P1: Auth, Roles, Deny-by-Default Rules, and Revocation', () => {
  const adminUid = 'admin-uid-1';
  const playerUid = 'player-uid-1';
  const otherPlayerUid = 'player-uid-2';
  const rogueUid = 'rogue-email-uid';

  beforeAll(async () => {
    const rules = readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8');
    testEnv = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: {
        rules,
        host: '127.0.0.1',
        port: 8080,
      },
    });

    if (getApps().length === 0) {
      initializeAdminApp({ projectId: PROJECT_ID });
    }
  });

  afterAll(async () => {
    await testEnv.cleanup();
    for (const app of getApps()) {
      await deleteApp(app);
    }
  });

  beforeEach(async () => {
    await testEnv.clearFirestore();

    const adminDb = getAdminFirestore();
    await adminDb.collection('sports').doc('archery').set({
      name: 'Archery',
      active: true,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    await adminDb.collection('sports').doc('other_sport').set({
      name: 'Other Sport',
      active: true,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    await adminDb.collection('users').doc(adminUid).set({
      name: 'Range Admin',
      phone: null,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    await adminDb
      .collection('sports')
      .doc('archery')
      .collection('members')
      .doc(adminUid)
      .set({
        role: 'admin',
        status: 'active',
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

    await adminDb.collection('users').doc(playerUid).set({
      name: 'Archer One',
      phone: '+919876543210',
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    await adminDb
      .collection('sports')
      .doc('archery')
      .collection('members')
      .doc(playerUid)
      .set({
        role: 'player',
        status: 'active',
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

    await adminDb.collection('auditLog').add({
      sportId: 'archery',
      action: 'admin_seeded',
      actorUid: 'seed-script',
      actorRole: 'system',
      targetPath: `sports/archery/members/${adminUid}`,
      at: FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    await adminDb.collection('auditLog').add({
      sportId: 'other_sport',
      action: 'admin_seeded',
      actorUid: 'seed-script',
      actorRole: 'system',
      targetPath: 'sports/other_sport/members/someone',
      at: FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
  });

  describe('Firestore Security Rules (Deny-by-default)', () => {
    it('denies all reads and writes to unauthenticated clients', async () => {
      const unauthDb = testEnv.unauthenticatedContext().firestore();
      await assertFails(getDoc(doc(unauthDb, 'users', playerUid)));
      await assertFails(getDoc(doc(unauthDb, 'sports', 'archery')));
      await assertFails(
        getDoc(doc(unauthDb, 'sports', 'archery', 'members', playerUid))
      );
      await assertFails(getDocs(collection(unauthDb, 'auditLog')));
      await assertFails(
        setDoc(doc(unauthDb, 'arbitrary', 'doc1'), { foo: 'bar' })
      );
    });

    it('prevents any client from creating or modifying memberships/roles', async () => {
      const playerDb = testEnv.authenticatedContext(playerUid).firestore();
      const rogueDb = testEnv.authenticatedContext(rogueUid).firestore();

      await assertFails(
        setDoc(doc(playerDb, 'sports', 'archery', 'members', playerUid), {
          role: 'admin',
          status: 'active',
        })
      );
      await assertFails(
        updateDoc(doc(playerDb, 'sports', 'archery', 'members', playerUid), {
          role: 'admin',
        })
      );
      await assertFails(
        setDoc(doc(rogueDb, 'sports', 'archery', 'members', rogueUid), {
          role: 'admin',
          status: 'active',
        })
      );
      await assertFails(
        deleteDoc(doc(playerDb, 'sports', 'archery', 'members', playerUid))
      );
    });

    it('restricts users/{uid} reads to self and updates to name only', async () => {
      const playerDb = testEnv.authenticatedContext(playerUid).firestore();
      const otherDb = testEnv.authenticatedContext(otherPlayerUid).firestore();

      await assertSucceeds(getDoc(doc(playerDb, 'users', playerUid)));
      await assertFails(getDoc(doc(otherDb, 'users', playerUid)));
      await assertFails(getDocs(collection(playerDb, 'users')));

      // Valid name update
      await assertSucceeds(
        updateDoc(doc(playerDb, 'users', playerUid), {
          name: 'Archer One Updated',
          updatedAt: serverTimestamp(),
        })
      );

      // Cannot update phone or add unknown field
      await assertFails(
        updateDoc(doc(playerDb, 'users', playerUid), {
          phone: '+911111111111',
          updatedAt: serverTimestamp(),
        })
      );
      await assertFails(
        updateDoc(doc(playerDb, 'users', playerUid), {
          name: 'Hacker',
          role: 'admin',
          updatedAt: serverTimestamp(),
        })
      );
    });

    it('enforces sport-scoped auditLog access (admin of archery cannot read other_sport)', async () => {
      const adminDb = testEnv.authenticatedContext(adminUid).firestore();
      const playerDb = testEnv.authenticatedContext(playerUid).firestore();

      // Player cannot read auditLog
      await assertFails(
        getDocs(
          query(
            collection(playerDb, 'auditLog'),
            where('sportId', '==', 'archery')
          )
        )
      );

      // Admin can read archery auditLog
      await assertSucceeds(
        getDocs(
          query(
            collection(adminDb, 'auditLog'),
            where('sportId', '==', 'archery')
          )
        )
      );

      // Admin of archery CANNOT read other_sport auditLog or unfiltered auditLog
      await assertFails(
        getDocs(
          query(
            collection(adminDb, 'auditLog'),
            where('sportId', '==', 'other_sport')
          )
        )
      );
      await assertFails(getDocs(collection(adminDb, 'auditLog')));

      // Nobody can write auditLog from client
      await assertFails(
        setDoc(doc(adminDb, 'auditLog', 'forged'), {
          sportId: 'archery',
          action: 'admin_seeded',
        })
      );
    });
  });

  describe('Cloud Functions: Onboarding & Refresh Token Revocation', () => {
    it('rejects unauthenticated and email-password callers on ensurePlayerProfile', async () => {
      const unauthRes = await callFunction('ensurePlayerProfile', null, {
        sportId: 'archery',
      });
      expect(unauthRes.status).toBe(401);

      const adminAuth = getAdminAuth();
      const emailUid = 'rogue-email-user-1';
      try {
        await adminAuth.deleteUser(emailUid);
      } catch {
        // ignore if not exists
      }
      await adminAuth.createUser({
        uid: emailUid,
        email: 'rogue@example.com',
        password: 'Password123456',
      });
      // Sign in via email/password REST so sign_in_provider is 'password'
      const signInRes = await fetch(
        `${AUTH_EMULATOR}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-api-key`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: 'rogue@example.com',
            password: 'Password123456',
            returnSecureToken: true,
          }),
        }
      );
      const { idToken } = (await signInRes.json()) as { idToken: string };

      const emailRes = await callFunction('ensurePlayerProfile', idToken, {
        sportId: 'archery',
      });
      expect(emailRes.status).toBe(400);
      expect((emailRes.body.error as { status: string }).status).toBe(
        'FAILED_PRECONDITION'
      );
    });

    it('revokes admin refresh tokens and rejects revoked ID tokens via checkRevoked', async () => {
      const adminAuth = getAdminAuth();
      const testAdminUid = 'revoke-test-admin';
      try {
        await adminAuth.deleteUser(testAdminUid);
      } catch {
        // ignore
      }
      await adminAuth.createUser({
        uid: testAdminUid,
        email: 'revoke-admin@archerslegion.local',
        password: 'StrongPassword!2026',
      });

      const adminDb = getAdminFirestore();
      await adminDb
        .collection('sports')
        .doc('archery')
        .collection('members')
        .doc(testAdminUid)
        .set({
          role: 'admin',
          status: 'active',
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      const signInRes = await fetch(
        `${AUTH_EMULATOR}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-api-key`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: 'revoke-admin@archerslegion.local',
            password: 'StrongPassword!2026',
            returnSecureToken: true,
          }),
        }
      );
      const { idToken } = (await signInRes.json()) as { idToken: string };

      // Ensure at least 1s elapses so tokensValidAfterTime (1s resolution) > auth_time
      await new Promise((r) => setTimeout(r, 1100));

      // First call revokes the session
      const revokeRes = await callFunction('revokeAdminSession', idToken, {
        sportId: 'archery',
      });
      expect(revokeRes.status, JSON.stringify(revokeRes.body)).toBe(200);
      expect((revokeRes.body.result as { revoked: boolean }).revoked).toBe(true);

      // Reusing the same ID token must now be rejected (checkRevoked: true)
      const secondRes = await callFunction('revokeAdminSession', idToken, {
        sportId: 'archery',
      });
      expect(secondRes.status).toBe(401);
    });

    it('onboards a Phone OTP player via ensurePlayerProfile and links walk-in records', async () => {
      const phone = '+919876543219';
      const sendRes = await fetch(
        `${AUTH_EMULATOR}/identitytoolkit.googleapis.com/v1/accounts:sendVerificationCode?key=demo-api-key`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ phoneNumber: phone }),
        }
      );
      const { sessionInfo } = (await sendRes.json()) as { sessionInfo: string };

      const codesRes = await fetch(
        `${AUTH_EMULATOR}/emulator/v1/projects/${PROJECT_ID}/verificationCodes`
      );
      const { verificationCodes } = (await codesRes.json()) as {
        verificationCodes: Array<{ sessionInfo: string; code: string }>;
      };
      const match = verificationCodes.find((v) => v.sessionInfo === sessionInfo);
      expect(match).toBeDefined();

      const verifyRes = await fetch(
        `${AUTH_EMULATOR}/identitytoolkit.googleapis.com/v1/accounts:signInWithPhoneNumber?key=demo-api-key`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionInfo, code: match!.code }),
        }
      );
      const { idToken, localId } = (await verifyRes.json()) as {
        idToken: string;
        localId: string;
      };

      // Pre-seed a walk-in player with this phone (uid: null)
      const adminDb = getAdminFirestore();
      const sportRef = adminDb.collection('sports').doc('archery');
      await adminDb
        .collection('sports').doc('archery')
        .collection('players')
        .doc('919876543219')
        .set({
          name: 'Walk-in Archer',
          phone,
          uid: null,
          source: 'walk-in',
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });

      for (const [sessionId, status] of [['open-session', 'open'], ['closed-session', 'closed']]) {
        const sessionRef = sportRef.collection('sessions').doc(sessionId);
        await sessionRef.set({ status });
        await sessionRef.collection('checkins').doc('919876543219').set({ playerUid: null });
      }
      const tournamentRef = sportRef.collection('tournaments').doc('old-cup');
      await tournamentRef.set({ status: 'closed' });
      await tournamentRef.collection('entries').doc('919876543219').set({ playerUid: null });

      const onboardRes = await callFunction('ensurePlayerProfile', idToken, {
        sportId: 'archery',
      });
      expect(onboardRes.status).toBe(200);
      expect(onboardRes.body.result).toEqual({
        uid: localId,
        sportId: 'archery',
        playerId: '919876543219',
      });

      const linkedPlayer = await adminDb
        .collection('sports')
        .doc('archery')
        .collection('players')
        .doc('919876543219')
        .get();
      expect(linkedPlayer.data()?.uid).toBe(localId);
      expect(linkedPlayer.data()?.historyBackfillComplete).toBe(true);

      for (const sessionId of ['open-session', 'closed-session']) {
        const linkedCheckin = await adminDb
          .collection('sports').doc('archery').collection('sessions').doc(sessionId)
          .collection('checkins').doc('919876543219').get();
        expect(linkedCheckin.data()?.playerUid).toBe(localId);
      }
      const linkedEntry = await tournamentRef.collection('entries').doc('919876543219').get();
      expect(linkedEntry.data()?.playerUid).toBe(localId);

      const memberDoc = await adminDb
        .collection('sports')
        .doc('archery')
        .collection('members')
        .doc(localId)
        .get();
      expect(memberDoc.data()?.role).toBe('player');
      expect(memberDoc.data()?.status).toBe('active');
    });

    it('denies revokeAdminSession to non-admin users', async () => {
      const adminAuth = getAdminAuth();
      const customToken = await adminAuth.createCustomToken(playerUid);
      const idToken = await signInWithCustomTokenRest(customToken);

      const res = await callFunction('revokeAdminSession', idToken, {
        sportId: 'archery',
      });
      expect(res.status).toBe(403);
    });
  });
});
