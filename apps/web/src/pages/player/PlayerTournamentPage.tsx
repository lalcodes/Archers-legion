import { useEffect, useState } from 'react';
import { TournamentEntryRecord } from '@archers-legion/shared';
import { useAuth } from '../../lib/auth';
import { useSportProfile } from '../../modules/SportProfileContext';
import { subscribeMyTournamentEntries } from '../../repositories/tournamentsRepository';
import { Card, CardContent, CardHeader } from '../../components/ui/Card';
import { StatusChip } from '../../components/ui/StatusChip';
import { StateView } from '../../components/ui/StateView';

export function PlayerTournamentPage() {
  const { user } = useAuth();
  const { activeSportId, activeModule } = useSportProfile();
  const { terminology } = activeModule.base.config;

  const [entries, setEntries] = useState<TournamentEntryRecord[]>([]);

  useEffect(() => {
    if (!user) return;
    return subscribeMyTournamentEntries(activeSportId, user.uid, setEntries);
  }, [activeSportId, user]);

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold tracking-tight">
        {terminology.tierPlural} &amp; Tournaments
      </h1>

      {entries.length === 0 ? (
        <StateView
          kind="empty"
          title="No tournament entries"
          description="When the admin enrolls you in a tournament, your current challenge and progress will appear here live."
        />
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {entries.map((entry) => (
            <Card key={`${entry.tournamentId}-${entry.id}`}>
              <CardHeader>
                <span className="font-bold">Tournament</span>
                <StatusChip
                  status={
                    entry.status === 'completed'
                      ? 'done'
                      : entry.status === 'out_of_rounds_today'
                        ? 'waiting'
                        : 'shooting'
                  }
                  label={
                    entry.status === 'completed'
                      ? 'Completed'
                      : entry.status === 'out_of_rounds_today'
                        ? 'Finished for today'
                        : 'Active'
                  }
                />
              </CardHeader>
              <CardContent>
                <p className="text-sm text-[var(--text-muted)]">
                  Current {terminology.tierLabel}: <strong>{entry.currentTierId}</strong>
                </p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
