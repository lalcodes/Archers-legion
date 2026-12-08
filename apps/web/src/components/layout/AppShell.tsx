import { useState, type ReactNode } from 'react';
import {
  Calendar,
  Activity,
  Trophy,
  Users,
  MoreHorizontal,
  Home,
  History,
  PanelLeftClose,
  PanelLeftOpen,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '../../lib/utils';
import { GlobalHeaderActions } from './GlobalHeaderActions';
import { OfflineBanner } from '../ui/StateView';

export interface NavItem {
  id: string;
  label: string;
  Icon: LucideIcon;
}

export const ADMIN_NAV_ITEMS: NavItem[] = [
  { id: 'sessions', label: 'Sessions', Icon: Calendar },
  { id: 'tournaments', label: 'Tournaments', Icon: Trophy },
  { id: 'floor', label: 'Floor', Icon: Activity },
  { id: 'players', label: 'Players', Icon: Users },
  { id: 'more', label: 'Admin', Icon: MoreHorizontal },
];

export const PLAYER_NAV_ITEMS: NavItem[] = [
  { id: 'home', label: 'Home', Icon: Home },
  { id: 'sessions', label: 'Sessions', Icon: Calendar },
  { id: 'tournament', label: 'Tournament', Icon: Trophy },
  { id: 'history', label: 'History', Icon: History },
];

export function AppShell({
  navItems,
  activeTab,
  onTabChange,
  isOffline = false,
  pendingCount = 0,
  headerExtra,
  children,
}: {
  navItems: NavItem[];
  activeTab: string;
  onTabChange: (id: string) => void;
  isOffline?: boolean;
  pendingCount?: number;
  headerExtra?: ReactNode;
  children: ReactNode;
}) {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  const LogoMark = () => (
    <span
      aria-hidden="true"
      className="h-7 w-7 shrink-0 bg-[var(--sport-accent)]"
      style={{
        WebkitMaskImage: 'url(/icons/logo.svg)',
        maskImage: 'url(/icons/logo.svg)',
        WebkitMaskSize: 'contain',
        maskSize: 'contain',
        WebkitMaskRepeat: 'no-repeat',
        maskRepeat: 'no-repeat',
        WebkitMaskPosition: 'center',
        maskPosition: 'center',
      }}
    />
  );

  return (
    <div className="flex min-h-screen min-h-[100dvh] flex-col bg-[var(--bg)] text-[var(--text)] lg:flex-row">
      {/* Desktop collapsible sidebar */}
      <aside
        aria-label="Primary navigation"
        className={cn(
          'hidden border-r border-[var(--border)] bg-[var(--surface)] lg:flex lg:flex-col lg:justify-between',
          sidebarCollapsed ? 'lg:w-20' : 'lg:w-64'
        )}
      >
        <div className="min-w-0 p-3">
          <div className="mb-4 flex items-center justify-between gap-2 px-2 py-1">
            {!sidebarCollapsed ? (
              <div className="flex min-w-0 items-center gap-2">
                <LogoMark />
                <span className="font-aldrich truncate text-base font-bold tracking-tight text-[var(--sport-accent)]">
                  Archers Legion
                </span>
              </div>
            ) : (
              <div className="mx-auto">
                <LogoMark />
              </div>
            )}
            <button
              type="button"
              onClick={() => setSidebarCollapsed((c) => !c)}
              aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[var(--text-muted)] hover:bg-[var(--surface-muted)] focus-visible:outline-2 focus-visible:outline-[var(--sport-accent)]"
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
              ) : (
                <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>

          <nav className="space-y-1">
            {navItems.map(({ id, label, Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onTabChange(id)}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex min-h-11 w-full items-center gap-2 rounded-xl px-3 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-[var(--sport-accent)]',
                    active
                      ? 'bg-[var(--sport-accent)] text-[var(--sport-accent-fg)]'
                      : 'text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text)]',
                    sidebarCollapsed && 'justify-center px-0'
                  )}
                  title={sidebarCollapsed ? label : undefined}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {!sidebarCollapsed ? <span className="truncate">{label}</span> : null}
                </button>
              );
            })}
          </nav>
        </div>
      </aside>

      {/* Main column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="safe-top sticky top-0 z-30 border-b border-[var(--border)] bg-[var(--surface)]">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 py-2">
            <div className="flex min-w-0 items-center gap-2 lg:hidden">
              <LogoMark />
              <span className="font-aldrich truncate text-base font-bold text-[var(--sport-accent)]">
                Archers Legion
              </span>
            </div>
            <div className="hidden lg:block" />
            <div className="flex items-center gap-2">
              {headerExtra}
              <GlobalHeaderActions />
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-4 pb-24 lg:px-6 lg:py-6 lg:pb-8">
          {isOffline ? (
            <div className="mb-4">
              <OfflineBanner pendingCount={pendingCount} />
            </div>
          ) : null}
          {children}
        </main>
      </div>

      {/* Mobile bottom tab navigation */}
      <nav
        aria-label="Bottom navigation"
        className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t border-[var(--border)] bg-[var(--surface)]/95 backdrop-blur-sm lg:hidden"
      >
        <div
          className="grid"
          style={{ gridTemplateColumns: `repeat(${navItems.length}, minmax(0, 1fr))` }}
        >
          {navItems.map(({ id, label, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onTabChange(id)}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex min-h-14 flex-col items-center justify-center gap-1 px-1 py-1.5 text-[11px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[var(--sport-accent)]',
                  active
                    ? 'text-[var(--sport-accent)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                )}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
