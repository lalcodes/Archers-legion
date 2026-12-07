import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  RoundEventInputSchema,
  RoundEventType,
  SportId,
  sportScopedPath,
} from '@archers-legion/shared';
import { db } from '../lib/firebase';

async function writeRoundEvent(
  sportId: SportId,
  sessionId: string,
  playerId: string,
  payload: {
    type: RoundEventType;
    delta: number | null;
    reason: string | null;
    by: string;
  }
): Promise<string> {
  const eventId = crypto.randomUUID();
  const validated = RoundEventInputSchema.parse({
    eventId,
    ...payload,
    clientTs: Date.now(),
  });

  const eventRef = doc(
    db,
    sportScopedPath(
      sportId,
      'sessions',
      sessionId,
      'checkins',
      playerId,
      'events',
      validated.eventId
    )
  );

  await setDoc(eventRef, {
    type: validated.type,
    delta: validated.delta,
    reason: validated.reason,
    by: validated.by,
    clientTs: validated.clientTs,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  return validated.eventId;
}

export function markRoundPlayed(
  sportId: SportId,
  sessionId: string,
  playerId: string,
  actorUid: string
): Promise<string> {
  return writeRoundEvent(sportId, sessionId, playerId, {
    type: 'round_played',
    delta: null,
    reason: null,
    by: actorUid,
  });
}

export function undoLastRound(
  sportId: SportId,
  sessionId: string,
  playerId: string,
  actorUid: string
): Promise<string> {
  return writeRoundEvent(sportId, sessionId, playerId, {
    type: 'round_undone',
    delta: null,
    reason: 'Admin undo',
    by: actorUid,
  });
}

export function adjustRounds(
  sportId: SportId,
  sessionId: string,
  playerId: string,
  actorUid: string,
  delta: number,
  reason: string
): Promise<string> {
  return writeRoundEvent(sportId, sessionId, playerId, {
    type: 'adjustment',
    delta,
    reason,
    by: actorUid,
  });
}

export function setPlayerStaged(
  sportId: SportId,
  sessionId: string,
  playerId: string,
  actorUid: string,
  staged: boolean
): Promise<string> {
  return writeRoundEvent(sportId, sessionId, playerId, {
    type: staged ? 'stage' : 'unstage',
    delta: null,
    reason: null,
    by: actorUid,
  });
}
