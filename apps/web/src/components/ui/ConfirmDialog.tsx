import { useRef, useState } from 'react';
import { Button } from './Button';
import { CenteredDialog } from './CenteredDialog';
import { withUpdateProtection } from '../../lib/updateProtection';

export function ConfirmDialog({
  open,
  title,
  message,
  onClose,
  onConfirm,
  confirmLabel = 'Confirm',
  dismissLabel = 'No',
  buttonClassName,
}: {
  open: boolean;
  title: string;
  message: string;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
  confirmLabel?: string;
  dismissLabel?: string;
  buttonClassName?: string;
}) {
  const submitted = useRef(false);
  const [busy, setBusy] = useState(false);

  const [error, setError] = useState<string | null>(null);

  const close = () => {
    if (busy) return;
    submitted.current = false;
    setError(null);
    onClose();
  };

  const confirm = withUpdateProtection(async () => {
    if (submitted.current || busy) return;
    submitted.current = true;
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
      onClose();
    } catch {
      setError('The action could not be completed. Try again.');
    } finally {
      submitted.current = false;
      setBusy(false);
    }
  });

  return (
    <CenteredDialog
      open={open}
      onClose={close}
      title={title}
      actions={(
        <div className="flex flex-wrap justify-center gap-2">
          <Button className={`min-w-28 rounded-full px-4 ${buttonClassName ?? ''}`} variant="secondary" disabled={busy} onClick={close}>{dismissLabel}</Button>
          <Button className={`min-w-28 rounded-full px-4 ${buttonClassName ?? ''}`} variant="primary" disabled={busy} onClick={() => void confirm()}>
            {busy ? 'Working…' : confirmLabel}
          </Button>
        </div>
      )}
    >
      <p className="text-sm text-[var(--text-2)]">{message}</p>
      {error && <p role="alert" className="mt-2 text-sm text-[var(--status-rejected-fg)]">{error}</p>}
    </CenteredDialog>
  );
}

export function CancelFormButton({ onDiscard, className }: { onDiscard: () => void; className?: string }) {
  const [confirming, setConfirming] = useState(false);
  return (
    <>
      <Button className={className} variant="secondary" onClick={() => setConfirming(true)}>Cancel</Button>
      <ConfirmDialog
        open={confirming}
        title="Discard this form?"
        message="Any unsaved changes will be lost."
        dismissLabel="Keep editing"
        confirmLabel="Discard"
        buttonClassName={className}
        onClose={() => setConfirming(false)}
        onConfirm={onDiscard}
      />
    </>
  );
}
