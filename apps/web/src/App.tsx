import { lazy, Suspense, useState } from 'react';
import { LogOut, Download } from 'lucide-react';
import { useAuth } from './lib/auth';
import { useOnlineStatus, usePwaInstall } from './lib/pwa';
import {
  ADMIN_NAV_ITEMS,
  AppShell,
  PLAYER_NAV_ITEMS,
} from './components/layout/AppShell';
import { Button } from './components/ui/Button';
import { Skeleton, StateView } from './components/ui/StateView';

const LoginPage = lazy(() =>
  import('./pages/LoginPage').then((m) => ({ default: m.LoginPage }))
);
const AdminSessionsPage = lazy(() =>
  import('./pages/admin/AdminSessionsPage').then((m) => ({ default: m.AdminSessionsPage }))
);
const AdminCheckinPage = lazy(() =>
  import('./pages/admin/AdminCheckinPage').then((m) => ({ default: m.AdminCheckinPage }))
);
const AdminTournamentsPage = lazy(() =>
  import('./pages/admin/AdminTournamentsPage').then((m) => ({ default: m.AdminTournamentsPage }))
);
const AdminPlayersPage = lazy(() =>
  import('./pages/admin/AdminPlayersPage').then((m) => ({ default: m.AdminPlayersPage }))
);
const AdminSettingsPage = lazy(() =>
  import('./pages/admin/AdminSettingsPage').then((m) => ({ default: m.AdminSettingsPage }))
);
const PlayerHomePage = lazy(() =>
  import('./pages/player/PlayerHomePage').then((m) => ({ default: m.PlayerHomePage }))
);
const PlayerSessionsPage = lazy(() =>
  import('./pages/player/PlayerSessionsPage').then((m) => ({ default: m.PlayerSessionsPage }))
);
const PlayerTournamentPage = lazy(() =>
  import('./pages/player/PlayerTournamentPage').then((m) => ({ default: m.PlayerTournamentPage }))
);
const PlayerHistoryPage = lazy(() =>
  import('./pages/player/PlayerHistoryPage').then((m) => ({ default: m.PlayerHistoryPage }))
);

function StartupLoading() {
  return (
    <div
      role="status"
      className="flex min-h-[100dvh] flex-col items-center justify-center gap-4 bg-[var(--bg)] px-4 text-sm text-[var(--text)]"
    >
      <span
        aria-hidden="true"
        className="size-5 rounded-full border-2 border-[var(--border-strong)] border-t-[var(--sport-accent)] motion-safe:animate-spin"
      />
      <span>Loading Archers Legion…</span>
    </div>
  );
}

export function App() {
  const { user, role, loading, membershipUnavailable, retryMembership, signOutAndClear } = useAuth();
  const online = useOnlineStatus();
  const { canInstall, promptInstall } = usePwaInstall();
  const [adminTab, setAdminTab] = useState('floor');
  const [floorPreselect, setFloorPreselect] = useState<{
    kind: 'session' | 'tournament';
    id: string;
    requestId: number;
  } | null>(null);
  const [playerTab, setPlayerTab] = useState('home');

  if (loading) {
    return <StartupLoading />;
  }

  if (!user) {
    return (
      <Suspense fallback={<StartupLoading />}>
        <LoginPage />
      </Suspense>
    );
  }

  if (!role) {
    return (
      <div className="mx-auto max-w-md p-6">
        <StateView
          kind="error"
          title={membershipUnavailable ? (online ? 'Could not verify access' : 'You’re offline') : 'No active sport membership'}
          description={membershipUnavailable
            ? 'Connect to the internet to verify your access to this sport.'
            : 'Your account does not have an active role for this sport.'}
          action={
            <div className="flex flex-wrap justify-center gap-2">
              {membershipUnavailable && online ? (
                <Button onClick={retryMembership}>Retry</Button>
              ) : null}
              <Button variant="secondary" onClick={signOutAndClear}>
                <LogOut className="h-4 w-4" aria-hidden="true" />
                Sign out
              </Button>
            </div>
          }
        />
      </div>
    );
  }

  if (role === 'admin') {
    return (
      <AppShell
        navItems={ADMIN_NAV_ITEMS}
        activeTab={adminTab}
        onTabChange={setAdminTab}
        isOffline={!online}
        headerExtra={
          canInstall ? (
            <Button variant="secondary" onClick={promptInstall}>
              <Download className="h-4 w-4" aria-hidden="true" />
              Install
            </Button>
          ) : null
        }
      >
        <Suspense fallback={<Skeleton className="h-44 w-full" />}>
          {adminTab === 'sessions' ? (
            <AdminSessionsPage
              onOpenLiveFloor={(sessionId) => {
                setFloorPreselect({ kind: 'session', id: sessionId, requestId: Date.now() });
                setAdminTab('floor');
              }}
            />
          ) : adminTab === 'floor' ? (
            <AdminCheckinPage
              preselectedEvent={floorPreselect}
              onConsumePreselectedEvent={(requestId) => {
                setFloorPreselect((current) =>
                  current?.requestId === requestId ? null : current
                );
              }}
            />
          ) : adminTab === 'tournaments' ? (
            <AdminTournamentsPage
              onOpenLiveFloor={(tournamentId) => {
                setFloorPreselect({
                  kind: 'tournament',
                  id: tournamentId,
                  requestId: Date.now(),
                });
                setAdminTab('floor');
              }}
            />
          ) : adminTab === 'players' ? (
            <AdminPlayersPage />
          ) : (
            <AdminSettingsPage />
          )}
        </Suspense>
      </AppShell>
    );
  }

  return (
    <AppShell
      navItems={PLAYER_NAV_ITEMS}
      activeTab={playerTab}
      onTabChange={setPlayerTab}
      isOffline={!online}
      headerExtra={
        <div className="flex items-center gap-1">
          {canInstall ? (
            <Button variant="secondary" onClick={promptInstall}>
              <Download className="h-4 w-4" aria-hidden="true" />
              Install
            </Button>
          ) : null}
          <Button variant="ghost" onClick={signOutAndClear} aria-label="Sign out">
            <LogOut className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      }
    >
      <Suspense fallback={<Skeleton className="h-44 w-full" />}>
        {playerTab === 'home' ? (
          <PlayerHomePage />
        ) : playerTab === 'sessions' ? (
          <PlayerSessionsPage />
        ) : playerTab === 'tournament' ? (
          <PlayerTournamentPage />
        ) : (
          <PlayerHistoryPage />
        )}
      </Suspense>
    </AppShell>
  );
}
