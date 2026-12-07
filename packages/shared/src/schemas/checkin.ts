import { z } from 'zod';
import { E164PhoneSchema, normalizePhone, UserNameSchema } from './auth';

export const TicketRefSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_-]{3,64}$/, 'Ticket reference must be 3-64 alphanumeric/dash/underscore characters');

export const QrPayloadSchema = z
  .string()
  .trim()
  .min(1, 'QR payload is empty')
  .max(512, 'QR payload exceeds maximum length');

export const WalkInPlayerInputSchema = z.object({
  name: UserNameSchema,
  phone: z.string().trim().min(8).max(20),
});
export type WalkInPlayerInput = z.infer<typeof WalkInPlayerInputSchema>;

export const CheckinCreateInputSchema = z.object({
  sessionId: z.string().min(1).max(128),
  playerId: z.string().regex(/^[1-9]\d{7,14}$/),
  playerUid: z.string().min(1).max(128).nullable(),
  method: z.enum(['qr', 'manual']),
  ticketRef: TicketRefSchema.nullable(),
  roundsAllotted: z.number().int().min(1).max(100),
});
export type CheckinCreateInput = z.infer<typeof CheckinCreateInputSchema>;

export type ParsedQrPayload =
  | { kind: 'ticket'; ticketRef: string; sessionId?: string }
  | { kind: 'phone'; playerId: string; e164: string }
  | { kind: 'invalid'; reason: string };

/**
 * Safely parses and validates an untrusted QR payload.
 * Never executes, evals, or navigates to payload strings.
 */
export function parseUntrustedQrPayload(raw: string): ParsedQrPayload {
  const lenCheck = QrPayloadSchema.safeParse(raw);
  if (!lenCheck.success) {
    return { kind: 'invalid', reason: lenCheck.error.issues[0]?.message ?? 'Invalid QR payload' };
  }

  const trimmed = lenCheck.data;

  // Reject URLs, script schemes, HTML tags, or control characters
  if (/[<>]/.test(trimmed) || /^(https?:|javascript:|data:)/i.test(trimmed)) {
    return { kind: 'invalid', reason: 'Unsupported QR payload format.' };
  }

  // 1. JSON payload (e.g. {"ticketRef":"MMP-101","sessionId":"..."} or {"phone":"+919876543210"})
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      if (typeof parsed.ticketRef === 'string') {
        const refCheck = TicketRefSchema.safeParse(parsed.ticketRef);
        if (!refCheck.success) {
          return { kind: 'invalid', reason: 'Invalid ticket reference in QR.' };
        }
        const sessionId =
          typeof parsed.sessionId === 'string' && parsed.sessionId.trim()
            ? parsed.sessionId.trim()
            : undefined;
        return { kind: 'ticket', ticketRef: refCheck.data, sessionId };
      }
      if (typeof parsed.phone === 'string') {
        const { playerId, e164 } = normalizePhone(parsed.phone);
        return { kind: 'phone', playerId, e164 };
      }
      return { kind: 'invalid', reason: 'Unrecognized JSON QR payload.' };
    } catch {
      return { kind: 'invalid', reason: 'Malformed JSON QR payload.' };
    }
  }

  // 2. Try ticketRef format (must contain at least one letter so pure phone digits don't match)
  if (/[A-Za-z]/.test(trimmed)) {
    const refCheck = TicketRefSchema.safeParse(trimmed);
    if (refCheck.success) {
      return { kind: 'ticket', ticketRef: refCheck.data };
    }
    return { kind: 'invalid', reason: 'Invalid ticket code format.' };
  }

  // 3. Try phone number
  try {
    const { playerId, e164 } = normalizePhone(trimmed);
    return { kind: 'phone', playerId, e164 };
  } catch {
    return { kind: 'invalid', reason: 'Unrecognized QR code.' };
  }
}

export interface ImportedTicketRow {
  ticketRef: string;
  name: string;
  phone: string;
  playerId: string;
}

/**
 * Parses a CSV of `ticketRef,name,phone` (with optional header row).
 * Limits to 500 rows per import to prevent abuse.
 */
export function parseTicketCsv(csvText: string): {
  rows: ImportedTicketRow[];
  errors: string[];
} {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length > 501) {
    return { rows: [], errors: ['CSV exceeds maximum of 500 rows per import.'] };
  }

  const rows: ImportedTicketRow[] = [];
  const errors: string[] = [];

  lines.forEach((line, idx) => {
    const parts = line.split(',').map((p) => p.trim());
    if (idx === 0 && parts[0]?.toLowerCase() === 'ticketref') {
      return; // Skip header
    }
    if (parts.length < 3) {
      errors.push(`Line ${idx + 1}: expected ticketRef,name,phone`);
      return;
    }
    const [rawRef, rawName, rawPhone] = parts;
    const refRes = TicketRefSchema.safeParse(rawRef);
    const nameRes = UserNameSchema.safeParse(rawName);
    if (!refRes.success) {
      errors.push(`Line ${idx + 1}: invalid ticketRef`);
      return;
    }
    if (!nameRes.success) {
      errors.push(`Line ${idx + 1}: invalid name`);
      return;
    }
    try {
      const { playerId, e164 } = normalizePhone(rawPhone);
      E164PhoneSchema.parse(e164);
      rows.push({
        ticketRef: refRes.data,
        name: nameRes.data,
        phone: e164,
        playerId,
      });
    } catch {
      errors.push(`Line ${idx + 1}: invalid phone number`);
    }
  });

  return { rows, errors };
}
