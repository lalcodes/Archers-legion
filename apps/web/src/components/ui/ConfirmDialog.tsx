import { useRef, useState } from 'react';
import { Button } from './Button';
import { BottomSheet } from './BottomSheet';

export function ConfirmDialog({
  open,
  title,
  message,
  onClose,
  onConfirm,
}: {
  open: boolean;
  title: string;
  message: string;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
}) {
  const submitted = useRef(false);
  const [busy, setBusy] = useState(false);

  const close = () => {
    if (busy) return;
    submitted.current = false;
    onClose();
  };

  const confirm = async () => {
    if (submitted.current || busy) return;
    submitted.current = true;
    setBusy(true);
    try {
      await onConfirm();
      onClose();
    } catch {
      submitted.current = false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <BottomSheet open={open} onClose={close} title={title}>
      <p className="text-sm text-[var(--text-2)]">{message}</p>
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="secondary" disabled={busy} onClick={close}>Cancel</Button>
        <Button variant="primary" disabled={busy} onClick={() => void confirm()}>
          {busy ? 'Working…' : 'Confirm'}
        </Button>
      </div>
    </BottomSheet>
  );
}
