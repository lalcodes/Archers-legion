import { z } from 'zod';

export const RoundEventTypeSchema = z.enum([
  'round_played',
  'round_undone',
  'adjustment',
  'stage',
  'unstage',
]);
export type RoundEventType = z.infer<typeof RoundEventTypeSchema>;

export const RoundEventInputSchema = z
  .object({
    eventId: z.string().min(8).max(64),
    type: RoundEventTypeSchema,
    delta: z.number().int().min(-50).max(50).nullable(),
    reason: z.string().trim().max(200).nullable(),
    by: z.string().min(1).max(128),
    clientTs: z.number().int().positive(),
  })
  .refine(
    (v) => {
      if (v.type === 'adjustment') {
        return v.delta !== null && v.delta !== 0 && Boolean(v.reason && v.reason.length > 0);
      }
      return true;
    },
    {
      message: 'Adjustments require a non-zero delta and a reason.',
      path: ['reason'],
    }
  );
export type RoundEventInput = z.infer<typeof RoundEventInputSchema>;

export interface RoundEventDoc {
  id: string;
  type: RoundEventType;
  delta: number | null;
  reason: string | null;
  by: string;
  clientTs: number;
  rejected?: boolean;
  rejectReason?: string | null;
}

export interface ComputedRoundsState {
  roundsPlayed: number;
  roundsRemaining: number;
  status: 'waiting' | 'shooting' | 'done';
}

/**
 * Pure Section 11 calculation:
 * `roundsRemaining = roundsAllotted + sum(adjustments) - roundsPlayed`
 * `round_undone` reverses the most recent non-undone `round_played` event.
 * Never allows `roundsRemaining < 0` or `roundsPlayed < 0`.
 */
export function evaluateRoundEvents(
  roundsAllotted: number,
  acceptedEvents: Array<Pick<RoundEventDoc, 'type' | 'delta'>>,
  candidate?: Pick<RoundEventDoc, 'type' | 'delta'>
):
  | { valid: true; state: ComputedRoundsState }
  | { valid: false; reason: string; state: ComputedRoundsState } {
  let played = 0;
  let adjustments = 0;
  let staged = false;

  const applyOne = (ev: Pick<RoundEventDoc, 'type' | 'delta'>): string | null => {
    if (ev.type === 'stage') {
      staged = true;
      return null;
    }

    if (ev.type === 'unstage') {
      staged = false;
      return null;
    }

    if (ev.type === 'round_played') {
      const nextRemaining = roundsAllotted + adjustments - (played + 1);
      if (nextRemaining < 0) {
        return 'No rounds remaining. Add rounds via adjustment first.';
      }
      played += 1;
      staged = false;
      return null;
    }

    if (ev.type === 'round_undone') {
      if (played <= 0) {
        return 'Nothing to undo: 0 rounds played.';
      }
      played -= 1;
      return null;
    }

    if (ev.type === 'adjustment') {
      const d = ev.delta ?? 0;
      const nextRemaining = roundsAllotted + (adjustments + d) - played;
      if (nextRemaining < 0) {
        return 'Adjustment would push rounds remaining below 0.';
      }
      adjustments += d;
      return null;
    }

    return 'Unknown event type.';
  };

  for (const ev of acceptedEvents) {
    applyOne(ev);
  }

  const computeState = (): ComputedRoundsState => {
    const remaining = Math.max(0, roundsAllotted + adjustments - played);
    const status: ComputedRoundsState['status'] =
      remaining === 0 ? 'done' : staged ? 'shooting' : 'waiting';
    return {
      roundsPlayed: played,
      roundsRemaining: remaining,
      status,
    };
  };

  if (candidate) {
    const err = applyOne(candidate);
    if (err) {
      return { valid: false, reason: err, state: computeState() };
    }
  }

  return { valid: true, state: computeState() };
}
