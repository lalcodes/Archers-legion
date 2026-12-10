import { useEffect, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import { lockPageScroll } from './CenteredDialog';

export function BottomSheet({
  open,
  onClose,
  title,
  children,
  centered = false,
  actions,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  centered?: boolean;
  actions?: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const unlockPageScroll = lockPageScroll();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      unlockPageScroll();
    };
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open ? (
        <div
          className={`fixed inset-0 z-50 flex justify-center overflow-hidden bg-black/50 p-3 backdrop-blur-[1px] sm:p-4 ${centered ? 'items-center' : 'items-end sm:items-center'}`}
          role="dialog"
          aria-modal="true"
          aria-label={title}
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={onClose}
            className="absolute inset-0"
          />
          <motion.div
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            className={`relative z-10 flex max-h-[calc(100dvh-1.5rem)] w-full max-w-lg flex-col overflow-hidden border border-[var(--border)] bg-[var(--surface)] p-5 shadow-xl ${centered ? 'rounded-2xl' : 'safe-bottom rounded-t-2xl sm:rounded-2xl'}`}
          >
            {!centered ? <div className="mx-auto mb-3 h-1.5 w-10 shrink-0 rounded-full bg-[var(--border-strong)] sm:hidden" /> : null}
            <div className="mb-4 flex shrink-0 items-center justify-between gap-3">
              <h2 className="text-lg font-semibold text-[var(--text)]">{title}</h2>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="inline-flex h-11 w-11 items-center justify-center rounded-xl text-[var(--text-muted)] hover:bg-[var(--surface-muted)] focus-visible:outline-2 focus-visible:outline-[var(--sport-accent)]"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              {children}
            </div>
            {actions ? (
              <div className="-mx-5 mt-4 shrink-0 border-t border-[var(--border)] bg-[var(--surface)] px-5 pt-4">
                {actions}
              </div>
            ) : null}
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>
  );
}
