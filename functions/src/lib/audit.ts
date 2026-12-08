import { logger } from 'firebase-functions/v2';
import { AuditLogEntry, AuditLogSchema } from '@archers-legion/shared';
import { db, FieldValue } from './firebase';

/**
 * Writes an append-only audit log entry to `auditLog/{id}`.
 * Never logs PII (names, phones, emails) to Cloud Logging.
 */
export async function writeAuditLog(entry: AuditLogEntry): Promise<string> {
  const validated = AuditLogSchema.parse(entry);
  const docRef = db.collection('auditLog').doc();

  await docRef.set({
    ...validated,
    at: FieldValue.serverTimestamp(),
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });

  logger.info('Audit event recorded', {
    auditId: docRef.id,
    action: validated.action,
    sportId: validated.sportId,
    actorRole: validated.actorRole,
  });

  return docRef.id;
}
