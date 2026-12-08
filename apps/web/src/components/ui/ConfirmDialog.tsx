import { useRef, useState } from 'react';
import { Button } from './Button';
import { CenteredDialog } from './CenteredDialog';

export function ConfirmDialog({
  open,
  title,
  message,
  onClose,
  onConfirm,
  confirmLabel = 'Confirm',
  dismissLabel = 'No',
}: {
  open: boolean;
  title: string;
  message: string;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
  confirmLabel?: string;
  dismissLabel?: string;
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

  const confirm = async () => {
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
  };

  return (
    <CenteredDialog
      open={open}
      onClose={close}
      title={title}
      actions={(
        <div className="flex justify-end gap-2">
          <Button variant="secondary" disabled={busy} onClick={close}>{dismissLabel}</Button>
          <Button variant="primary" disabled={busy} onClick={() => void confirm()}>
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

export function CancelFormButton({ onDiscard }: { onDiscard: () => void }) {
  const [confirming, setConfirming] = useState(false);
  return (
    <>
      <Button variant="secondary" onClick={() => setConfirming(true)}>Cancel</Button>
      <ConfirmDialog
        open={confirming}
        title="Discard this form?"
        message="Any unsaved changes will be lost."
        dismissLabel="Keep editing"
        confirmLabel="Discard"
        onClose={() => setConfirming(false)}
        onConfirm={onDiscard}
      />
    </>
  );
}
