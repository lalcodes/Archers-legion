import {
  collection,
  collectionGroup,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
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
  TournamentAttemptRecord,
  TournamentRecord,
  TournamentStatus,
  TournamentTier,
  TitleCaseNameSchema,
  TournamentTierInputSchema,
  getTournamentDateKey,
} from '@archers-legion/shared';
import { db, functions } from '../lib/firebase';

let lastCreationMillis = 0;
let sameMillisSequence = 0;

function orderedId(): string {
  const millis = Date.now();
  sameMillisSequence = millis === lastCreationMillis ? sameMillisSequence + 1 : 0;
  lastCreationMillis = millis;
  return `tournament_${String(millis).padStart(13, '0')}_${String(sameMillisSequence).padStart(5, '0')}_${crypto.randomUUID()}`;
}

export function subscribeTournaments(
  sportId: SportId,
  onData: (items: TournamentRecord[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, sportScopedPath(sportId, 'tournaments')),
    orderBy('createdAt', 'desc')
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
            date: String(data.date ?? ''),
            totalRoundsPerDay: Number(data.totalRoundsPerDay ?? 1),
            status: (data.status as TournamentStatus) ?? 'scheduled',
            createdAt: data.createdAt,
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
  const tRef = doc(collection(db, sportScopedPath(sportId, 'tournaments')), orderedId());
  const batch = writeBatch(db);

  batch.set(tRef, {
    name: parsed.name,
    date: parsed.date,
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
      points: tier.points ?? 0,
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
    date: string;
    totalRoundsPerDay: number;
    tiers?: Array<{ id?: string; name: string; ruleText: string; points: number }>;
  }
): Promise<void> {
  const { tiers, name, ...fields } = updates;
  const normalizedName = TitleCaseNameSchema.parse(name);
  const tournamentRef = doc(db, sportScopedPath(sportId, 'tournaments', tournamentId));
  const tiersCollection = collection(db, sportScopedPath(sportId, 'tournaments', tournamentId, 'tiers'));
  const tierRefs = (tiers ?? []).map((tier) => ({
    id: tier.id,
    tier: TournamentTierInputSchema.parse(tier),
    ref: tier.id
      ? doc(db, sportScopedPath(sportId, 'tournaments', tournamentId, 'tiers', tier.id))
      : doc(tiersCollection),
  }));
  const [initialTournament, existingTiers] = await Promise.all([
    getDoc(tournamentRef),
    tiers ? getDocs(query(tiersCollection)) : Promise.resolve(null),
  ]);
  if (!initialTournament.exists()) throw new Error('Tournament not found.');
  const expectedUpdatedAt = initialTournament.data().updatedAt;

  await runTransaction(db, async (transaction) => {
    const currentTournament = await transaction.get(tournamentRef);
    if (!currentTournament.exists()) throw new Error('Tournament not found.');
    const currentUpdatedAt = currentTournament.data().updatedAt;
    const unchanged = typeof expectedUpdatedAt?.isEqual === 'function'
      ? expectedUpdatedAt.isEqual(currentUpdatedAt)
      : expectedUpdatedAt === currentUpdatedAt;
    if (!unchanged) throw new Error('Tournament changed while you were editing. Reload and try again.');

    transaction.update(tournamentRef, { ...fields, name: normalizedName, updatedAt: serverTimestamp() });

    if (!existingTiers) return;

    const retainedTierIds = new Set(tierRefs.map(({ ref }) => ref.id));
    existingTiers.docs.forEach((existingTier) => {
      if (!retainedTierIds.has(existingTier.id)) transaction.delete(existingTier.ref);
    });

    tierRefs.forEach(({ id, tier, ref }, orderIndex) => {
      transaction.set(
        ref,
        {
          orderIndex,
          name: tier.name,
          ruleText: tier.ruleText,
          points: tier.points,
          ...(id ? {} : { createdAt: serverTimestamp() }),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    });
  });
}

export async function setTournamentStatus(
  sportId: SportId,
  tournamentId: string,
  status: TournamentStatus
): Promise<void> {
  const tournamentRef = doc(db, sportScopedPath(sportId, 'tournaments', tournamentId));
  const snap = await getDoc(tournamentRef);
  const data = snap.data();
  await updateDoc(tournamentRef, {
    date: String(data?.date ?? ''),
    status,
    updatedAt: serverTimestamp(),
  });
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
        points: Math.max(0, Number(d.data().points ?? 0)),
      }))
    );
  });
}

export async function getTournamentTiers(
  sportId: SportId,
  tournamentId: string
): Promise<TournamentTier[]> {
  const tiersRef = collection(db, sportScopedPath(sportId, 'tournaments', tournamentId, 'tiers'));
  const snap = await getDocs(query(tiersRef, orderBy('orderIndex', 'asc')));
  return snap.docs.map((tierDoc) => ({
    id: tierDoc.id,
    orderIndex: Number(tierDoc.data().orderIndex ?? 0),
    name: String(tierDoc.data().name ?? ''),
    ruleText: String(tierDoc.data().ruleText ?? ''),
    points: Math.max(0, Number(tierDoc.data().points ?? 0)),
  }));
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

export function subscribeTournamentAttempts(
  sportId: SportId,
  tournamentId: string,
  playerId: string,
  onData: (attempts: TournamentAttemptRecord[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, sportScopedPath(sportId, 'tournaments', tournamentId, 'entries', playerId, 'attempts')),
    orderBy('createdAt', 'asc')
  );
  return onSnapshot(q, (snap) => {
    onData(snap.docs.map((attemptDoc) => {
      const data = attemptDoc.data();
      const createdAtDate = (data.createdAt as { toDate?: () => Date } | undefined)?.toDate?.();
      return {
        id: attemptDoc.id,
        tierId: String(data.tierId ?? ''),
        date: createdAtDate ? getTournamentDateKey(createdAtDate) : String(data.date ?? ''),
        result: data.result as AttemptResult,
        rejected: typeof data.rejected === 'boolean' ? data.rejected : undefined,
        rejectReason: typeof data.rejectReason === 'string' ? data.rejectReason : null,
        createdAt: data.createdAt,
      };
    }));
  }, onError);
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
  actorUid: string,
  attemptId = crypto.randomUUID()
): Promise<string> {
  const date = getTournamentDateKey();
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
