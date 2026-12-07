import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  initializeTestEnvironment,
  RulesTestEnvironment,
  assertFails,
  assertSucceeds,
} from '@firebase/rules-unit-testing';
import {
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { initializeApp as initializeAdminApp, getApps, deleteApp } from 'firebase-admin/app';
import { getFirestore as getAdminFirestore } from 'firebase-admin/firestore';
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { evaluateRoundEvents } from '@archers-legion/shared';

const PROJECT_ID = 'archers-legion-dev';
let testEnv: RulesTestEnvironment;

describe('P4: Rounds Math, Security Rules & onRoundEventCreated Trigger', () => {
  const adminUid = 'p4-admin-1';
  const playerId = '919876543210';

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
      await setDoc(doc(db, 'sports', 'archery', 'sessions', 'sess-open'), {
        date: '2026-12-07',
        startTime: '07:00',
        endTime: '09:00',
        roundsPerPlayer: 2,
        notes: '',
        status: 'open',
      });
      await setDoc(doc(db, 'sports', 'archery', 'sessions', 'sess-closed'), {
        date: '2026-12-06',
        startTime: '07:00',
        endTime: '09:00',
        roundsPerPlayer: 2,
        notes: '',
        status: 'closed',
      });
      await setDoc(
        doc(db, 'sports', 'archery', 'sessions', 'sess-open', 'checkins', playerId),
        {
          sportId: 'archery',
          sessionId: 'sess-open',
          playerUid: null,
          method: 'manual',
          ticketRef: null,
          status: 'waiting',
          roundsAllotted: 2,
          roundsPlayed: 0,
          roundsRemaining: 2,
        }
      );
    });
  });

  it('evaluates Section 11 round math, undo, and adjustments', () => {
    const r1 = evaluateRoundEvents(2, [], { type: 'round_played', delta: null });
    expect(r1.valid).toBe(true);
    expect(r1.state).toEqual({ roundsPlayed: 1, roundsRemaining: 1, status: 'shooting' });

    const r2 = evaluateRoundEvents(
      2,
      [{ type: 'round_played', delta: null }],
      { type: 'round_played', delta: null }
    );
    expect(r2.valid).toBe(true);
    expect(r2.state).toEqual({ roundsPlayed: 2, roundsRemaining: 0, status: 'done' });

    const rOver = evaluateRoundEvents(
      2,
      [
        { type: 'round_played', delta: null },
        { type: 'round_played', delta: null },
      ],
      { type: 'round_played', delta: null }
    );
    expect(rOver.valid).toBe(false);

    const rUndo = evaluateRoundEvents(
      2,
      [
        { type: 'round_played', delta: null },
        { type: 'round_played', delta: null },
      ],
      { type: 'round_undone', delta: null }
    );
    expect(rUndo.valid).toBe(true);
    expect(rUndo.state).toEqual({ roundsPlayed: 1, roundsRemaining: 1, status: 'shooting' });

    const rNegAdj = evaluateRoundEvents(2, [], { type: 'adjustment', delta: -3 });
    expect(rNegAdj.valid).toBe(false);
  });

  it('enforces append-only events, blocks forged actor/closed session, and updates derived fields via trigger', async () => {
    const adminDb = testEnv.authenticatedContext(adminUid).firestore();
    const eventsPath = (id: string) =>
      doc(
        adminDb,
        'sports',
        'archery',
        'sessions',
        'sess-open',
        'checkins',
        playerId,
        'events',
        id
      );

    // Forged `by` fails Rules
    await assertFails(
      setDoc(eventsPath('evt-forged-1'), {
        type: 'round_played',
        delta: null,
        reason: null,
        by: 'someone-else',
        clientTs: Date.now(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // Closed session event fails Rules
    await assertFails(
      setDoc(
        doc(
          adminDb,
          'sports',
          'archery',
          'sessions',
          'sess-closed',
          'checkins',
          playerId,
          'events',
          'evt-closed-1'
        ),
        {
          type: 'round_played',
          delta: null,
          reason: null,
          by: adminUid,
          clientTs: Date.now(),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }
      )
    );

    // Valid round_played event
    await assertSucceeds(
      setDoc(eventsPath('evt-valid-1'), {
        type: 'round_played',
        delta: null,
        reason: null,
        by: adminUid,
        clientTs: Date.now(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // Events are append-only: update and delete must fail
    await assertFails(updateDoc(eventsPath('evt-valid-1'), { type: 'round_undone' }));
    await assertFails(deleteDoc(eventsPath('evt-valid-1')));

    // Verify trigger updated derived fields on checkin
    const adminSdkDb = getAdminFirestore();
    let checkinData: Record<string, unknown> | undefined;
    for (let i = 0; i < 15; i++) {
      const snap = await adminSdkDb
        .collection('sports')
        .doc('archery')
        .collection('sessions')
        .doc('sess-open')
        .collection('checkins')
        .doc(playerId)
        .get();
      if (snap.data()?.roundsPlayed === 1) {
        checkinData = snap.data();
        break;
      }
      await new Promise((r) => setTimeout(r, 200));
    }

    expect(checkinData?.roundsPlayed).toBe(1);
    expect(checkinData?.roundsRemaining).toBe(1);
    expect(checkinData?.status).toBe('shooting');
  });
});
