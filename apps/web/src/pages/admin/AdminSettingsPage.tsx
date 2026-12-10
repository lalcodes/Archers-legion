import { withUpdateProtection } from '../../lib/updateProtection';
import { useState, type FormEvent } from 'react';
import { LogOut, ShieldAlert, Trash2 } from 'lucide-react';
import { httpsCallable } from 'firebase/functions';
import { useAuth } from '../../lib/auth';
import { functions } from '../../lib/firebase';
import { useSportProfile } from '../../modules/SportProfileContext';
import { Card, CardContent, CardHeader } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { CenteredDialog } from '../../components/ui/CenteredDialog';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { useTransientFeedback } from '../../components/ui/useTransientFeedback';
export function AdminSettingsPage() {
  const { signOutAndClear, revokeAdminSession } = useAuth();
  const { activeSportId } = useSportProfile();

  const [clearScope, setClearScope] = useState<'events' | 'players' | null>(null);
  const [revokeConfirmOpen, setRevokeConfirmOpen] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useTransientFeedback<string>();

  const requiredPhrase = clearScope === 'events' ? 'CLEAR EVENTS' : 'CLEAR PLAYERS';

  const handleConfirmClear = withUpdateProtection(async (e: FormEvent) => {
    e.preventDefault();
    if (!clearScope || confirmText.trim() !== requiredPhrase) return;
    setBusy(true);
    try {
      const fn = httpsCallable(functions, 'adminClearData');
      await fn({ sportId: activeSportId, scope: clearScope });
      setFeedback(
        clearScope === 'events'
          ? 'All event data (sessions & tournaments) cleared.'
          : 'All registered players cleared.'
      );
      setClearScope(null);
      setConfirmText('');
    } catch {
      setFeedback('Failed to clear data. Please try again.');
    } finally {
      setBusy(false);
    }
  });

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold tracking-tight">Admin</h1>

      {feedback ? (
        <div
          role="status"
          className="rounded-xl border border-[var(--status-done-border)] bg-[var(--status-done-bg)] px-3.5 py-2 text-sm font-medium text-[var(--status-done-fg)]"
        >
          {feedback}
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <h2 className="text-base font-bold">Account &amp; Security</h2>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-3">
          <Button variant="secondary" onClick={signOutAndClear}>
            <LogOut className="h-4 w-4" aria-hidden="true" />
            Sign out
          </Button>
          <Button variant="danger" onClick={() => setRevokeConfirmOpen(true)}>
            <ShieldAlert className="h-4 w-4" aria-hidden="true" />
            Revoke all sessions
          </Button>
        </CardContent>
      </Card>

      <ConfirmDialog
        open={revokeConfirmOpen}
        onClose={() => setRevokeConfirmOpen(false)}
        title="Revoke all sessions?"
        message="This will sign you out and revoke all active admin sessions."
        onConfirm={revokeAdminSession}
      />

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <h2 className="text-base font-bold">Clear All Event Data</h2>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-[var(--text-muted)]">
              Permanently deletes all sessions, check-ins, tournaments, and tickets.
            </p>
            <Button
              variant="danger"
              onClick={() => {
                setClearScope('events');
                setConfirmText('');
              }}
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              Clear Data
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <h2 className="text-base font-bold">Clear Registered Players</h2>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-[var(--text-muted)]">
              Permanently deletes all registered player records for this sport.
            </p>
            <Button
              variant="danger"
              onClick={() => {
                setClearScope('players');
                setConfirmText('');
              }}
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              Clear Data
            </Button>
          </CardContent>
        </Card>
      </div>


      <CenteredDialog
        open={Boolean(clearScope)}
        onClose={() => setClearScope(null)}
        title={
          clearScope === 'events'
            ? 'Confirm Clear All Event Data'
            : 'Confirm Clear Registered Players'
        }
        actions={(
          <div className="flex flex-wrap justify-center gap-2">
            <Button className="min-w-28 rounded-full px-4" variant="secondary" onClick={() => setClearScope(null)}>
              No
            </Button>
            <Button
              type="submit"
              form="clear-data-confirm-form"
              className="min-w-28 rounded-full px-4"
              variant="danger"
              disabled={busy || confirmText.trim() !== requiredPhrase}
            >
              {busy ? 'Clearing...' : 'Confirm Delete'}
            </Button>
          </div>
        )}
      >
        <form id="clear-data-confirm-form" onSubmit={handleConfirmClear} className="space-y-4">
          <p className="text-sm text-[var(--text-muted)]">
            Type <strong>{requiredPhrase}</strong> below to confirm permanent deletion.
          </p>
          <input
            type="text"
            required
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            placeholder={requiredPhrase}
            className="min-h-12 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3"
          />
        </form>
      </CenteredDialog>
    </div>
  );
}
