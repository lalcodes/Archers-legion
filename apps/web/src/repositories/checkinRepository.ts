import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  CheckinCreateInput,
  CheckinCreateInputSchema,
  CheckinRecord,
  normalizePhone,
  parseTicketCsv,
  parseUntrustedQrPayload,
  PlayerRecord,
  SportId,
  sportScopedPath,
  WalkInPlayerInput,
  WalkInPlayerInputSchema,
} from '@archers-legion/shared';
import { db } from '../lib/firebase';

export type TicketResolution =
  | {
      ok: true;
      playerId: string;
      name: string;
      phone: string;
      uid: string | null;
      ticketRef: string | null;
    }
  | { ok: false; reason: string };

export interface TicketResolver {
  resolve(
    rawPayload: string,
    context: { sportId: SportId; sessionId: string }
  ): Promise<TicketResolution>;
}

export const defaultTicketResolver: TicketResolver = {
  async resolve(rawPayload, { sportId, sessionId }) {
    const parsed = parseUntrustedQrPayload(rawPayload);
    if (parsed.kind === 'invalid') {
      return { ok: false, reason: parsed.reason };
    }

    if (parsed.kind === 'ticket') {
      if (parsed.sessionId && parsed.sessionId !== sessionId) {
        return { ok: false, reason: 'This ticket is for a different session.' };
      }

      const ticketRef = doc(db, sportScopedPath(sportId, 'tickets', parsed.ticketRef));
      const ticketSnap = await getDoc(ticketRef);
      if (!ticketSnap.exists()) {
        return { ok: false, reason: 'Ticket not found or not imported for this event.' };
      }
      const ticketData = ticketSnap.data();
      if (ticketData.sessionId !== sessionId) {
        return { ok: false, reason: 'This ticket is for a different session.' };
      }

      const playerId = String(ticketData.playerId);
      const playerSnap = await getDoc(
        doc(db, sportScopedPath(sportId, 'players', playerId))
      );

      return {
        ok: true,
        playerId,
        name: String(ticketData.name ?? playerSnap.data()?.name ?? 'Player'),
        phone: String(ticketData.phone ?? playerSnap.data()?.phone ?? ''),
        uid: (playerSnap.data()?.uid as string | null) ?? null,
        ticketRef: parsed.ticketRef,
      };
    }

    // Phone QR payload
    const playerSnap = await getDoc(
      doc(db, sportScopedPath(sportId, 'players', parsed.playerId))
    );
    if (!playerSnap.exists()) {
      return {
        ok: false,
        reason: 'Player not found. Use Walk-in Quick Add to register and check in.',
      };
    }
    const pData = playerSnap.data();
    return {
      ok: true,
      playerId: parsed.playerId,
      name: String(pData.name ?? 'Player'),
      phone: String(pData.phone ?? parsed.e164),
      uid: (pData.uid as string | null) ?? null,
      ticketRef: null,
    };
  },
};

export function subscribeSessionCheckins(
  sportId: SportId,
  sessionId: string,
  onData: (checkins: CheckinRecord[], meta?: { hasPendingWrites: boolean }) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, sportScopedPath(sportId, 'sessions', sessionId, 'checkins')),
    orderBy('createdAt', 'asc')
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
          sessionId,
          playerUid: (data.playerUid as string | null) ?? null,
          method: (data.method as CheckinRecord['method']) ?? 'manual',
          ticketRef: (data.ticketRef as string | null) ?? null,
          status: (data.status as CheckinRecord['status']) ?? 'waiting',
          roundsAllotted,
          roundsPlayed,
          roundsRemaining,
          updatedAtMs:
            typeof data.updatedAt?.toMillis === 'function'
              ? data.updatedAt.toMillis()
              : 0,
        };
      });
      onData(items, { hasPendingWrites: snap.metadata.hasPendingWrites });
    },
    (err) => onError(err)
  );
}

export async function listPlayers(sportId: SportId): Promise<PlayerRecord[]> {
  const snap = await getDocs(
    query(collection(db, sportScopedPath(sportId, 'players')), orderBy('createdAt', 'asc'))
  );
  return snap.docs.map((d) => {
    const data = d.data();
    return {
      id: d.id,
      name: String(data.name ?? ''),
      phone: String(data.phone ?? ''),
      uid: (data.uid as string | null) ?? null,
      source: (data.source as PlayerRecord['source']) ?? 'walk-in',
    };
  });
}

export async function createOrGetWalkInPlayer(
  sportId: SportId,
  input: WalkInPlayerInput
): Promise<{ player: PlayerRecord; created: boolean }> {
  const validated = WalkInPlayerInputSchema.parse(input);
  const { playerId, e164 } = normalizePhone(validated.phone);
  const playerRef = doc(db, sportScopedPath(sportId, 'players', playerId));

  let created = false;
  const player = await runTransaction(db, async (tx) => {
    const snap = await tx.get(playerRef);
    if (snap.exists()) {
      const data = snap.data();
      return {
        id: snap.id,
        name: String(data.name ?? validated.name),
        phone: String(data.phone ?? e164),
        uid: (data.uid as string | null) ?? null,
        source: (data.source as PlayerRecord['source']) ?? 'walk-in',
      };
    }

    tx.set(playerRef, {
      name: validated.name,
      phone: e164,
      uid: null,
      source: 'walk-in',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    created = true;
    return {
      id: playerId,
      name: validated.name,
      phone: e164,
      uid: null,
      source: 'walk-in' as const,
    };
  });

  return { player, created };
}

export async function checkInPlayer(
  sportId: SportId,
  input: CheckinCreateInput
): Promise<{ status: 'checked_in' | 'already_checked_in'; playerId: string }> {
  const validated = CheckinCreateInputSchema.parse(input);
  const checkinRef = doc(
    db,
    sportScopedPath(sportId, 'sessions', validated.sessionId, 'checkins', validated.playerId)
  );

  return runTransaction(db, async (tx) => {
    const existing = await tx.get(checkinRef);
    if (existing.exists()) {
      return { status: 'already_checked_in' as const, playerId: validated.playerId };
    }

    tx.set(checkinRef, {
      sportId,
      sessionId: validated.sessionId,
      playerUid: validated.playerUid,
      method: validated.method,
      ticketRef: validated.ticketRef,
      status: 'waiting',
      roundsAllotted: validated.roundsAllotted,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    return { status: 'checked_in' as const, playerId: validated.playerId };
  });
}

export async function importTicketsCsv(
  sportId: SportId,
  sessionId: string,
  csvText: string
): Promise<{ imported: number; errors: string[] }> {
  const { rows, errors } = parseTicketCsv(csvText);
  if (rows.length === 0) {
    return { imported: 0, errors };
  }

  const batch = writeBatch(db);
  for (const row of rows) {
    const ticketRef = doc(db, sportScopedPath(sportId, 'tickets', row.ticketRef));
    batch.set(ticketRef, {
      sessionId,
      playerId: row.playerId,
      name: row.name,
      phone: row.phone,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const playerRef = doc(db, sportScopedPath(sportId, 'players', row.playerId));
    const existingPlayer = await getDoc(playerRef);
    if (!existingPlayer.exists()) {
      batch.set(playerRef, {
        name: row.name,
        phone: row.phone,
        uid: null,
        source: 'ticket',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  }
  await batch.commit();
  return { imported: rows.length, errors };
}
