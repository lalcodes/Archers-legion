import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Plus,
  Play,
  Square,
  Pencil,
  Trash2,
  Check,
  XCircle,
  UserPlus,
  Download,
  Lock,
  Trophy,
  Info,
  Calendar,
  FileText,
} from 'lucide-react';
import {
  formatDateDDMMYYYY,
  PlayerRecord,
  TournamentEntryRecord,
  TournamentRecord,
  TournamentStatus,
  TournamentTier,
} from '@archers-legion/shared';
import { useSportProfile } from '../../modules/SportProfileContext';
import { listPlayers } from '../../repositories/checkinRepository';
import {
  createTournament,
  enrollPlayerInTournament,
  setTournamentStatus,
  subscribeTournamentEntries,
  subscribeTournaments,
  subscribeTournamentTiers,
  updateTournament,
} from '../../repositories/tournamentsRepository';
import { Card, CardContent, CardHeader } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { StatusChip, type StatusKind } from '../../components/ui/StatusChip';
import { BottomSheet } from '../../components/ui/BottomSheet';
import { Skeleton, StateView } from '../../components/ui/StateView';
import { generateTournamentReportPdf } from '../../lib/tournamentReportPdf';

function tournamentStatusToChip(status: TournamentStatus): {
  kind: StatusKind;
  label: string;
} {
  switch (status) {
    case 'live':
      return { kind: 'shooting', label: 'Live' };
    case 'closed':
      return { kind: 'done', label: 'Closed' };
    case 'cancelled':
      return { kind: 'rejected', label: 'Cancelled' };
    default:
      return { kind: 'waiting', label: 'Scheduled' };
  }
}

