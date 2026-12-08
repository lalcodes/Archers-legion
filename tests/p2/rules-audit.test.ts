import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  initializeTestEnvironment,
  RulesTestEnvironment,
  assertFails,
  assertSucceeds,
} from '@firebase/rules-unit-testing';
import {
  collection,
  collectionGroup,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  writeBatch,
  updateDoc,
  deleteDoc,
  where,
} from 'firebase/firestore';
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';

const PROJECT_ID = 'archers-legion-dev';

let testEnv: RulesTestEnvironment;

describe('P2: Firestore Security Rules Audit (Sessions, Players, Sport Isolation)', () => {
  const archeryAdminUid = 'archery-admin-1';
  const playerAUid = 'player-a-uid';
  const playerBUid = 'player-b-uid';
  const playerAId = '919876543210';
  const playerBId = '919876543211';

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
  });

  afterAll(async () => {
    await testEnv.cleanup();
  });

  beforeEach(async () => {
    await testEnv.clearFirestore();
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      // Sports
      await setDoc(doc(db, 'sports', 'archery'), { name: 'Archery', active: true });
      await setDoc(doc(db, 'sports', 'other_sport'), { name: 'Other Sport', active: true });

      // Memberships
      await setDoc(doc(db, 'sports', 'archery', 'members', archeryAdminUid), {
        role: 'admin',
        status: 'active',
      });
      await setDoc(doc(db, 'sports', 'archery', 'members', playerAUid), {
        role: 'player',
        status: 'active',
      });
      await setDoc(doc(db, 'sports', 'archery', 'members', playerBUid), {
        role: 'player',
        status: 'active',
      });

      // Players
      await setDoc(doc(db, 'sports', 'archery', 'players', playerAId), {
        name: 'Player A',
        phone: '+919876543210',
        uid: playerAUid,
        source: 'self',
      });
      await setDoc(doc(db, 'sports', 'archery', 'players', playerBId), {
        name: 'Player B',
        phone: '+919876543211',
        uid: playerBUid,
        source: 'self',
      });

      // Sessions (open & closed in archery, open in other_sport)
      await setDoc(doc(db, 'sports', 'archery', 'sessions', 'sess-open'), {
        date: '2026-12-07',
        startTime: '07:00',
        endTime: '09:00',
        roundsPerPlayer: 6,
        notes: 'Morning',
        status: 'open',
      });
      await setDoc(doc(db, 'sports', 'archery', 'sessions', 'sess-closed'), {
        date: '2026-12-06',
        startTime: '07:00',
        endTime: '09:00',
        roundsPerPlayer: 6,
        notes: 'Yesterday',
        status: 'closed',
      });
      await setDoc(doc(db, 'sports', 'other_sport', 'sessions', 'other-sess'), {
        date: '2026-12-07',
        startTime: '10:00',
        endTime: '12:00',
        roundsPerPlayer: 3,
        notes: 'Other',
        status: 'open',
      });

      // Check-ins
      await setDoc(
        doc(db, 'sports', 'archery', 'sessions', 'sess-open', 'checkins', playerAId),
        {
          sportId: 'archery',
          sessionId: 'sess-open',
          playerUid: playerAUid,
          method: 'manual',
          ticketRef: null,
          status: 'waiting',
          roundsAllotted: 6,
          roundsPlayed: 1,
          roundsRemaining: 5,
        }
      );
      await setDoc(
        doc(db, 'sports', 'archery', 'sessions', 'sess-open', 'checkins', playerBId),
        {
          sportId: 'archery',
          sessionId: 'sess-open',
          playerUid: playerBUid,
          method: 'qr',
          ticketRef: 'T-123',
          status: 'shooting',
          roundsAllotted: 6,
          roundsPlayed: 2,
          roundsRemaining: 4,
        }
      );
      await setDoc(
        doc(db, 'sports', 'other_sport', 'sessions', 'other-sess', 'checkins', playerAId),
        {
          sportId: 'other_sport',
          sessionId: 'other-sess',
          playerUid: playerAUid,
          method: 'manual',
          ticketRef: null,
          status: 'waiting',
          roundsAllotted: 3,
          roundsPlayed: 0,
          roundsRemaining: 3,
        }
      );

      // Tournament & entries
      await setDoc(doc(db, 'sports', 'archery', 'tournaments', 't1'), {
        name: 'Winter Cup',
        date: '2026-12-07',
        totalRoundsPerDay: 5,
        status: 'live',
      });
      await setDoc(doc(db, 'sports', 'archery', 'tournaments', 't2'), {
        name: 'Spring Cup',
        date: '2026-12-08',
        totalRoundsPerDay: 3,
        status: 'scheduled',
      });
      for (const tournamentId of ['t1', 't2']) {
        await setDoc(
          doc(db, 'sports', 'archery', 'tournaments', tournamentId, 'tiers', 'tier-1'),
          {
            orderIndex: 0,
            name: 'First challenge',
            ruleText: 'Complete the first challenge.',
            points: 2,
            createdAt: new Date(),
            updatedAt: new Date(),
          }
        );
      }
      await setDoc(
        doc(db, 'sports', 'archery', 'tournaments', 't1', 'entries', playerBId),
        {
          sportId: 'archery',
          playerUid: playerBUid,
          currentTierId: 'tier-1',
          status: 'active',
        }
      );
    });
  });

  it('locks tournament details and tiers after going live while allowing valid status transitions', async () => {
    const adminDb = testEnv.authenticatedContext(archeryAdminUid).firestore();
    const liveTournament = doc(adminDb, 'sports', 'archery', 'tournaments', 't1');
    const scheduledTournament = doc(adminDb, 'sports', 'archery', 'tournaments', 't2');
    const liveTier = doc(adminDb, 'sports', 'archery', 'tournaments', 't1', 'tiers', 'tier-1');
    const scheduledTier = doc(adminDb, 'sports', 'archery', 'tournaments', 't2', 'tiers', 'tier-1');

    const editBatch = writeBatch(adminDb);
    editBatch.update(scheduledTournament, {
      name: 'Updated Spring Cup',
      updatedAt: serverTimestamp(),
    });
    editBatch.update(scheduledTier, {
      points: 3,
      updatedAt: serverTimestamp(),
    });
    await assertSucceeds(editBatch.commit());
    await assertFails(updateDoc(scheduledTier, {
      points: 4,
      updatedAt: serverTimestamp(),
    }));
    await assertFails(deleteDoc(scheduledTier));

    await assertFails(updateDoc(liveTournament, {
      name: 'Renamed after going live',
      updatedAt: serverTimestamp(),
    }));
    await assertFails(updateDoc(liveTier, {
      points: 3,
      updatedAt: serverTimestamp(),
    }));
    await assertFails(deleteDoc(liveTier));
    await assertFails(updateDoc(liveTournament, {
      status: 'scheduled',
      updatedAt: serverTimestamp(),
    }));

    await assertSucceeds(updateDoc(scheduledTournament, {
      status: 'live',
      updatedAt: serverTimestamp(),
    }));
    await assertFails(updateDoc(scheduledTournament, {
      name: 'Changed after transition',
      updatedAt: serverTimestamp(),
    }));
    await assertSucceeds(updateDoc(scheduledTournament, {
      status: 'closed',
      updatedAt: serverTimestamp(),
    }));
  });

  it('allows creating a scheduled tournament and its tiers in one atomic batch', async () => {
    const adminDb = testEnv.authenticatedContext(archeryAdminUid).firestore();
    const tournamentRef = doc(adminDb, 'sports', 'archery', 'tournaments', 'new-tournament');
    const tierRef = doc(tournamentRef, 'tiers', 'tier-1');
    const createBatch = writeBatch(adminDb);
    createBatch.set(tournamentRef, {
      name: 'New Tournament',
      date: '2026-12-09',
      totalRoundsPerDay: 2,
      status: 'scheduled',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    createBatch.set(tierRef, {
      orderIndex: 0,
      name: 'First challenge',
      ruleText: 'Complete the first challenge.',
      points: 2,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await assertSucceeds(createBatch.commit());
  });

  it('prevents a player from reading another player’s profile, phone, check-ins, or entries', async () => {
    const dbA = testEnv.authenticatedContext(playerAUid).firestore();

    // Can read own player doc and own check-in
    await assertSucceeds(getDoc(doc(dbA, 'sports', 'archery', 'players', playerAId)));
    await assertSucceeds(
      getDoc(doc(dbA, 'sports', 'archery', 'sessions', 'sess-open', 'checkins', playerAId))
    );

    // Cannot read Player B's doc, phone, check-in, or tournament entry
    await assertFails(getDoc(doc(dbA, 'sports', 'archery', 'players', playerBId)));
    await assertFails(getDocs(collection(dbA, 'sports', 'archery', 'players')));
    await assertFails(
      getDoc(doc(dbA, 'sports', 'archery', 'sessions', 'sess-open', 'checkins', playerBId))
    );
    await assertFails(
      getDocs(collection(dbA, 'sports', 'archery', 'sessions', 'sess-open', 'checkins'))
    );
    await assertFails(
      getDoc(doc(dbA, 'sports', 'archery', 'tournaments', 't1', 'entries', playerBId))
    );
  });

  it('prevents players from writing any game or session data', async () => {
    const dbA = testEnv.authenticatedContext(playerAUid).firestore();

    await assertFails(
      setDoc(doc(dbA, 'sports', 'archery', 'sessions', 'rogue-sess'), {
        date: '2026-12-08',
        startTime: '08:00',
        endTime: '10:00',
        roundsPerPlayer: 6,
        notes: '',
        status: 'open',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(
      updateDoc(doc(dbA, 'sports', 'archery', 'sessions', 'sess-open'), {
        status: 'closed',
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(
      setDoc(doc(dbA, 'sports', 'archery', 'players', '919999999999'), {
        name: 'Fake',
        phone: '+919999999999',
        uid: playerAUid,
        source: 'self',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('rejects unknown fields, derived fields, closed-session check-ins, and forged actor fields', async () => {
    const adminDb = testEnv.authenticatedContext(archeryAdminUid).firestore();

    // Unknown field on session create
    await assertFails(
      setDoc(doc(adminDb, 'sports', 'archery', 'sessions', 's-bad-1'), {
        date: '2026-12-08',
        startTime: '08:00',
        endTime: '10:00',
        roundsPerPlayer: 6,
        notes: '',
        status: 'scheduled',
        unknownField: 'evil',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // Derived fields (roundsPlayed / roundsRemaining) cannot be written on checkin create
    await assertFails(
      setDoc(
        doc(adminDb, 'sports', 'archery', 'sessions', 'sess-open', 'checkins', '919800000001'),
        {
          sportId: 'archery',
          sessionId: 'sess-open',
          playerUid: null,
          method: 'manual',
          ticketRef: null,
          status: 'waiting',
          roundsAllotted: 6,
          roundsPlayed: 0,
          roundsRemaining: 6,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }
      )
    );

    // Check-in on closed session is rejected
    await assertFails(
      setDoc(
        doc(adminDb, 'sports', 'archery', 'sessions', 'sess-closed', 'checkins', '919800000001'),
        {
          sportId: 'archery',
          sessionId: 'sess-closed',
          playerUid: null,
          method: 'manual',
          ticketRef: null,
          status: 'waiting',
          roundsAllotted: 6,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }
      )
    );

    // Forged `by` on round event is rejected
    await assertFails(
      setDoc(
        doc(
          adminDb,
          'sports',
          'archery',
          'sessions',
          'sess-open',
          'checkins',
          playerAId,
          'events',
          'evt-12345678'
        ),
        {
          type: 'round_played',
          delta: null,
          reason: null,
          by: 'forged-actor-uid',
          clientTs: Date.now(),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }
      )
    );

    // Direct writes to tournament entries/days are forbidden
    await assertFails(
      setDoc(doc(adminDb, 'sports', 'archery', 'tournaments', 't1', 'entries', playerAId), {
        sportId: 'archery',
        playerUid: playerAUid,
        currentTierId: 'tier-1',
        status: 'active',
      })
    );
    await assertFails(
      deleteDoc(doc(adminDb, 'sports', 'archery', 'sessions', 'sess-open'))
    );
  });

  it('enforces strict sport isolation across direct queries, collection-group queries, and realtime listeners', async () => {
    const archeryAdminDb = testEnv.authenticatedContext(archeryAdminUid).firestore();
    const playerADb = testEnv.authenticatedContext(playerAUid).firestore();

    // Archery admin cannot read or write other_sport
    await assertFails(getDocs(collection(archeryAdminDb, 'sports', 'other_sport', 'sessions')));
    await assertFails(
      setDoc(doc(archeryAdminDb, 'sports', 'other_sport', 'sessions', 's-x'), {
        date: '2026-12-08',
        startTime: '08:00',
        endTime: '10:00',
        roundsPerPlayer: 6,
        notes: '',
        status: 'scheduled',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // Collection-group query scoped to archery + own uid succeeds
    await assertSucceeds(
      getDocs(
        query(
          collectionGroup(playerADb, 'checkins'),
          where('sportId', '==', 'archery'),
          where('playerUid', '==', playerAUid)
        )
      )
    );

    // Collection-group query targeting other_sport or omitting sportId fails closed
    await assertFails(
      getDocs(
        query(
          collectionGroup(playerADb, 'checkins'),
          where('sportId', '==', 'other_sport'),
          where('playerUid', '==', playerAUid)
        )
      )
    );
    await assertFails(
      getDocs(
        query(
          collectionGroup(playerADb, 'checkins'),
          where('playerUid', '==', playerAUid)
        )
      )
    );

    // Realtime listener: allowed on archery sessions, denied on Player B's check-in
    await new Promise<void>((resolveTest, rejectTest) => {
      const unsub = onSnapshot(
        collection(playerADb, 'sports', 'archery', 'sessions'),
        (snap) => {
          unsub();
          expect(snap.size).toBeGreaterThanOrEqual(1);
          resolveTest();
        },
        (err) => {
          unsub();
          rejectTest(err);
        }
      );
    });

    await new Promise<void>((resolveTest, rejectTest) => {
      const unsub = onSnapshot(
        doc(playerADb, 'sports', 'archery', 'sessions', 'sess-open', 'checkins', playerBId),
        () => {
          unsub();
          rejectTest(new Error('Should not receive another player checkin snapshot'));
        },
        (err) => {
          unsub();
          expect(err.code).toBe('permission-denied');
          resolveTest();
        }
      );
    });
  });
});
