import {
  collection,
  collectionGroup,
  doc,
  setDoc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  CheckinRecord,
  CreateSessionInput,
  CreateSessionInputSchema,
  SessionRecord,
  SessionStatus,
  SportId,
  sportScopedPath,
  UpdateSessionInput,
  UpdateSessionInputSchema,
} from '@archers-legion/shared';
import { db } from '../lib/firebase';

let lastCreationMillis = 0;
let sameMillisSequence = 0;

function orderedId(prefix: string): string {
  const millis = Date.now();
  sameMillisSequence = millis === lastCreationMillis ? sameMillisSequence + 1 : 0;
  lastCreationMillis = millis;
  return `${prefix}_${String(millis).padStart(13, '0')}_${String(sameMillisSequence).padStart(5, '0')}_${crypto.randomUUID()}`;
}

export function subscribeSessions(
  sportId: SportId,
  onData: (sessions: SessionRecord[], meta: { fromCache: boolean }) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const sessionsRef = collection(db, sportScopedPath(sportId, 'sessions'));
  const q = query(
    sessionsRef,
    orderBy('date', 'desc'),
    orderBy('startTime', 'asc')
  );

  return onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snap) => {
      const items: SessionRecord[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          name: String(data.name ?? ''),
          date: String(data.date ?? ''),
          startTime: String(data.startTime ?? ''),
          endTime: String(data.endTime ?? ''),
          roundsPerPlayer: Number(data.roundsPerPlayer ?? 0),
          notes: String(data.notes ?? ''),
          status: (data.status as SessionStatus) ?? 'scheduled',
          createdAt: data.createdAt,
          updatedAt: data.updatedAt,
        };
      });
      onData(items, { fromCache: snap.metadata.fromCache });
    },
    (err) => onError(err)
  );
}

export async function createSession(
  sportId: SportId,
  input: CreateSessionInput
): Promise<string> {
  const parsed = CreateSessionInputSchema.parse(input);
  const sessionsRef = collection(db, sportScopedPath(sportId, 'sessions'));
  const docRef = doc(sessionsRef, orderedId('session'));
  await setDoc(docRef, {
    ...parsed,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return docRef.id;
}

export async function updateSession(
  sportId: SportId,
  sessionId: string,
  input: UpdateSessionInput
): Promise<void> {
  const parsed = UpdateSessionInputSchema.parse(input);
  const sessionRef = doc(db, sportScopedPath(sportId, 'sessions', sessionId));
  await updateDoc(sessionRef, {
    ...parsed,
    updatedAt: serverTimestamp(),
  });
}

/**
 * Subscribes ONLY to the authenticated player's own check-ins for the active sport.
 */
export function subscribePlayerCheckins(
  sportId: SportId,
  playerUid: string,
  onData: (checkins: CheckinRecord[], meta: { fromCache: boolean }) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const q = query(
    collectionGroup(db, 'checkins'),
    where('sportId', '==', sportId),
    where('playerUid', '==', playerUid),
    orderBy('createdAt', 'desc')
  );

  return onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snap) => {
      const items: CheckinRecord[] = snap.docs.map((d) => {
        const data = d.data();
        const roundsAllotted = Number(data.roundsAllotted ?? 0);
        const roundsPlayed = Number(data.roundsPlayed ?? 0);
        const roundsRemaining =
          typeof data.roundsRemaining === 'number'
            ? data.roundsRemaining
            : Math.max(0, roundsAllotted - roundsPlayed);

        return {
          id: d.id,
          sessionId: String(data.sessionId ?? ''),
          playerUid: (data.playerUid as string | null) ?? null,
          method: (data.method as CheckinRecord['method']) ?? 'manual',
          ticketRef: (data.ticketRef as string | null) ?? null,
          status: (data.status as CheckinRecord['status']) ?? 'waiting',
          roundsAllotted,
          roundsPlayed,
          roundsRemaining,
        };
      });
      onData(items, { fromCache: snap.metadata.fromCache });
    },
    (err) => onError(err)
  );
}
