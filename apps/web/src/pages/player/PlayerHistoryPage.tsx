import { useEffect, useState } from 'react';
import { CheckinRecord, TournamentEntryRecord } from '@archers-legion/shared';
import { useAuth } from '../../lib/auth';
import { useSportProfile } from '../../modules/SportProfileContext';
import { subscribePlayerCheckins } from '../../repositories/sessionsRepository';
import { subscribeMyTournamentEntries } from '../../repositories/tournamentsRepository';
import { Card, CardContent, CardHeader } from '../../components/ui/Card';
import { StatusChip } from '../../components/ui/StatusChip';
import { Skeleton, StateView } from '../../components/ui/StateView';

export function PlayerHistoryPage() {
  const { user } = useAuth();
  const { activeSportId, activeModule } = useSportProfile();
  const { terminology } = activeModule.base.config;

  const [checkins, setCheckins] = useState<CheckinRecord[]>([]);
  const [entries, setEntries] = useState<TournamentEntryRecord[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) return;
    setLoading(true);
    const u1 = subscribePlayerCheckins(
      activeSportId,
      user.uid,
      (items) => {
        setCheckins(items);
        setLoading(false);
      },
      () => setLoading(false)
    );
    const u2 = subscribeMyTournamentEntries(activeSportId, user.uid, setEntries);
    return () => {
      u1();
      u2();
    };
  }, [activeSportId, user]);

  if (loading) return <Skeleton className="h-44 w-full" />;

  return (
    <div className="space-y-5">
      <h1 className="text-xl font-bold tracking-tight">History</h1>

      <section className="space-y-3">
        <h2 className="text-base font-bold">Sessions Attended ({checkins.length})</h2>
        {checkins.length === 0 ? (
          <StateView
            kind="empty"
            title="No session history yet"
            description="Your checked-in sessions and rounds played will appear here."
          />
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {checkins.map((c) => (
              <Card key={`${c.sessionId}-${c.id}`}>
                <CardHeader>
                  <span className="font-semibold">Session {c.sessionId.slice(0, 8)}</span>
                  <StatusChip status={c.status} />
                </CardHeader>
                <CardContent className="text-sm text-[var(--text-muted)]">
                  {c.roundsPlayed} / {c.roundsAllotted} {terminology.playUnitPlural} played
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-base font-bold">Tournament Progress ({entries.length})</h2>
        {entries.length === 0 ? (
          <StateView
            kind="empty"
            title="No tournament history"
            description="Your tournament entries and results will appear here."
          />
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {entries.map((e) => (
              <Card key={`${e.tournamentId}-${e.id}`}>
                <CardHeader>
                  <span className="font-semibold">Tournament {e.tournamentId.slice(0, 8)}</span>
                  <StatusChip
                    status={e.status === 'completed' ? 'done' : 'shooting'}
                    label={e.status}
                  />
                </CardHeader>
                <CardContent className="text-sm text-[var(--text-muted)]">
                  Current {terminology.tierLabel}: {e.currentTierId}
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
