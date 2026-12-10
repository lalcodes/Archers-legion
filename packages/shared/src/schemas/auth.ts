import { z } from 'zod';
import { toTitleCase } from '../text';

/**
 * Valid sport identifier: lowercase alphanumeric with hyphens/underscores.
 * Used as Firestore document ID under `sports/{sportId}`.
 */
export const SportIdSchema = z
  .string()
  .regex(/^[a-z][a-z0-9_-]{1,31}$/, 'Invalid sportId format');

export type SportId = z.infer<typeof SportIdSchema>;

export const RoleSchema = z.enum(['admin', 'player']);
export type Role = z.infer<typeof RoleSchema>;

export const MemberStatusSchema = z.enum(['active', 'suspended']);
export type MemberStatus = z.infer<typeof MemberStatusSchema>;

/**
 * E.164 phone number with leading `+` (8 to 15 digits).
 */
export const E164PhoneSchema = z
  .string()
  .regex(/^\+[1-9]\d{7,14}$/, 'Phone must be in E.164 format (e.g. +919876543210)');

/**
 * Normalized player ID: E.164 digits without leading `+`.
 */
export const PlayerIdSchema = z
  .string()
  .regex(/^[1-9]\d{7,14}$/, 'Player ID must be normalized phone digits without +');

/**
 * Normalize an E.164 or formatted phone string into:
 * - `playerId`: digits only, no leading `+` (e.g. `919876543210`)
 * - `e164`: `+` followed by digits (e.g. `+919876543210`)
 */
export function normalizePhone(raw: string): { playerId: string; e164: string } {
  const cleaned = raw.trim().replace(/[\s\-().]/g, '');
  const digits = cleaned.startsWith('+') ? cleaned.slice(1) : cleaned;
  const parsedId = PlayerIdSchema.parse(digits);
  return {
    playerId: parsedId,
    e164: `+${parsedId}`,
  };
}

export const UserNameSchema = z
  .string()
  .trim()
  .min(1, 'Name is required')
  .max(80, 'Name must be 80 characters or fewer');

export const UserProfileSchema = z.object({
  name: UserNameSchema,
  phone: E164PhoneSchema.nullable(),
});
export type UserProfile = z.infer<typeof UserProfileSchema>;

export const TitleCaseNameSchema = z.string().transform(toTitleCase).pipe(UserNameSchema);

export const UpdateUserNameSchema = z.object({
  name: UserNameSchema,
});
export type UpdateUserNameInput = z.infer<typeof UpdateUserNameSchema>;

export const MemberDocSchema = z.object({
  role: RoleSchema,
  status: MemberStatusSchema,
});
export type MemberDoc = z.infer<typeof MemberDocSchema>;

export const EnsurePlayerProfileInputSchema = z.object({
  sportId: SportIdSchema,
  name: TitleCaseNameSchema.optional(),
});
export type EnsurePlayerProfileInput = z.infer<typeof EnsurePlayerProfileInputSchema>;

export const AuditActionSchema = z.enum([
  'admin_seeded',
  'admin_session_revoked',
  'player_onboarded',
  'player_linked',
  'session_created',
  'session_updated',
  'session_status_changed',
  'player_checked_in',
  'round_played',
  'round_undone',
  'round_adjusted',
  'tournament_created',
  'tournament_enrolled',
  'tournament_attempt_recorded',
  'tournament_attempt_undone',
  'player_deleted',
]);
export type AuditAction = z.infer<typeof AuditActionSchema>;

export const AuditLogSchema = z.object({
  sportId: SportIdSchema.nullable(),
  action: AuditActionSchema,
  actorUid: z.string().min(1).max(128),
  actorRole: z.enum(['admin', 'player', 'system']),
  targetPath: z.string().min(1).max(512),
  metadata: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])).optional(),
});
export type AuditLogEntry = z.infer<typeof AuditLogSchema>;
