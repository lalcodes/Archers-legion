import { useEffect, useState } from 'react';
import { CheckinRecord, SessionRecord } from '@archers-legion/shared';
import { useAuth } from '../../lib/auth';
import { useSportProfile } from '../../modules/SportProfileContext';
import {
  subscribePlayerCheckins,
  subscribeSessions,
} from '../../repositories/sessionsRepository';
import { Card, CardContent, CardHeader } from '../../components/ui/Card';
import { StatusChip, type StatusKind } from '../../components/ui/StatusChip';
import { Skeleton, StateView } from '../../components/ui/StateView';

function checkinStatusToChip(status: CheckinRecord['status']): {
  kind: StatusKind;
  label: string;
} {
  switch (status) {
    case 'shooting':
      return { kind: 'shooting', label: 'Active' };
    case 'done':
      return { kind: 'done', label: 'Done' };
    default:
      return { kind: 'waiting', label: 'Checked in' };
  }
}

export function PlayerHomePage() {
  const { user, profile } = useAuth();
  const { activeSportId, activeModule } = useSportProfile();
  const { terminology } = activeModule.base.config;
  const UnitBadge = activeModule.components.UnitSummaryBadge;

  const [sessions, setSessions] = useState<SessionRecord[]>([]);
  const [checkins, setCheckins] = useState<CheckinRecord[]>([]);
  const [fromCache, setFromCache] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) return;
    setLoading(true);
    const unsubSessions = subscribeSessions(
      activeSportId,
      (items, meta) => {
        setSessions(items.filter((s) => s.status === 'open' || s.status === 'scheduled'));
        setFromCache(meta.fromCache);
        setLoading(false);
      },
      () => setLoading(false)
    );
    const unsubCheckins = subscribePlayerCheckins(
      activeSportId,
      user.uid,
      (items, meta) => {
        setCheckins(items);
        if (meta.fromCache) setFromCache(true);
      },
      () => {
        // Ignore if index is still building in dev
      }
    );
    return () => {
      unsubSessions();
      unsubCheckins();
    };
  }, [activeSportId, user]);

  const activeCheckin = checkins[0] ?? null;
  const progressPct = activeCheckin && activeCheckin.roundsAllotted > 0
    ? Math.min(100, Math.round((activeCheckin.roundsPlayed / activeCheckin.roundsAllotted) * 100))
    : 0;

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">
            Hi, {profile?.name ?? 'Player'}
          </h1>
          <p className="text-xs text-[var(--text-muted)]">
            {fromCache ? 'Showing cached data (offline/syncing)' : 'Live updates active'}
          </p>
        </div>
        {UnitBadge ? <UnitBadge /> : null}
      </div>

      {/* Clean Bento Grid */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
        {/* Hero Today Card */}
        <Card className="border-2 border-[var(--sport-accent)]/30 md:col-span-7">
          <CardHeader>
            <span className="text-sm font-semibold text-[var(--text-muted)]">
              Today&apos;s Session
            </span>
            {activeCheckin ? (
              <StatusChip
                status={checkinStatusToChip(activeCheckin.status).kind}
                label={checkinStatusToChip(activeCheckin.status).label}
              />
            ) : (
              <StatusChip status="waiting" label="Not checked in" />
            )}
          </CardHeader>
          <CardContent>
            {loading ? (
              <Skeleton className="h-24 w-full" />
            ) : activeCheckin ? (
              <div className="space-y-3">
                <div className="flex items-baseline justify-between">
                  <div>
                    <div className="text-5xl font-extrabold tracking-tight text-[var(--sport-accent)]">
                      {activeCheckin.roundsRemaining}
                    </div>
                    <div className="text-sm font-medium text-[var(--text-muted)]">
                      {terminology.playUnitPlural} remaining
                    </div>
                  </div>
                  <div className="text-right text-sm">
                    <div className="font-semibold">
                      {activeCheckin.roundsPlayed} / {activeCheckin.roundsAllotted}
                    </div>
                    <div className="text-[var(--text-muted)]">played</div>
                  </div>
                </div>
                <div
                  className="h-3 w-full overflow-hidden rounded-full bg-[var(--surface-muted)]"
                  role="progressbar"
                  aria-valuenow={progressPct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div
                    className="h-full rounded-full bg-[var(--sport-accent)] transition-all duration-300"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>
            ) : (
              <p className="text-sm text-[var(--text-muted)]">
                Show your booking QR or phone number to the admin at the range to check in.
              </p>
            )}
          </CardContent>
        </Card>

        {/* Bento Summary Tile */}
        <Card className="md:col-span-5">
          <CardHeader>
            <span className="text-sm font-semibold text-[var(--text-muted)]">
              {activeModule.base.config.displayName} Overview
            </span>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-3">
            <div className="rounded-xl bg-[var(--surface-muted)] p-3">
              <div className="text-2xl font-bold">{sessions.length}</div>
              <div className="text-xs text-[var(--text-muted)]">Upcoming</div>
            </div>
            <div className="rounded-xl bg-[var(--surface-muted)] p-3">
              <div className="text-2xl font-bold">{checkins.length}</div>
              <div className="text-xs text-[var(--text-muted)]">Checked in</div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Upcoming Sessions */}
      <section className="space-y-3">
        <h2 className="text-base font-bold">Upcoming Sessions</h2>
        {loading ? (
          <Skeleton className="h-20 w-full" />
        ) : sessions.length === 0 ? (
          <StateView
            kind="empty"
            title="No upcoming sessions"
            description="Published sessions will appear here live."
          />
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {sessions.map((s) => (
              <Card key={s.id}>
                <CardHeader className="min-w-0 gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-bold">{s.date}</div>
                    <div className="text-sm text-[var(--text-muted)]">
                      {s.startTime} – {s.endTime} · {s.roundsPerPlayer}{' '}
                      {terminology.playUnitPlural}
                    </div>
                  </div>
                  <StatusChip
                    status={s.status === 'open' ? 'shooting' : 'waiting'}
                    label={s.status === 'open' ? 'Open now' : 'Scheduled'}
                  />
                </CardHeader>
                {s.notes ? (
                  <CardContent>
                    <p className="text-sm text-[var(--text-muted)]">{s.notes}</p>
                  </CardContent>
                ) : null}
              </Card>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
