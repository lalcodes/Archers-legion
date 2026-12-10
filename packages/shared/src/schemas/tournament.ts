import { z } from 'zod';
import { SportIdSchema, TitleCaseNameSchema } from './auth';
import { DateStringSchema } from './session';
import { toTitleCase } from '../text';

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

export const TournamentPointsSchema = z
  .number()
  .finite()
  .nonnegative('Challenge points cannot be negative.')
  .refine((value) => Number(value.toFixed(2)) === value, 'Points must have at most two decimal places.');

export const TournamentTierInputSchema = z.object({
  name: z.string().transform(toTitleCase).pipe(z.string().min(1).max(60)),
  ruleText: z.string().transform(toTitleCase).pipe(z.string().min(1).max(240)),
  points: TournamentPointsSchema.default(0),
});

export const CreateTournamentInputSchema = z
  .object({
    name: TitleCaseNameSchema,
    date: DateStringSchema,
    totalRoundsPerDay: z.number().int().min(1).max(100),
    tiers: z
      .array(TournamentTierInputSchema)
      .min(1)
      .max(20),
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
  points: number;
}

export interface TournamentAttemptRecord {
  id: string;
  tierId: string;
  date: string;
  result: AttemptResult;
  rejected?: boolean;
  rejectReason?: string | null;
  createdAt?: unknown;
}

export function calculateTournamentAttemptCounts(
  attempts: ReadonlyArray<Pick<TournamentAttemptInput, 'result'> & { rejected?: boolean }>
): { passedCount: number; failedCount: number } {
  const effectiveAttempts: Array<'pass' | 'fail'> = [];
  for (const attempt of attempts) {
    if (attempt.rejected === true) continue;
    if (attempt.result === 'pass' || attempt.result === 'fail') {
      effectiveAttempts.push(attempt.result);
    } else if (attempt.result === 'attempt_undo') {
      effectiveAttempts.pop();
    }
  }
  return {
    passedCount: effectiveAttempts.filter((result) => result === 'pass').length,
    failedCount: effectiveAttempts.filter((result) => result === 'fail').length,
  };
}

export function calculateTournamentPassedChallengeCount(
  attempts: ReadonlyArray<Pick<TournamentAttemptRecord, 'tierId' | 'result' | 'rejected'>>
): number {
  const effectiveAttempts: Array<{ tierId: string; result: 'pass' | 'fail' }> = [];
  for (const attempt of attempts) {
    if (attempt.rejected === true) continue;
    if (attempt.result === 'pass' || attempt.result === 'fail') {
      effectiveAttempts.push({ tierId: attempt.tierId, result: attempt.result });
    } else if (attempt.result === 'attempt_undo') {
      effectiveAttempts.pop();
    }
  }
  return new Set(
    effectiveAttempts.filter((attempt) => attempt.result === 'pass').map((attempt) => attempt.tierId)
  ).size;
}

export function getTournamentDateKey(date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function pointsToCents(points: number): bigint {
  const text = String(Object.is(points, -0) ? 0 : points);
  const match = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(text);
  if (!match) return 0n;
  const [, sign, whole, fraction = '', exponentText = '0'] = match;
  const exponent = Number(exponentText);
  let digits = `${whole}${fraction}`.replace(/^0+(?=\d)/, '');
  let scale = fraction.length - exponent - 2;
  if (scale < 0) {
    digits += '0'.repeat(-scale);
    scale = 0;
  }
  const divisor = 10n ** BigInt(scale);
  const cents = BigInt(digits || '0') / divisor;
  return sign === '-' ? -cents : cents;
}

/** Rebuilds the current score from accepted attempt records; pending local records are optimistic. */
export function calculateTournamentScoreCents(
  attempts: ReadonlyArray<Pick<TournamentAttemptRecord, 'tierId' | 'result' | 'rejected'>>,
  tiers: ReadonlyArray<Pick<TournamentTier, 'id' | 'points'>>
): bigint {
  const pointsByTier = new Map(tiers.map((tier) => [tier.id, pointsToCents(tier.points ?? 0)]));
  const undoStack: Array<{ tierId: string; result: 'pass' | 'fail' }> = [];

  for (const attempt of attempts) {
    if (attempt.rejected === true) continue;
    if (attempt.result === 'pass' || attempt.result === 'fail') {
      undoStack.push({ tierId: attempt.tierId, result: attempt.result });
    } else if (attempt.result === 'attempt_undo') {
      undoStack.pop();
    }
  }

  const scoredTiers = new Set<string>();
  return undoStack.reduce((score, attempt) => {
    if (attempt.result !== 'pass' || scoredTiers.has(attempt.tierId)) return score;
    scoredTiers.add(attempt.tierId);
    return score + (pointsByTier.get(attempt.tierId) ?? 0n);
  }, 0n);
}

export function formatTournamentScore(cents: bigint): string {
  const sign = cents < 0n ? '-' : '';
  const absolute = cents < 0n ? -cents : cents;
  const whole = absolute / 100n;
  const fraction = String(absolute % 100n).padStart(2, '0').replace(/0+$/, '');
  return `${sign}${whole}${fraction ? `.${fraction}` : ''}`;
}

export interface TournamentRecord {
  id: string;
  name: string;
  date: string;
  totalRoundsPerDay: number;
  status: TournamentStatus;
  createdAt?: unknown;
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
 * - Pass -> next tier; using the final daily round on the last tier -> `completed`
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
