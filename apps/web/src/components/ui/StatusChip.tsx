import { Clock, PlayCircle, CheckCircle2, AlertTriangle, CloudUpload } from 'lucide-react';
import { cn } from '../../lib/utils';

export type StatusKind = 'waiting' | 'shooting' | 'done' | 'rejected' | 'pending' | 'live' | 'open' | 'inProgress';

const statusConfig: Record<
  StatusKind,
  { label: string; classes: string; Icon: typeof Clock }
> = {
  live: {
    label: 'Live',
    classes:
      'bg-[var(--status-done-bg)] text-[var(--status-done-fg)] border-[var(--status-done-border)]',
    Icon: PlayCircle,
  },
  open: {
    label: 'Open',
    classes:
      'bg-[var(--status-done-bg)] text-[var(--status-done-fg)] border-[var(--status-done-border)]',
    Icon: PlayCircle,
  },
  inProgress: {
    label: 'In Progress',
    classes:
      'bg-[var(--status-waiting-bg)] text-[var(--status-waiting-fg)] border-[var(--status-waiting-border)]',
    Icon: Clock,
  },
  waiting: {
    label: 'Waiting',
    classes:
      'bg-[var(--status-waiting-bg)] text-[var(--status-waiting-fg)] border-[var(--status-waiting-border)]',
    Icon: Clock,
  },
  shooting: {
    label: 'Shooting',
    classes:
      'bg-[var(--status-done-bg)] text-[var(--status-done-fg)] border-[var(--status-done-border)]',
    Icon: PlayCircle,
  },
  done: {
    label: 'Done',
    classes:
      'bg-[var(--status-shooting-bg)] text-[var(--status-shooting-fg)] border-[var(--status-shooting-border)]',
    Icon: CheckCircle2,
  },
  rejected: {
    label: 'Rejected',
    classes:
      'bg-[var(--status-rejected-bg)] text-[var(--status-rejected-fg)] border-[var(--status-rejected-border)]',
    Icon: AlertTriangle,
  },
  pending: {
    label: 'Pending sync',
    classes:
      'bg-[var(--surface-muted)] text-[var(--text-muted)] border-[var(--border-strong)]',
    Icon: CloudUpload,
  },
};

export function StatusChip({
  status,
  label,
  className,
}: {
  status: StatusKind;
  label?: string;
  className?: string;
}) {
  const cfg = statusConfig[status];
  const Icon = cfg.Icon;

  return (
    <span
      className={cn(
        'inline-flex shrink-0 self-start items-center gap-1 whitespace-nowrap rounded-full border px-2 py-1 text-[11px] font-semibold leading-none',
        cfg.classes,
        className
      )}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{label ?? cfg.label}</span>
    </span>
  );
}
