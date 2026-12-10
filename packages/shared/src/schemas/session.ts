import { z } from 'zod';
import { E164PhoneSchema, TitleCaseNameSchema, UserNameSchema } from './auth';

export const SessionStatusSchema = z.enum([
  'scheduled',
  'open',
  'closed',
  'cancelled',
]);
export type SessionStatus = z.infer<typeof SessionStatusSchema>;

export const DateStringSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD');

/**
 * Formats a `YYYY-MM-DD` date string as `DD/MM/YYYY` (e.g. `2026-12-07` -> `07/12/2026`).
 */
export function formatDateDDMMYYYY(yyyyMmDd: string): string {
  const parts = yyyyMmDd.split('-');
  if (parts.length !== 3) return yyyyMmDd;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export const TimeStringSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Time must be HH:MM (24-hour)');

export const CreateSessionInputSchema = z
  .object({
    name: TitleCaseNameSchema,
    date: DateStringSchema,
    startTime: TimeStringSchema,
    endTime: TimeStringSchema,
    roundsPerPlayer: z.number().int().min(1, 'Rounds per player must be at least 1.').max(100),
    notes: z.string().trim().max(500).default(''),
    status: z.enum(['scheduled', 'open']).default('scheduled'),
  })
  .refine((v) => v.endTime > v.startTime, {
    message: 'End time must be after start time.',
    path: ['endTime'],
  });
export type CreateSessionInput = z.infer<typeof CreateSessionInputSchema>;

export const UpdateSessionInputSchema = z
  .object({
    name: TitleCaseNameSchema.optional(),
    date: DateStringSchema.optional(),
    startTime: TimeStringSchema.optional(),
    endTime: TimeStringSchema.optional(),
    roundsPerPlayer: z.number().int().min(1, 'Rounds per player must be at least 1.').max(100).optional(),
    notes: z.string().trim().max(500).optional(),
    status: SessionStatusSchema.optional(),
  })
  .refine(
    (v) => {
      if (v.startTime && v.endTime) {
        return v.endTime > v.startTime;
      }
      return true;
    },
    { message: 'End time must be after start time.', path: ['endTime'] }
  );
export type UpdateSessionInput = z.infer<typeof UpdateSessionInputSchema>;

export interface SessionRecord {
  id: string;
  name: string;
  date: string;
  startTime: string;
  endTime: string;
  roundsPerPlayer: number;
  notes: string;
  status: SessionStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export const PlayerSourceSchema = z.enum(['walk-in', 'ticket', 'self']);
export type PlayerSource = z.infer<typeof PlayerSourceSchema>;

export const PlayerRecordSchema = z.object({
  name: UserNameSchema,
  phone: E164PhoneSchema,
  uid: z.string().min(1).max(128).nullable(),
  source: PlayerSourceSchema,
});

export interface PlayerRecord {
  id: string; // normalized phone without '+'
  name: string;
  phone: string;
  uid: string | null;
  source: PlayerSource;
}

export const CheckinStatusSchema = z.enum(['waiting', 'shooting', 'done']);
export type CheckinStatus = z.infer<typeof CheckinStatusSchema>;

export const CheckinMethodSchema = z.enum(['qr', 'manual']);
export type CheckinMethod = z.infer<typeof CheckinMethodSchema>;

export interface CheckinRecord {
  id: string; // playerId
  sessionId: string;
  playerUid: string | null;
  method: CheckinMethod;
  ticketRef: string | null;
  status: CheckinStatus;
  roundsAllotted: number;
  roundsPlayed: number;
  roundsRemaining: number;
  updatedAtMs?: number;
}
