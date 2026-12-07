import type { ReactNode } from 'react';
import { WifiOff, AlertCircle, Inbox } from 'lucide-react';
import { cn } from '../../lib/utils';

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'animate-pulse rounded-xl bg-[var(--surface-muted)]',
        className
      )}
    />
  );
}

export function OfflineBanner({ pendingCount = 0 }: { pendingCount?: number }) {
  return (
    <div
      role="status"
      className="flex items-center gap-2 rounded-xl border border-[var(--status-waiting-border)] bg-[var(--status-waiting-bg)] px-3.5 py-2.5 text-sm font-medium text-[var(--status-waiting-fg)]"
    >
      <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span>
        Offline: changes will sync automatically
        {pendingCount > 0 ? ` (${pendingCount} pending)` : ''}.
      </span>
    </div>
  );
}

export function StateView({
  kind,
  title,
  description,
  action,
}: {
  kind: 'empty' | 'error';
  title: string;
  description: string;
  action?: ReactNode;
}) {
  const Icon = kind === 'error' ? AlertCircle : Inbox;
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--surface)] px-6 py-10 text-center">
      <Icon
        className={cn(
          'mb-3 h-8 w-8',
          kind === 'error'
            ? 'text-[var(--status-rejected-fg)]'
            : 'text-[var(--text-muted)]'
        )}
        aria-hidden="true"
      />
      <h3 className="text-base font-semibold text-[var(--text)]">{title}</h3>
      <p className="mt-1 max-w-sm text-sm text-[var(--text-muted)]">{description}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}
