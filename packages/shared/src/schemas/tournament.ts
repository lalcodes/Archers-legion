import { z } from 'zod';
import { SportIdSchema } from './auth';
import { DateStringSchema } from './session';

export const TournamentStatusSchema = z.enum([
  'scheduled',
  'live',
  'closed',
  'cancelled',
]);
export type TournamentStatus = z.infer<typeof TournamentStatusSchema>;

export const TournamentEntryStatusSchema = z.enum([
  'active',
  'completed',
  'out_of_rounds_today',
  'withdrawn',
]);
export type TournamentEntryStatus = z.infer<typeof TournamentEntryStatusSchema>;

export const AttemptResultSchema = z.enum([
  'pass',
  'fail',
  'attempt_undo',
  'stage',
  'unstage',
]);
export type AttemptResult = z.infer<typeof AttemptResultSchema>;

export const CreateTournamentInputSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    startDate: DateStringSchema,
    endDate: DateStringSchema,
    totalRoundsPerDay: z.number().int().min(1).max(100),
    tiers: z
      .array(
        z.object({
          name: z.string().trim().min(1).max(60),
          ruleText: z.string().trim().min(1).max(240),
        })
      )
      .min(1)
      .max(20),
  })
  .refine((v) => v.endDate >= v.startDate, {
    message: 'End date must be on or after start date',
    path: ['endDate'],
  })
  .refine((v) => v.tiers.length <= v.totalRoundsPerDay, {
    message: 'Number of challenges cannot exceed rounds per player.',
    path: ['tiers'],
  });
export type CreateTournamentInput = z.infer<typeof CreateTournamentInputSchema>;

export interface TournamentTier {
  id: string;
  orderIndex: number;
  name: string;
  ruleText: string;
}

export interface TournamentRecord {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  totalRoundsPerDay: number;
  status: TournamentStatus;
}

export interface TournamentEntryRecord {
  id: string; // playerId
  sportId: string;
  tournamentId: string;
  playerUid: string | null;
  currentTierId: string;
  status: TournamentEntryStatus;
  staged?: boolean;
  roundsUsedToday?: number;
  passedCount?: number;
  failedCount?: number;
  updatedAtMs?: number;
}

export interface TournamentAttemptInput {
  tierId: string;
  date: string;
  result: AttemptResult;
}

export interface TournamentState {
  currentTierIndex: number;
  currentTierId: string;
  roundsUsedToday: number;
  roundsLeftToday: number;
  status: TournamentEntryStatus;
  staged: boolean;
}

/**
 * Pure Section 11 tournament state machine:
 * - Pass -> next tier; last-tier pass -> `completed`
 * - Fail -> same tier
 * - Consumes 1 daily round per pass/fail; `roundsLeftToday == 0` -> `out_of_rounds_today`
 * - `attempt_undo` reverses the most recent non-undone pass/fail attempt
 * - Multi-day carry-over: `roundsUsedToday` is scoped to `targetDate`, while tier progress carries over
 */
export function evaluateTournamentAttempts(
  tiers: Array<{ id: string; orderIndex: number }>,
  totalRoundsPerDay: number,
  targetDate: string,
  acceptedAttempts: TournamentAttemptInput[],
  candidate?: TournamentAttemptInput
):
  | { valid: true; state: TournamentState }
  | { valid: false; reason: string; state: TournamentState } {
  if (tiers.length === 0) {
    throw new Error('Tournament must have at least one tier.');
  }
  const sortedTiers = [...tiers].sort((a, b) => a.orderIndex - b.orderIndex);

  let tierIdx = 0;
  let completed = false;
  let staged = false;
  const roundsByDate = new Map<string, number>();
  const stack: Array<{ prevTierIdx: number; prevCompleted: boolean; date: string }> = [];

  const getUsed = (d: string) => roundsByDate.get(d) ?? 0;

  const computeState = (): TournamentState => {
    const used = getUsed(targetDate);
    const left = Math.max(0, totalRoundsPerDay - used);
    const status: TournamentEntryStatus = completed
      ? 'completed'
      : left === 0
        ? 'out_of_rounds_today'
        : 'active';
    return {
      currentTierIndex: tierIdx,
      currentTierId: sortedTiers[tierIdx].id,
      roundsUsedToday: used,
      roundsLeftToday: left,
      status,
      staged: completed || left === 0 ? false : staged,
    };
  };

  const applyOne = (att: TournamentAttemptInput): string | null => {
    if (att.result === 'stage') {
      staged = true;
      return null;
    }

    if (att.result === 'unstage') {
      staged = false;
      return null;
    }

    if (att.result === 'attempt_undo') {
      const last = stack.pop();
      if (!last) {
        return 'Nothing to undo.';
      }
      tierIdx = last.prevTierIdx;
      completed = last.prevCompleted;
      staged = false;
      roundsByDate.set(last.date, Math.max(0, getUsed(last.date) - 1));
      return null;
    }

    if (completed) {
      return 'Player has already completed the tournament.';
    }

    const used = getUsed(att.date);
    if (used >= totalRoundsPerDay) {
      return 'No rounds left today.';
    }

    if (att.tierId !== sortedTiers[tierIdx].id) {
      return 'Attempt tier does not match player current tier.';
    }

    stack.push({ prevTierIdx: tierIdx, prevCompleted: completed, date: att.date });
    roundsByDate.set(att.date, used + 1);
    staged = false;

    if (att.result === 'pass') {
      if (tierIdx < sortedTiers.length - 1) {
        tierIdx += 1;
      }
      // If on the last challenge and rounds remain, player continues on the last challenge
      // until all daily rounds are exhausted.
      if (used + 1 >= totalRoundsPerDay && tierIdx === sortedTiers.length - 1) {
        completed = true;
      }
    } else if (att.result === 'fail') {
      if (used + 1 >= totalRoundsPerDay) {
        // Daily rounds exhausted
      }
    }
    return null;
  };

  for (const att of acceptedAttempts) {
    applyOne(att);
  }

  if (candidate) {
    const err = applyOne(candidate);
    if (err) {
      return { valid: false, reason: err, state: computeState() };
    }
  }

  return { valid: true, state: computeState() };
}

export const EnrollTournamentPlayerSchema = z.object({
  sportId: SportIdSchema,
  tournamentId: z.string().min(1).max(128),
  playerId: z.string().regex(/^[1-9]\d{7,14}$/),
});
