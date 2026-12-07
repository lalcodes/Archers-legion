import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  initializeTestEnvironment,
  RulesTestEnvironment,
  assertFails,
  assertSucceeds,
} from '@firebase/rules-unit-testing';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { initializeApp as initializeAdminApp, getApps, deleteApp } from 'firebase-admin/app';
import { getFirestore as getAdminFirestore } from 'firebase-admin/firestore';
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import {
  parseTicketCsv,
  parseUntrustedQrPayload,
  WalkInPlayerInputSchema,
} from '@archers-legion/shared';

const PROJECT_ID = 'archers-legion-dev';
let testEnv: RulesTestEnvironment;

describe('P3: Check-in Threat Model, QR Validation & Emulator Trigger Tests', () => {
  const adminUid = 'p3-admin-1';
  const playerUid = 'p3-player-1';

  beforeAll(async () => {
    const rules = readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8');
    testEnv = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: { rules, host: '127.0.0.1', port: 8080 },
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
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'sports', 'archery'), { name: 'Archery', active: true });
      await setDoc(doc(db, 'sports', 'archery', 'members', adminUid), {
        role: 'admin',
        status: 'active',
      });
      await setDoc(doc(db, 'sports', 'archery', 'members', playerUid), {
        role: 'player',
        status: 'active',
      });
      await setDoc(doc(db, 'sports', 'archery', 'sessions', 'sess-open'), {
        date: '2026-12-07',
        startTime: '07:00',
        endTime: '09:00',
        roundsPerPlayer: 6,
        notes: '',
        status: 'open',
      });
      await setDoc(doc(db, 'sports', 'archery', 'sessions', 'sess-closed'), {
        date: '2026-12-06',
        startTime: '07:00',
        endTime: '09:00',
        roundsPerPlayer: 6,
        notes: '',
        status: 'closed',
      });
    });
  });

  it('rejects forged, XSS, URL, malformed, and oversized QR payloads', () => {
    expect(parseUntrustedQrPayload('javascript:alert(1)').kind).toBe('invalid');
    expect(parseUntrustedQrPayload('https://evil.example/qr').kind).toBe('invalid');
    expect(parseUntrustedQrPayload('<script>alert(1)</script>').kind).toBe('invalid');
    expect(parseUntrustedQrPayload('x'.repeat(513)).kind).toBe('invalid');
    expect(parseUntrustedQrPayload('{bad json').kind).toBe('invalid');
    expect(parseUntrustedQrPayload('{"foo":"bar"}').kind).toBe('invalid');

    expect(parseUntrustedQrPayload('MMP-101')).toEqual({
      kind: 'ticket',
      ticketRef: 'MMP-101',
    });
    expect(
      parseUntrustedQrPayload('{"ticketRef":"MMP-101","sessionId":"sess-open"}')
    ).toEqual({
      kind: 'ticket',
      ticketRef: 'MMP-101',
      sessionId: 'sess-open',
    });
    expect(parseUntrustedQrPayload('+91 98765-43210')).toEqual({
      kind: 'phone',
      playerId: '919876543210',
      e164: '+919876543210',
    });
  });

  it('enforces CSV row limits and validates walk-in inputs', () => {
    const tooMany = Array.from({ length: 502 }, (_, i) => `T-${i},User,${919800000000 + i}`).join('\n');
    const res = parseTicketCsv(tooMany);
    expect(res.rows).toHaveLength(0);
    expect(res.errors[0]).toContain('500');

    expect(WalkInPlayerInputSchema.safeParse({ name: '', phone: '+919876543210' }).success).toBe(false);
    expect(WalkInPlayerInputSchema.safeParse({ name: 'A'.repeat(81), phone: '+919876543210' }).success).toBe(false);
  });

  it('enforces uniqueness (doc ID = playerId), session-open check, and onCheckinCreated trigger', async () => {
    const adminDb = testEnv.authenticatedContext(adminUid).firestore();
    const playerId = '919876543210';

    // Closed session check-in must fail in Rules
    await assertFails(
      setDoc(
        doc(adminDb, 'sports', 'archery', 'sessions', 'sess-closed', 'checkins', playerId),
        {
          sportId: 'archery',
          sessionId: 'sess-closed',
          playerUid: null,
          method: 'qr',
          ticketRef: 'MMP-101',
          status: 'waiting',
          roundsAllotted: 6,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }
      )
    );

    // Open session check-in succeeds
    const checkinRef = doc(
      adminDb,
      'sports',
      'archery',
      'sessions',
      'sess-open',
      'checkins',
      playerId
    );
    await assertSucceeds(
      setDoc(checkinRef, {
        sportId: 'archery',
        sessionId: 'sess-open',
        playerUid: null,
        method: 'qr',
        ticketRef: 'MMP-101',
        status: 'waiting',
        roundsAllotted: 6,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // Duplicate / simultaneous second write to same playerId fails in Rules (allow update: if false)
    await assertFails(
      setDoc(checkinRef, {
        sportId: 'archery',
        sessionId: 'sess-open',
        playerUid: null,
        method: 'qr',
        ticketRef: 'MMP-101',
        status: 'waiting',
        roundsAllotted: 6,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // Wait briefly for onCheckinCreated Cloud Function trigger to set derived fields
    const adminSdkDb = getAdminFirestore();
    let roundsPlayed: number | undefined;
    let roundsRemaining: number | undefined;
    for (let i = 0; i < 15; i++) {
      const snap = await adminSdkDb
        .collection('sports')
        .doc('archery')
        .collection('sessions')
        .doc('sess-open')
        .collection('checkins')
        .doc(playerId)
        .get();
      if (typeof snap.data()?.roundsPlayed === 'number') {
        roundsPlayed = snap.data()?.roundsPlayed as number;
        roundsRemaining = snap.data()?.roundsRemaining as number;
        break;
      }
      await new Promise((r) => setTimeout(r, 200));
    }

    expect(roundsPlayed).toBe(0);
    expect(roundsRemaining).toBe(6);

    // Verify player cannot read tickets
    const playerDb = testEnv.authenticatedContext(playerUid).firestore();
    await assertFails(getDoc(doc(playerDb, 'sports', 'archery', 'tickets', 'MMP-101')));
  });
});
