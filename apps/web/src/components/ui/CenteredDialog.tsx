import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';

let activeDialogCount = 0;
let savedBodyOverflow = '';
let savedBodyPaddingRight = '';

export function lockPageScroll() {
  if (activeDialogCount === 0) {
    savedBodyOverflow = document.body.style.overflow;
    savedBodyPaddingRight = document.body.style.paddingRight;
    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;
    document.body.style.overflow = 'hidden';
    if (scrollbarWidth > 0) {
      document.body.style.paddingRight = `${scrollbarWidth}px`;
    }
  }
  activeDialogCount += 1;

  return () => {
    activeDialogCount -= 1;
    if (activeDialogCount === 0) {
      document.body.style.overflow = savedBodyOverflow;
      document.body.style.paddingRight = savedBodyPaddingRight;
    }
  };
}

export function CenteredDialog({
  open,
  onClose,
  title,
  children,
  actions,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  actions: ReactNode;
}) {
  const dialogPanel = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    return lockPageScroll();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopImmediatePropagation();
        event.preventDefault();
        onClose();
      }
      if (event.key === 'Tab') {
        const controls = dialogPanel.current?.querySelectorAll<HTMLElement>(
          'button:not(:disabled), input:not(:disabled), textarea:not(:disabled), [href], [tabindex="0"]'
        );
        if (!controls?.length) return;
        const first = controls[0];
        const last = controls[controls.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement;
    dialogPanel.current?.querySelector('button')?.focus();
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const preventBackgroundScroll = (event: TouchEvent | WheelEvent) => {
      const target = event.target;
      const element = target instanceof Element ? target : null;
      const scrollArea = element?.closest('[data-centered-dialog-scroll]');
      if (!scrollArea || !dialogPanel.current?.contains(scrollArea)) {
        event.preventDefault();
      }
    };
    window.addEventListener('touchmove', preventBackgroundScroll, { capture: true, passive: false });
    window.addEventListener('wheel', preventBackgroundScroll, { capture: true, passive: false });
    return () => {
      window.removeEventListener('touchmove', preventBackgroundScroll, true);
      window.removeEventListener('wheel', preventBackgroundScroll, true);
    };
  }, [open]);

  if (typeof document === 'undefined') return null;

  return createPortal((
    <AnimatePresence>
      {open ? (
        <>
          <div
            className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden p-4"
            role="dialog"
            aria-modal="true"
            aria-label={title}
            onClick={(event) => {
              if (event.target === event.currentTarget) onClose();
            }}
          >
            <div
              onClick={onClose}
              aria-hidden="true"
              className="absolute inset-0 bg-black/50 backdrop-blur-[1px]"
            />
            <motion.div
              ref={dialogPanel}
              initial={{ y: 40, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 40, opacity: 0 }}
              transition={{ duration: 0.2, ease: 'easeOut' }}
              className="relative z-10 flex min-h-0 w-full min-w-0 max-w-lg flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-xl"
              style={{ maxHeight: 'calc(100dvh - 2rem)' }}
            >
              <div className="mb-4 flex shrink-0 items-center justify-between gap-3">
                <h2 className="min-w-0 text-lg font-semibold text-[var(--text)]">{title}</h2>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close"
                  className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[var(--text-muted)] hover:bg-[var(--surface-muted)] focus-visible:outline-2 focus-visible:outline-[var(--sport-accent)]"
                >
                  <X className="h-5 w-5" aria-hidden="true" />
                </button>
              </div>
              <div
                className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain"
                data-centered-dialog-scroll
              >
                {children}
              </div>
              <div className="mt-4 shrink-0">{actions}</div>
            </motion.div>
          </div>
        </>
      ) : null}
    </AnimatePresence>
  ), document.body);
}