export function AdminTournamentsPage({
  onOpenLiveFloor,
}: {
  onOpenLiveFloor?: (tournamentId: string) => void;
}) {
  const { activeSportId, activeModule } = useSportProfile();
  const { terminology, defaults } = activeModule.base.config;

  const [tournaments, setTournaments] = useState<TournamentRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [tiers, setTiers] = useState<TournamentTier[]>([]);
  const [entries, setEntries] = useState<TournamentEntryRecord[]>([]);
  const [players, setPlayers] = useState<PlayerRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [createOpen, setCreateOpen] = useState(false);
  const [editingTournament, setEditingTournament] = useState<TournamentRecord | null>(null);
  const [endConfirmTarget, setEndConfirmTarget] = useState<TournamentRecord | null>(null);
  const [enrollOpen, setEnrollOpen] = useState(false);
  const [name, setName] = useState('');
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [roundsPerDay, setRoundsPerDay] = useState(defaults.tournamentRoundsPerDay);
  const [customTiers, setCustomTiers] = useState<
    Array<{ id?: string; name: string; ruleText: string }>
  >([{ name: '', ruleText: '' }]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setLoading(true);
    const unsub = subscribeTournaments(
      activeSportId,
      (items) => {
        setTournaments(items);
        setSelectedId((prev) => {
          if (prev && items.some((t) => t.id === prev)) return prev;
          const mostRecentLive = items.find((t) => t.status === 'live');
          return mostRecentLive?.id ?? '';
        });
        setLoading(false);
      },
      () => setLoading(false)
    );
    void listPlayers(activeSportId).then(setPlayers);
    return () => unsub();
  }, [activeSportId]);

  useEffect(() => {
    if (!selectedId) {
      setTiers([]);
      setEntries([]);
      return;
    }
    const u1 = subscribeTournamentTiers(activeSportId, selectedId, setTiers);
    const u2 = subscribeTournamentEntries(activeSportId, selectedId, setEntries);
    return () => {
      u1();
      u2();
    };
  }, [activeSportId, selectedId]);

  const activeTournament = useMemo(
    () => tournaments.find((t) => t.id === selectedId) ?? null,
    [tournaments, selectedId]
  );

  const sortedTournaments = useMemo(() => {
    return [...tournaments].sort((a, b) => {
      const aLive = a.status === 'live' ? 0 : 1;
      const bLive = b.status === 'live' ? 0 : 1;
      if (aLive !== bLive) return aLive - bLive;
      return b.startDate.localeCompare(a.startDate);
    });
  }, [tournaments]);

  const tierMap = useMemo(() => new Map(tiers.map((t) => [t.id, t])), [tiers]);
  const playerMap = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);
  const enrolledIds = useMemo(() => new Set(entries.map((e) => e.id)), [entries]);

  const sortedEntries = useMemo(() => {
    const rank = (e: TournamentEntryRecord) =>
      e.status === 'completed' || e.status === 'out_of_rounds_today' ? 2 : e.staged ? 0 : 1;
    return [...entries].sort((a, b) => {
      const ra = rank(a);
      const rb = rank(b);
      if (ra !== rb) return ra - rb;
      if (ra === 0) {
        const aName = playerMap.get(a.id)?.name ?? a.id;
        const bName = playerMap.get(b.id)?.name ?? b.id;
        return aName.localeCompare(bName);
      }
      return (a.updatedAtMs ?? 0) - (b.updatedAtMs ?? 0);
    });
  }, [entries, playerMap]);

  const openCreate = () => {
    setEditingTournament(null);
    setName('');
    setStartDate(new Date().toISOString().slice(0, 10));
    setEndDate(new Date().toISOString().slice(0, 10));
    setRoundsPerDay(defaults.tournamentRoundsPerDay);
    setCustomTiers([{ name: '', ruleText: '' }]);
    setCreateOpen(true);
  };

  const openEdit = (t: TournamentRecord) => {
    setEditingTournament(t);
    setSelectedId(t.id);
    setName(t.name);
    setStartDate(t.startDate);
    setEndDate(t.endDate);
    setRoundsPerDay(t.totalRoundsPerDay);
    setCustomTiers(
      tiers.length > 0
        ? tiers.map((tr) => ({ id: tr.id, name: tr.name, ruleText: tr.ruleText }))
        : [{ name: '', ruleText: '' }]
    );
    setCreateOpen(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const validTiers = customTiers.filter((t) => t.name.trim() && t.ruleText.trim());
      if (editingTournament) {
        await updateTournament(activeSportId, editingTournament.id, {
          name,
          startDate,
          endDate,
          totalRoundsPerDay: roundsPerDay,
          tiers: validTiers,
        });
      } else {
        const id = await createTournament(activeSportId, {
          name,
          startDate,
          endDate,
          totalRoundsPerDay: roundsPerDay,
          tiers: validTiers,
        });
        setSelectedId(id);
      }
      setCreateOpen(false);
    } finally {
      setBusy(false);
    }
  };

  const handleExportCsv = () => {
    if (!activeTournament) return;
    const safeCell = (val: string) => {
      const s = /^[=+\-@\t\r]/.test(val) ? `'${val}` : val;
      return `"${s.replace(/"/g, '""')}"`;
    };
    const header = 'playerId,playerName,currentTier,status';
    const rows = entries.map((e) => {
      const pName = playerMap.get(e.id)?.name ?? e.id;
      const tName = tierMap.get(e.currentTierId)?.name ?? e.currentTierId;
      return [safeCell(e.id), safeCell(pName), safeCell(tName), safeCell(e.status)].join(',');
    });
    const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeTournament.name.replace(/[^a-z0-9_-]/gi, '_')}_results.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading) return <Skeleton className="h-44 w-full" />;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-bold tracking-tight">Tournaments</h1>
        <Button onClick={openCreate}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          New Tournament
        </Button>
      </div>

      {tournaments.length === 0 ? (
        <StateView
          kind="empty"
          title="No tournaments yet"
          description={`Create a tournament with ${terminology.tierPlural.toLowerCase()} to get started.`}
          action={
            <Button onClick={openCreate}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Create Tournament
            </Button>
          }
        />
      ) : (
        <>
          {/* Tournaments horizontal swipeable cards (1 card per slide, active first) */}
          <div className="flex snap-x snap-mandatory gap-3 overflow-x-auto pb-2">
            {sortedTournaments.map((t) => {
              const chip = tournamentStatusToChip(t.status);
              const isSelected = t.id === selectedId;
              return (
                <Card
                  key={t.id}
                  className={`min-w-full shrink-0 snap-center ${
                    isSelected ? 'border-2 border-[var(--sport-accent)]' : ''
                  }`}
                >
                  <CardHeader>
                    <button
                      type="button"
                      onClick={() => setSelectedId(t.id)}
                      className="min-w-0 text-left"
                    >
                      <div className="truncate text-base font-bold hover:underline">{t.name}</div>
                      <div className="text-xs text-[var(--text-muted)]">
                        {formatDateDDMMYYYY(t.startDate)} to {formatDateDDMMYYYY(t.endDate)} ·{' '}
                        {t.totalRoundsPerDay} {terminology.playUnitPlural} per player
                      </div>
                    </button>
                    <StatusChip status={chip.kind} label={chip.label} />
                  </CardHeader>
                  <CardContent className="flex flex-wrap gap-2">
                    {t.status === 'scheduled' ? (
                      <>
                        <Button
                          haptic
                          onClick={() =>
                            setTournamentStatus(activeSportId, t.id, 'live')
                          }
                        >
                          <Play className="h-4 w-4" aria-hidden="true" />
                          Go Live
                        </Button>
                        <Button variant="ghost" onClick={() => openEdit(t)}>
                          <Pencil className="h-4 w-4" aria-hidden="true" />
                          Edit
                        </Button>
                        <Button
                          variant="danger"
                          onClick={() =>
                            setTournamentStatus(activeSportId, t.id, 'cancelled')
                          }
                        >
                          <XCircle className="h-4 w-4" aria-hidden="true" />
                          Cancel
                        </Button>
                      </>
                    ) : null}
                    {t.status === 'live' ? (
                      <>
                        {onOpenLiveFloor ? (
                          <Button onClick={() => onOpenLiveFloor(t.id)}>Go to Floor</Button>
                        ) : null}
                        <Button
                          variant="secondary"
                          onClick={() => setEndConfirmTarget(t)}
                        >
                          <Square className="h-4 w-4" aria-hidden="true" />
                          End Tournament
                        </Button>
                      </>
                    ) : null}
                  </CardContent>
                </Card>
              );
            })}
          </div>

          {activeTournament ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-bold">{activeTournament.name} — Dashboard</h2>
                <div className="flex items-center gap-2 text-xs font-medium text-[var(--text-2)]">
                  <Calendar className="h-4 w-4" aria-hidden="true" />
                  <span>{formatDateDDMMYYYY(activeTournament.startDate)}</span>
                  <Button variant="secondary" onClick={() => setEnrollOpen(true)}>
                    <UserPlus className="h-4 w-4" aria-hidden="true" />
                    Enroll
                  </Button>
                  <Button variant="ghost" onClick={handleExportCsv} aria-label="Export CSV">
                    <Download className="h-4 w-4" aria-hidden="true" />
                    CSV
                  </Button>
                  {activeTournament.status === 'closed' ? (
                    <Button
                      variant="secondary"
                      onClick={() =>
                        generateTournamentReportPdf({
                          tournament: activeTournament,
                          tiers,
                          entries,
                          playerNames: new Map(
                            players.map((p) => [p.id, p.name])
                          ),
                        })
                      }
                    >
                      <FileText className="h-4 w-4" aria-hidden="true" />
                      Report
                    </Button>
                  ) : null}
                </div>
              </div>

              {sortedEntries.length === 0 ? (
                <Card>
                  <CardContent>
                    <p className="text-sm text-[var(--text-2)]">No players enrolled yet.</p>
                  </CardContent>
                </Card>
              ) : (
                <div className="space-y-3">
                  {sortedEntries.map((entry) => {
                    const p = playerMap.get(entry.id);
                    const tier = tierMap.get(entry.currentTierId);
                    const finished = entry.roundsUsedToday ?? 0;
                    const total = activeTournament.totalRoundsPerDay;
                    const left = Math.max(0, total - finished);
                    const passed = entry.passedCount ?? 0;
                    const failed = entry.failedCount ?? 0;
                    const totalAttempts = passed + failed;
                    const successRate =
                      totalAttempts > 0 ? Math.round((passed / totalAttempts) * 100) : 0;
                    const currentTierIdx = tiers.findIndex(
                      (t) => t.id === entry.currentTierId
                    );
                    const isFinished =
                      entry.status === 'completed' ||
                      entry.status === 'out_of_rounds_today' ||
                      left === 0;

                    return (
                      <Card key={entry.id}>
                        <CardContent className="space-y-4 pt-4">
                          {/* Top row: Name + Status + C X/Y */}
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="text-base font-bold text-[var(--text)]">
                                {p?.name ?? entry.id}
                              </span>
                              <StatusChip
                                status={isFinished ? 'done' : 'shooting'}
                                label={isFinished ? 'Completed' : 'In Progress'}
                              />
                            </div>
                            {!isFinished && tiers.length > 0 ? (
                              <span className="rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-2.5 py-1 text-xs font-bold text-[var(--text)]">
                                C {Math.max(1, currentTierIdx + 1)} / {tiers.length}
                              </span>
                            ) : null}
                          </div>

                          {/* 4-column Stats Row */}
                          <div className="grid grid-cols-4 divide-x divide-[var(--border)] text-center">
                            <div className="px-1">
                              <div className="text-base font-bold text-[var(--text)]">
                                {finished} / {total}
                              </div>
                              <div className="text-[11px] text-[var(--text-2)]">Rounds</div>
                            </div>
                            <div className="px-1">
                              <div className="text-base font-bold text-[var(--text)]">
                                {passed} / {tiers.length}
                              </div>
                              <div className="text-[11px] text-[var(--text-2)]">Challenges</div>
                            </div>
                            <div className="px-1">
                              <div className="text-base font-bold text-[var(--text)]">
                                {failed}
                              </div>
                              <div className="text-[11px] text-[var(--text-2)]">Failed</div>
                            </div>
                            <div className="px-1">
                              <div className="text-base font-bold text-[var(--text)]">
                                {successRate}%
                              </div>
                              <div className="text-[11px] text-[var(--text-2)]">Success Rate</div>
                            </div>
                          </div>

                          {/* Challenge Stepper Timeline */}
                          {tiers.length > 0 ? (
                            <div className="flex items-center justify-between gap-1 overflow-x-auto py-1">
                              {tiers.map((t, idx) => {
                                const isPassed =
                                  isFinished ||
                                  (currentTierIdx >= 0 && idx < currentTierIdx);
                                const isActive =
                                  !isFinished && idx === currentTierIdx;
                                return (
                                  <div
                                    key={t.id}
                                    className="flex min-w-0 flex-1 items-center"
                                  >
                                    <div className="flex flex-col items-center gap-1">
                                      <span
                                        className={`inline-flex h-7 w-7 items-center justify-center rounded-full ${
                                          isPassed
                                            ? 'bg-[var(--status-done-border)] text-white'
                                            : isActive
                                              ? 'bg-[var(--primary)] text-white'
                                              : 'bg-[var(--surface-2)] text-[var(--text-muted)]'
                                        }`}
                                      >
                                        {isPassed ? (
                                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                        ) : isActive ? (
                                          <Play className="h-3.5 w-3.5" aria-hidden="true" />
                                        ) : (
                                          <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                                        )}
                                      </span>
                                      <span className="text-[11px] font-semibold text-[var(--text-2)]">
                                        C{idx + 1}
                                      </span>
                                    </div>
                                    {idx < tiers.length - 1 ? (
                                      <div
                                        className={`mx-1 h-0.5 flex-1 ${
                                          isPassed
                                            ? 'bg-[var(--status-done-border)]'
                                            : 'bg-[var(--border)]'
                                        }`}
                                      />
                                    ) : null}
                                  </div>
                                );
                              })}
                            </div>
                          ) : null}

                          {/* Bottom Banner */}
                          {isFinished ? (
                            <div className="flex items-center justify-center gap-2 rounded-xl border border-[var(--status-done-border)] bg-[var(--status-done-bg)] px-3 py-2.5 text-xs font-semibold text-[var(--status-done-fg)]">
                              <Trophy className="h-4 w-4 shrink-0" aria-hidden="true" />
                              <span>All challenges completed!</span>
                            </div>
                          ) : tier ? (
                            <div className="flex items-start gap-2 rounded-xl border border-[var(--status-shooting-border)] bg-[var(--status-shooting-bg)] px-3 py-2.5 text-xs text-[var(--status-shooting-fg)]">
                              <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                              <div className="min-w-0">
                                <div className="font-bold">
                                  Current Challenge: {tier.name}
                                </div>
                                <div className="opacity-90">Rule: {tier.ruleText}</div>
                              </div>
                            </div>
                          ) : null}
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
              )}
            </div>
          ) : null}
        </>
      )}

      {/* Create / Edit Tournament Sheet */}
      <BottomSheet
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={editingTournament ? 'Edit Tournament' : 'Create Tournament'}
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="mb-1 block text-sm font-medium" htmlFor="t-name">
              Tournament name
            </label>
            <input
              id="t-name"
              type="text"
              required
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="min-h-12 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-sm font-medium" htmlFor="t-start">
                Start date
              </label>
              <input
                id="t-start"
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="min-h-12 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium" htmlFor="t-end">
                End date
              </label>
              <input
                id="t-end"
                type="date"
                required
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="min-h-12 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium" htmlFor="t-rounds">
              {terminology.playUnitPlural} per player
            </label>
            <input
              id="t-rounds"
              type="number"
              min={1}
              max={100}
              required
              value={roundsPerDay}
              onChange={(e) => setRoundsPerDay(Number(e.target.value))}
              className="min-h-12 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">{terminology.tierPlural}</span>
              <Button
                variant="secondary"
                disabled={customTiers.length >= roundsPerDay}
                onClick={() =>
                  setCustomTiers((prev) => [...prev, { name: '', ruleText: '' }])
                }
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Add {terminology.tierLabel}
              </Button>
            </div>
            <div className="max-h-52 space-y-2 overflow-y-auto">
              {customTiers.map((tier, idx) => (
                <div
                  key={idx}
                  className="space-y-2 rounded-xl border border-[var(--border)] p-2.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[var(--text-muted)]">
                      {terminology.tierLabel} {idx + 1}
                    </span>
                    {customTiers.length > 1 ? (
                      <button
                        type="button"
                        onClick={() =>
                          setCustomTiers((prev) => prev.filter((_, i) => i !== idx))
                        }
                        aria-label={`Remove ${terminology.tierLabel} ${idx + 1}`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--status-rejected-fg)] hover:bg-[var(--status-rejected-bg)]"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    ) : null}
                  </div>
                  <input
                    type="text"
                    required
                    maxLength={60}
                    value={tier.name}
                    onChange={(e) =>
                      setCustomTiers((prev) =>
                        prev.map((t, i) => (i === idx ? { ...t, name: e.target.value } : t))
                      )
                    }
                    placeholder="Name"
                    className="min-h-10 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 text-sm"
                  />
                  <input
                    type="text"
                    required
                    maxLength={240}
                    value={tier.ruleText}
                    onChange={(e) =>
                      setCustomTiers((prev) =>
                        prev.map((t, i) =>
                          i === idx ? { ...t, ruleText: e.target.value } : t
                        )
                      )
                    }
                    placeholder="Rule"
                    className="min-h-10 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 text-sm"
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" haptic disabled={busy}>
              {editingTournament ? 'Save Changes' : 'Create'}
            </Button>
          </div>
        </form>
      </BottomSheet>

      {/* Enroll Player Sheet */}
      <BottomSheet
        open={enrollOpen}
        onClose={() => setEnrollOpen(false)}
        title="Enroll Player"
      >
        <div className="max-h-72 divide-y divide-[var(--border)] overflow-y-auto">
          {players.map((p) => {
            const enrolled = enrolledIds.has(p.id);
            return (
              <div key={p.id} className="flex items-center justify-between py-2.5">
                <span className="font-medium">{p.name}</span>
                {enrolled ? (
                  <StatusChip status="done" label="Enrolled" />
                ) : (
                  <Button
                    haptic
                    onClick={async () => {
                      if (!activeTournament) return;
                      await enrollPlayerInTournament(
                        activeSportId,
                        activeTournament.id,
                        p.id
                      );
                    }}
                  >
                    Enroll
                  </Button>
                )}
              </div>
            );
          })}
        </div>
      </BottomSheet>

      {/* End Tournament Confirmation */}
      <BottomSheet
        open={Boolean(endConfirmTarget)}
        onClose={() => setEndConfirmTarget(null)}
        title="End Tournament?"
      >
        <p className="text-sm text-[var(--text-muted)]">
          Are you sure you want to end <strong>{endConfirmTarget?.name}</strong>? This will
          close the tournament for all players.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setEndConfirmTarget(null)}>
            Cancel
          </Button>
          <Button
            variant="danger"
            onClick={async () => {
              if (!endConfirmTarget) return;
              await setTournamentStatus(activeSportId, endConfirmTarget.id, 'closed');
              setEndConfirmTarget(null);
            }}
          >
            End Tournament
          </Button>
        </div>
      </BottomSheet>
    </div>
  );
}
