import {
  collection,
  collectionGroup,
  doc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import {
  AttemptResult,
  CreateTournamentInput,
  CreateTournamentInputSchema,
  SportId,
  sportScopedPath,
  TournamentEntryRecord,
  TournamentEntryStatus,
  TournamentRecord,
  TournamentStatus,
  TournamentTier,
} from '@archers-legion/shared';
import { db, functions } from '../lib/firebase';

export function subscribeTournaments(
  sportId: SportId,
  onData: (items: TournamentRecord[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, sportScopedPath(sportId, 'tournaments')),
    orderBy('startDate', 'desc')
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(
        snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            name: String(data.name ?? ''),
            startDate: String(data.startDate ?? ''),
            endDate: String(data.endDate ?? ''),
            totalRoundsPerDay: Number(data.totalRoundsPerDay ?? 1),
            status: (data.status as TournamentStatus) ?? 'scheduled',
          };
        })
      );
    },
    onError
  );
}

export async function createTournament(
  sportId: SportId,
  input: CreateTournamentInput
): Promise<string> {
  const parsed = CreateTournamentInputSchema.parse(input);
  const tRef = doc(collection(db, sportScopedPath(sportId, 'tournaments')));
  const batch = writeBatch(db);

  batch.set(tRef, {
    name: parsed.name,
    startDate: parsed.startDate,
    endDate: parsed.endDate,
    totalRoundsPerDay: parsed.totalRoundsPerDay,
    status: 'scheduled',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  parsed.tiers.forEach((tier, idx) => {
    const tierRef = doc(
      collection(db, sportScopedPath(sportId, 'tournaments', tRef.id, 'tiers'))
    );
    batch.set(tierRef, {
      orderIndex: idx,
      name: tier.name,
      ruleText: tier.ruleText,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });

  await batch.commit();
  return tRef.id;
}

export async function updateTournament(
  sportId: SportId,
  tournamentId: string,
  updates: {
    name: string;
    startDate: string;
    endDate: string;
    totalRoundsPerDay: number;
    tiers?: Array<{ id?: string; name: string; ruleText: string }>;
  }
): Promise<void> {
  const { tiers, ...fields } = updates;
  await updateDoc(
    doc(db, sportScopedPath(sportId, 'tournaments', tournamentId)),
    { ...fields, updatedAt: serverTimestamp() }
  );
  if (tiers && tiers.length > 0) {
    const batch = writeBatch(db);
    tiers.forEach((tier, idx) => {
      const tierRef = tier.id
        ? doc(db, sportScopedPath(sportId, 'tournaments', tournamentId, 'tiers', tier.id))
        : doc(collection(db, sportScopedPath(sportId, 'tournaments', tournamentId, 'tiers')));
      batch.set(
        tierRef,
        {
          orderIndex: idx,
          name: tier.name,
          ruleText: tier.ruleText,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    });
    await batch.commit();
  }
}

export async function setTournamentStatus(
  sportId: SportId,
  tournamentId: string,
  status: TournamentStatus
): Promise<void> {
  await updateDoc(
    doc(db, sportScopedPath(sportId, 'tournaments', tournamentId)),
    { status, updatedAt: serverTimestamp() }
  );
}

export function subscribeTournamentTiers(
  sportId: SportId,
  tournamentId: string,
  onData: (tiers: TournamentTier[]) => void
): Unsubscribe {
  const q = query(
    collection(db, sportScopedPath(sportId, 'tournaments', tournamentId, 'tiers')),
    orderBy('orderIndex', 'asc')
  );
  return onSnapshot(q, (snap) => {
    onData(
      snap.docs.map((d) => ({
        id: d.id,
        orderIndex: Number(d.data().orderIndex ?? 0),
        name: String(d.data().name ?? ''),
        ruleText: String(d.data().ruleText ?? ''),
      }))
    );
  });
}

export function subscribeTournamentEntries(
  sportId: SportId,
  tournamentId: string,
  onData: (entries: TournamentEntryRecord[]) => void
): Unsubscribe {
  return onSnapshot(
    collection(db, sportScopedPath(sportId, 'tournaments', tournamentId, 'entries')),
    (snap) => {
      onData(
        snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            sportId,
            tournamentId,
            playerUid: (data.playerUid as string | null) ?? null,
            currentTierId: String(data.currentTierId ?? ''),
            status: (data.status as TournamentEntryStatus) ?? 'active',
            staged: Boolean(data.staged ?? false),
            roundsUsedToday: Number(data.roundsUsedToday ?? 0),
            passedCount: Number(data.passedCount ?? 0),
            failedCount: Number(data.failedCount ?? 0),
            updatedAtMs:
              typeof data.updatedAt?.toMillis === 'function'
                ? data.updatedAt.toMillis()
                : 0,
          };
        })
      );
    }
  );
}

export async function enrollPlayerInTournament(
  sportId: SportId,
  tournamentId: string,
  playerId: string
): Promise<void> {
  const fn = httpsCallable(functions, 'enrollTournamentPlayer');
  await fn({ sportId, tournamentId, playerId });
}

export async function recordTournamentAttempt(
  sportId: SportId,
  tournamentId: string,
  playerId: string,
  tierId: string,
  result: AttemptResult,
  actorUid: string
): Promise<string> {
  const attemptId = crypto.randomUUID();
  const date = new Date().toISOString().slice(0, 10);
  await setDoc(
    doc(
      db,
      sportScopedPath(
        sportId,
        'tournaments',
        tournamentId,
        'entries',
        playerId,
        'attempts',
        attemptId
      )
    ),
    {
      tierId,
      date,
      result,
      by: actorUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }
  );
  return attemptId;
}

export function subscribeMyTournamentEntries(
  sportId: SportId,
  playerUid: string,
  onData: (entries: TournamentEntryRecord[]) => void
): Unsubscribe {
  const q = query(
    collectionGroup(db, 'entries'),
    where('sportId', '==', sportId),
    where('playerUid', '==', playerUid),
    orderBy('createdAt', 'desc')
  );
  return onSnapshot(q, (snap) => {
    onData(
      snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          sportId: String(data.sportId ?? sportId),
          tournamentId: String(data.tournamentId ?? ''),
          playerUid: (data.playerUid as string | null) ?? null,
          currentTierId: String(data.currentTierId ?? ''),
          status: (data.status as TournamentEntryStatus) ?? 'active',
          staged: Boolean(data.staged ?? false),
        };
      })
    );
  });
}
