import { useEffect, useState } from 'react';
import { SessionRecord } from '@archers-legion/shared';
import { useSportProfile } from '../../modules/SportProfileContext';
import { subscribeSessions } from '../../repositories/sessionsRepository';
import { Card, CardContent, CardHeader } from '../../components/ui/Card';
import { StatusChip } from '../../components/ui/StatusChip';
import { Skeleton, StateView } from '../../components/ui/StateView';

export function PlayerSessionsPage() {
  const { activeSportId, activeModule } = useSportProfile();
  const { terminology } = activeModule.base.config;

  const [sessions, setSessions] = useState<SessionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    const unsub = subscribeSessions(
      activeSportId,
      (items) => {
        setSessions(items.filter((s) => s.status !== 'cancelled'));
        setLoading(false);
        setError(null);
      },
      () => {
        setError('Unable to load sessions.');
        setLoading(false);
      }
    );
    return () => unsub();
  }, [activeSportId]);

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold tracking-tight">Training Sessions</h1>

      {loading ? (
        <Skeleton className="h-28 w-full" />
      ) : error ? (
        <StateView kind="error" title="Could not load sessions" description={error} />
      ) : sessions.length === 0 ? (
        <StateView
          kind="empty"
          title="No sessions published"
          description="Check back soon for upcoming training times."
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
                  status={
                    s.status === 'open'
                      ? 'shooting'
                      : s.status === 'closed'
                        ? 'done'
                        : 'waiting'
                  }
                  label={
                    s.status === 'open'
                      ? 'Open'
                      : s.status === 'closed'
                        ? 'Closed'
                        : 'Scheduled'
                  }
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
    </div>
  );
}
