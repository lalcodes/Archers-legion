import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import {
  Plus,
  Play,
  Square,
  Pencil,
  Trash2,
  Check,
  XCircle,
  Lock,
  Trophy,
  Info,
  Calendar,
  Minus,
  FileText,
  Eye,
  Search,
} from 'lucide-react';
import {
  formatDateDDMMYYYY,
  TournamentEntryRecord,
  TournamentAttemptRecord,
  TournamentRecord,
  TournamentStatus,
  TournamentTier,
  TournamentState,
  calculateTournamentAttemptCounts,
  calculateTournamentPassedChallengeCount,
  evaluateTournamentAttempts,
  getTournamentDateKey,
} from '@archers-legion/shared';
import { useSportProfile } from '../../modules/SportProfileContext';
import {
  createTournament,
  getTournamentTiers,
  setTournamentStatus,
  subscribeTournamentEntries,
  subscribeTournamentAttempts,
  subscribeTournaments,
  subscribeTournamentTiers,
  updateTournament,
} from '../../repositories/tournamentsRepository';
import { Card, CardContent, CardHeader } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { StatusChip, type StatusKind } from '../../components/ui/StatusChip';
import { BottomSheet } from '../../components/ui/BottomSheet';
import { CenteredDialog } from '../../components/ui/CenteredDialog';
import { CancelFormButton, ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { Skeleton, StateView } from '../../components/ui/StateView';
import { useTransientFeedback } from '../../components/ui/useTransientFeedback';
import { toSentenceCase } from '@archers-legion/shared';
import { generateTournamentReportPdf } from '../../lib/tournamentReportPdf';

function sanitizePointsInput(value: string): string {
  if (value.includes('-')) return '0';
  const sanitized = value.replace(/[^\d.]/g, '');
  const decimalIndex = sanitized.indexOf('.');
  let whole = decimalIndex < 0 ? sanitized : sanitized.slice(0, decimalIndex);
  const fraction = decimalIndex < 0
    ? ''
    : sanitized.slice(decimalIndex + 1).replace(/\./g, '').slice(0, 2);
  whole = whole.replace(/^0+(?=\d)/, '');
  if (!whole && !fraction && decimalIndex < 0) return '';
  return `${whole}${decimalIndex >= 0 ? `.${fraction}` : ''}`;
}

function formatPointsInput(value: number): string {
  const normalized = Number.isFinite(value) && value !== 0 ? Number(value.toFixed(2)) : 0;
  return String(Object.is(normalized, -0) ? 0 : normalized);
}

function stepPoints(value: string, delta: number): string {
  const cents = Math.max(0, Math.round((Number(value) || 0) * 100) + delta * 100);
  const whole = Math.floor(cents / 100);
  const fraction = String(cents % 100).padStart(2, '0').replace(/0+$/, '');
  return `${whole}${fraction ? `.${fraction}` : ''}`;
}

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
  const [attemptsByPlayer, setAttemptsByPlayer] = useState<Record<string, TournamentAttemptRecord[]>>({});
  const [attemptsLoadedByPlayer, setAttemptsLoadedByPlayer] = useState<Record<string, boolean>>({});
  const [todayKey, setTodayKey] = useState(() => getTournamentDateKey());
  const [players, setPlayers] = useState<Array<{ id: string; name: string }>>([]);
  const [loading, setLoading] = useState(true);
  const cardsRef = useRef<HTMLDivElement | null>(null);
  const editLoadId = useRef(0);
  const [cardIndex, setCardIndex] = useState(0);
  const [searchText, setSearchText] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const dateInputRef = useRef<HTMLInputElement | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [editingTournament, setEditingTournament] = useState<TournamentRecord | null>(null);
  const [endConfirmTarget, setEndConfirmTarget] = useState<TournamentRecord | null>(null);
  const [goLiveTarget, setGoLiveTarget] = useState<TournamentRecord | null>(null);
  const [cancelTarget, setCancelTarget] = useState<TournamentRecord | null>(null);
  const [viewTournament, setViewTournament] = useState<TournamentRecord | null>(null);
  const [viewTiers, setViewTiers] = useState<TournamentTier[]>([]);
  const [viewTiersLoading, setViewTiersLoading] = useState(false);
  const [name, setName] = useState('');
  const [eventDate, setEventDate] = useState(() => getTournamentDateKey());
  const [roundsPerDay, setRoundsPerDay] = useState(String(defaults.tournamentRoundsPerDay));
  const [formError, setFormError] = useTransientFeedback<string>();
  const [customTiers, setCustomTiers] = useState<
    Array<{ id?: string; name: string; ruleText: string; points: string }>
  >([{ name: '', ruleText: '', points: '0' }]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const refreshToday = () => setTodayKey(getTournamentDateKey());
    const interval = window.setInterval(refreshToday, 60_000);
    window.addEventListener('focus', refreshToday);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', refreshToday);
    };
  }, []);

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
    return () => unsub();
  }, [activeSportId]);

  useEffect(() => {
    void import('../../repositories/checkinRepository').then(({ listPlayers }) =>
      listPlayers(activeSportId).then((items) => setPlayers(items.map(({ id, name }) => ({ id, name }))))
    );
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

  const entryIdsKey = JSON.stringify(entries.map((entry) => entry.id).sort());
  useEffect(() => {
    setAttemptsByPlayer({});
    setAttemptsLoadedByPlayer({});
    if (!selectedId || entries.length === 0) return;
    let active = true;
    const entryIds = JSON.parse(entryIdsKey) as string[];
    const unsubscribers = entryIds.map((playerId) => subscribeTournamentAttempts(
      activeSportId,
      selectedId,
      playerId,
      (attempts) => {
        if (!active) return;
        setAttemptsByPlayer((previous) => ({ ...previous, [playerId]: attempts }));
        setAttemptsLoadedByPlayer((previous) => ({ ...previous, [playerId]: true }));
      },
      () => {
        if (active) setAttemptsLoadedByPlayer((previous) => ({ ...previous, [playerId]: true }));
      }
    ));
    return () => {
      active = false;
      unsubscribers.forEach((unsubscribe) => unsubscribe());
    };
  }, [activeSportId, selectedId, entryIdsKey]);

  useEffect(() => {
    if (!viewTournament) {
      setViewTiers([]);
      setViewTiersLoading(false);
      return;
    }

    setViewTiers([]);
    setViewTiersLoading(true);
    return subscribeTournamentTiers(activeSportId, viewTournament.id, (items) => {
      setViewTiers(items);
      setViewTiersLoading(false);
    });
  }, [activeSportId, viewTournament?.id]);

  const activeTournament = useMemo(
    () => tournaments.find((t) => t.id === selectedId) ?? null,
    [tournaments, selectedId]
  );

  const sortedTournaments = useMemo(() => {
    const query = searchText.trim().toLowerCase();
    return [...tournaments].filter((tournament) => {
      if (dateFilter && tournament.date !== dateFilter) return false;
      return !query
        || tournament.name.toLowerCase().includes(query)
        || formatDateDDMMYYYY(tournament.date).toLowerCase().includes(query);
    }).sort((a, b) => {
      const millis = (value: unknown) =>
        typeof (value as { toMillis?: () => number } | undefined)?.toMillis === 'function'
          ? (value as { toMillis: () => number }).toMillis()
          : 0;
      return millis(b.createdAt) - millis(a.createdAt) || b.id.localeCompare(a.id);
    });
  }, [tournaments, searchText, dateFilter]);

  useEffect(() => {
    setCardIndex(0);
    if (cardsRef.current) cardsRef.current.scrollLeft = 0;
  }, [sortedTournaments.map((t) => t.id).join('|')]);

  const tierMap = useMemo(() => new Map(tiers.map((t) => [t.id, t])), [tiers]);
  const attemptCountsByPlayer = useMemo(() => new Map(entries.map((entry) => [
    entry.id,
    calculateTournamentAttemptCounts(
      (attemptsByPlayer[entry.id] ?? []).filter((attempt) => attempt.rejected === false)
    ),
  ])), [entries, attemptsByPlayer]);
  const passedChallengesByPlayer = useMemo(() => new Map(entries.map((entry) => [
    entry.id,
    calculateTournamentPassedChallengeCount(
      (attemptsByPlayer[entry.id] ?? []).filter((attempt) => attempt.rejected === false)
    ),
  ])), [entries, attemptsByPlayer]);
  const todayStatesByPlayer = useMemo(() => {
    if (!activeTournament || tiers.length === 0) return new Map<string, TournamentState>();
    const orderedTiers = tiers.map(({ id, orderIndex }) => ({ id, orderIndex }));
    return new Map(entries.flatMap((entry) => {
      if (!attemptsLoadedByPlayer[entry.id]) return [];
      const attempts = (attemptsByPlayer[entry.id] ?? [])
        .filter((attempt) => attempt.rejected === false)
        .map(({ tierId, date, result }) => ({ tierId, date, result }));
      const evaluation = evaluateTournamentAttempts(
        orderedTiers,
        activeTournament.totalRoundsPerDay,
        todayKey,
        attempts
      );
      return evaluation.valid ? [[entry.id, evaluation.state] as const] : [];
    }));
  }, [activeTournament, tiers, entries, attemptsLoadedByPlayer, attemptsByPlayer, todayKey]);
  const attemptsReadyForReport = entries.every((entry) => attemptsLoadedByPlayer[entry.id]);
  const maximumPoints = customTiers.reduce((sum, tier) => sum + Math.max(0, Number(tier.points) || 0), 0);
  const playerMap = useMemo(() => new Map(players.map((player) => [player.id, player])), [players]);

  const sortedEntries = useMemo(() => {
    const rank = (e: TournamentEntryRecord) => {
      const state = todayStatesByPlayer.get(e.id);
      const status = state?.status ?? e.status;
      const staged = state?.staged ?? e.staged;
      return status === 'completed' || status === 'out_of_rounds_today' ? 2 : staged ? 0 : 1;
    };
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
  }, [entries, playerMap, todayStatesByPlayer]);

  const openCreate = () => {
    editLoadId.current += 1;
    setBusy(false);
    setEditingTournament(null);
    setName('');
    setEventDate(getTournamentDateKey());
    setRoundsPerDay(String(defaults.tournamentRoundsPerDay));
    setFormError(null);
    setCustomTiers([{ name: '', ruleText: '', points: '0' }]);
    setCreateOpen(true);
  };

  const openEdit = async (t: TournamentRecord) => {
    const requestId = ++editLoadId.current;
    setBusy(true);
    setFormError(null);
    try {
      const tournamentTiers = await getTournamentTiers(activeSportId, t.id);
      if (requestId !== editLoadId.current) return;

    setEditingTournament(t);
    setSelectedId(t.id);
    setName(t.name);
    setEventDate(t.date);
    setRoundsPerDay(String(t.totalRoundsPerDay));
    setCustomTiers(
      tournamentTiers.length > 0
        ? tournamentTiers.map((tr) => ({ id: tr.id, name: tr.name, ruleText: tr.ruleText, points: formatPointsInput(Math.max(0, tr.points ?? 0)) }))
        : [{ name: '', ruleText: '', points: '0' }]
    );
    setCreateOpen(true);
    } catch (err) {
      if (requestId === editLoadId.current) {
        setFormError(err instanceof Error ? err.message : 'Could not load tournament details.');
      }
    } finally {
      if (requestId === editLoadId.current) setBusy(false);
    }
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const cleanName = name.trim();
    if (tournaments.some((item) => item.id !== editingTournament?.id && item.name.trim().toLocaleLowerCase() === cleanName.toLocaleLowerCase())) {
      setFormError('A tournament with this name already exists. Choose a unique name.');
      return;
    }
    const parsedRounds = Number(roundsPerDay);
    if (!roundsPerDay.trim() || !Number.isInteger(parsedRounds) || parsedRounds < 1 || parsedRounds > 100) {
      setFormError('Enter a valid number of rounds per player (1–100).');
      return;
    }
    const validTiers = customTiers.filter((t) => t.name.trim() && t.ruleText.trim()).map((tier) => ({ ...tier, points: Number.isFinite(Number(tier.points)) && Number(tier.points) > 0 ? Number(Number(tier.points).toFixed(2)) : 0, name: toSentenceCase(tier.name), ruleText: toSentenceCase(tier.ruleText) }));
    if (validTiers.length === 0) {
      setFormError('Add at least one complete challenge before saving.');
      return;
    }
    if (validTiers.length > parsedRounds) {
      setFormError('The number of challenges cannot exceed rounds per player.');
      return;
    }
    setBusy(true);
    try {
      if (editingTournament) {
        await updateTournament(activeSportId, editingTournament.id, {
          name: cleanName,
          date: eventDate,
          totalRoundsPerDay: parsedRounds,
          tiers: validTiers,
        });
      } else {
        const id = await createTournament(activeSportId, {
          name: cleanName,
          date: eventDate,
          totalRoundsPerDay: parsedRounds,
          tiers: validTiers,
        });
        setSelectedId(id);
      }
      setCreateOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not save the tournament.');
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <Skeleton className="h-44 w-full" />;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-bold tracking-tight">Tournaments</h1>
        <Button onClick={openCreate} className="h-11 w-11 rounded-full p-0" aria-label="New Tournament" title="New Tournament">
          <Plus className="h-4 w-4" aria-hidden="true" />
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
          <div className="space-y-3">
            <div className="flex min-w-0 items-center gap-2">
              <label className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
                <input
                  type="search"
                  value={searchText}
                  onChange={(event) => setSearchText(event.target.value)}
                  placeholder="Search tournaments..."
                  aria-label="Search tournaments"
                  className="min-h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] pr-3 pl-9 text-sm"
                />
              </label>
              <div className="relative shrink-0">
                <input
                  ref={dateInputRef}
                  type="date"
                  value={dateFilter}
                  onChange={(event) => setDateFilter(event.target.value)}
                  aria-label="Filter tournaments by date"
                  className="sr-only"
                />
                <Button
                  variant={dateFilter ? 'primary' : 'secondary'}
                  className="h-11 w-11 rounded-full border border-[var(--border-strong)] p-0"
                  aria-label={dateFilter ? `Filter date ${formatDateDDMMYYYY(dateFilter)}` : 'Filter tournaments by date'}
                  title="Filter by date"
                  onClick={() => {
                    const input = dateInputRef.current;
                    if (input && typeof input.showPicker === 'function') input.showPicker();
                    else input?.click();
                  }}
                >
                  <Calendar className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
              {dateFilter ? <Button variant="ghost" onClick={() => setDateFilter('')}>Clear</Button> : null}
            </div>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold tracking-tight">Tournament Cards</h2>
              <span className="text-xs text-[var(--text-muted)]">
                {sortedTournaments.length > 0 ? `${Math.min(cardIndex + 1, sortedTournaments.length)}/${sortedTournaments.length}` : '0'}{' '}
                {sortedTournaments.length === 1 ? 'tournament' : 'tournaments'}
              </span>
            </div>
            <p className="text-xs text-[var(--text-muted)]">Swipe through to select cards.</p>
          </div>
          <div
            ref={cardsRef}
            onScroll={(event) => {
              const stride = event.currentTarget.clientWidth + 12;
              if (stride > 0) setCardIndex(Math.round(event.currentTarget.scrollLeft / stride));
            }}
            className="flex snap-x snap-mandatory gap-3 overflow-x-auto pb-2"
          >
            {sortedTournaments.map((t) => {
              const chip = tournamentStatusToChip(t.status);
              const isSelected = t.id === selectedId;
              return (
                <Card
                  key={t.id}
                  className={`w-full min-w-0 shrink-0 snap-center ${
                    isSelected ? 'border-2 border-[var(--sport-accent)]' : ''
                  }`}
                >
                  <CardHeader className="min-w-0 gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedId(t.id)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="truncate text-base font-bold hover:underline">{t.name}</div>
                      <div className="text-xs text-[var(--text-muted)]">
                        {formatDateDDMMYYYY(t.date)} ·{' '}
                        {t.totalRoundsPerDay} {terminology.playUnitPlural} per player
                      </div>
                    </button>
                    <StatusChip status={chip.kind} label={chip.label} />
                  </CardHeader>
                  <CardContent className="flex w-full flex-nowrap items-center justify-center gap-1 sm:gap-2">
                    {t.status === 'scheduled' ? (
                      <>
                        <Button className="min-w-0 flex-1 basis-0 gap-0.5 whitespace-nowrap rounded-full px-0.5 text-[11px] shadow-sm sm:gap-1.5 sm:px-3 sm:text-xs" haptic onClick={() => setGoLiveTarget(t)}>
                          <Play className="h-3 w-3 shrink-0 sm:h-4 sm:w-4" aria-hidden="true" />
                          Go Live
                        </Button>
                        <Button className="min-w-0 flex-1 basis-0 gap-0.5 whitespace-nowrap px-0 text-[11px] sm:gap-1.5 sm:px-2 sm:text-xs" variant="ghost" onClick={() => openEdit(t)}>
                          <Pencil className="h-3 w-3 shrink-0 sm:h-4 sm:w-4" aria-hidden="true" />
                          Edit
                        </Button>
                        <Button className="min-w-0 flex-1 basis-0 gap-0.5 whitespace-nowrap px-0 text-[11px] sm:gap-1.5 sm:px-2 sm:text-xs" variant="ghost" aria-label={`View ${t.name}`} title="View tournament" onClick={() => setViewTournament(t)}>
                          <Eye className="h-3 w-3 shrink-0 sm:h-4 sm:w-4" aria-hidden="true" />
                          View
                        </Button>
                        <Button className="min-w-0 flex-1 basis-0 gap-0.5 whitespace-nowrap px-0 text-[11px] text-[var(--status-rejected-fg)] hover:bg-[var(--status-rejected-bg)] sm:gap-1.5 sm:px-2 sm:text-xs"
                          variant="ghost"
                          onClick={() => setCancelTarget(t)}
                        >
                          <XCircle className="h-3 w-3 shrink-0 sm:h-4 sm:w-4" aria-hidden="true" />
                          Cancel
                        </Button>
                      </>
                    ) : null}
                    {t.status === 'live' ? (
                      <>
                        <Button className="min-w-0 flex-1 basis-0 gap-0.5 whitespace-nowrap rounded-full px-0 text-[11px] shadow-sm sm:gap-1.5 sm:px-2 sm:text-xs" onClick={() => onOpenLiveFloor?.(t.id)}>
                          <Play className="h-3 w-3 shrink-0 sm:h-4 sm:w-4" aria-hidden="true" />
                          Go to Floor
                        </Button>
                        <Button className="min-w-0 flex-1 basis-0 gap-0.5 whitespace-nowrap px-0 text-[11px] text-[var(--status-rejected-fg)] hover:bg-[var(--status-rejected-bg)] sm:gap-1.5 sm:px-2 sm:text-xs"
                          variant="ghost"
                          onClick={() => setEndConfirmTarget(t)}
                        >
                          <Square className="h-3 w-3 shrink-0 sm:h-4 sm:w-4" aria-hidden="true" />
                          End Tournament
                        </Button>
                        <Button className="min-w-0 flex-1 basis-0 gap-0.5 whitespace-nowrap px-0 text-[11px] sm:gap-1.5 sm:px-2 sm:text-xs" variant="ghost" aria-label={`View ${t.name}`} title="View tournament" onClick={() => setViewTournament(t)}>
                          <Eye className="h-3 w-3 shrink-0 sm:h-4 sm:w-4" aria-hidden="true" />
                          View
                        </Button>
                      </>
                    ) : null}
                    {t.status !== 'scheduled' && t.status !== 'live' ? (
                      <Button className="min-w-0 flex-1 basis-0 gap-0.5 whitespace-nowrap px-0 text-[11px] sm:gap-1.5 sm:px-2 sm:text-xs" variant="ghost" aria-label={`View ${t.name}`} title="View tournament" onClick={() => setViewTournament(t)}>
                        <Eye className="h-3 w-3 shrink-0 sm:h-4 sm:w-4" aria-hidden="true" />
                        View
                      </Button>
                    ) : null}
                  </CardContent>
                </Card>
              );
            })}
          </div>
          {sortedTournaments.length === 0 ? (
            <p className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 text-sm text-[var(--text-muted)]">
              No tournaments match your search or date filter.
            </p>
          ) : null}

          {activeTournament ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-bold">{activeTournament.name} — Dashboard</h2>
                <div className="flex items-center gap-2 text-xs font-medium text-[var(--text-2)]">
                  <Calendar className="h-4 w-4" aria-hidden="true" />
                  <span>{formatDateDDMMYYYY(activeTournament.date)}</span>
                  {activeTournament.status === 'closed' ? <Button variant="secondary" disabled={!attemptsReadyForReport} onClick={() => void generateTournamentReportPdf({ tournament: activeTournament, tiers, entries: entries.map((entry) => ({ ...entry, ...attemptCountsByPlayer.get(entry.id) })), playerNames: new Map(players.map((p) => [p.id, p.name])) })}><FileText className="h-4 w-4" aria-hidden="true" />{attemptsReadyForReport ? 'Report' : 'Loading…'}</Button> : null}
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
                    const todayState = todayStatesByPlayer.get(entry.id);
                    const currentTierId = todayState?.currentTierId ?? entry.currentTierId;
                    const tier = tierMap.get(currentTierId);
                    const finished = todayState?.roundsUsedToday ?? entry.roundsUsedToday ?? 0;
                    const total = activeTournament.totalRoundsPerDay;
                    const left = Math.max(0, total - finished);
                    const attemptCounts = attemptCountsByPlayer.get(entry.id);
                    const passedAttempts = attemptCounts?.passedCount ?? entry.passedCount ?? 0;
                    const failed = attemptCounts?.failedCount ?? entry.failedCount ?? 0;
                    const totalAttempts = passedAttempts + failed;
                    const successRate =
                      totalAttempts > 0 ? Math.round((passedAttempts / totalAttempts) * 100) : 0;
                    const currentTierIdx = tiers.findIndex(
                      (t) => t.id === currentTierId
                    );
                    const statusToday = todayState?.status ?? entry.status;
                    const passedChallenges = attemptsLoadedByPlayer[entry.id]
                      ? passedChallengesByPlayer.get(entry.id) ?? 0
                      : Math.min(tiers.length, Math.max(0, currentTierIdx) + (statusToday === 'completed' ? 1 : 0));
                    const isCompleted = statusToday === 'completed';
                    const roundsExhausted = !isCompleted && (statusToday === 'out_of_rounds_today' || left === 0);
                    const isFinished = isCompleted || roundsExhausted;

                    return (
                      <Card key={entry.id}>
                        <CardContent className="space-y-4 pt-4">
                          <div className="flex min-w-0 items-center justify-between gap-2">
                            <span className="min-w-0 truncate text-base font-bold text-[var(--text)]">
                              {p?.name ?? entry.id}
                            </span>
                            <StatusChip
                              status={isCompleted ? 'done' : 'waiting'}
                              label={isCompleted ? 'Completed' : roundsExhausted ? 'Out of rounds today' : activeTournament.status === 'closed' ? 'Unfinished' : 'In Progress'}
                            />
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
                                {passedChallenges} / {tiers.length}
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
                            <div className={`challenge-checkpoint-viewport py-1 ${tiers.length > 5 ? 'challenge-checkpoint-viewport--five-mobile' : ''}`}>
                              <div
                                className={`challenge-checkpoint-track ${tiers.length > 5 ? 'challenge-checkpoint-track--five-mobile' : ''}`}
                                style={{
                                  width: tiers.length > 5 ? `${tiers.length * 20}%` : '100%',
                                  gridTemplateColumns: `repeat(${tiers.length}, minmax(0, 1fr))`,
                                  '--checkpoint-center': '10px',
                                  '--checkpoint-inset': `${50 / tiers.length}%`,
                                } as CSSProperties}
                              >
                                {tiers.map((t, idx) => {
                                const isPassed =
                                  isCompleted ||
                                  (currentTierIdx >= 0 && idx < currentTierIdx);
                                const isActive =
                                  !isFinished && idx === currentTierIdx;
                                return (
                                  <div key={t.id} className="challenge-checkpoint snap-start gap-1">
                                      <span className={`relative z-10 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full ring-2 ring-[var(--card)] ${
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
                                );
                                })}
                              </div>
                            </div>
                          ) : null}

                          {/* Bottom Banner */}
                          {isCompleted ? (
                            <div className="flex items-center justify-center gap-2 px-3 py-2.5 text-xs font-semibold text-[var(--status-done-fg)]">
                              <Trophy className="h-4 w-4 shrink-0" aria-hidden="true" />
                              <span>All challenges completed!</span>
                            </div>
                          ) : roundsExhausted ? (
                            <div className="rounded-xl border border-[var(--status-waiting-border)] bg-[var(--status-waiting-bg)] px-3 py-2.5 text-center text-xs font-semibold text-[var(--status-waiting-fg)]">
                              Out of rounds today. The current challenge is not completed.
                            </div>
                          ) : tier ? (
                            <div className="flex items-start gap-2 rounded-xl border border-[var(--status-shooting-border)] bg-[var(--status-shooting-bg)] px-3 py-2.5 text-xs text-[var(--status-shooting-fg)]">
                              <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                              <div className="min-w-0">
                                <div className="font-bold">
                                  Current Challenge: {toSentenceCase(tier.name)}
                                </div>
                                <div className="opacity-90">Rule: {toSentenceCase(tier.ruleText)}</div>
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
        onClose={() => { editLoadId.current += 1; setCreateOpen(false); }}
        title={editingTournament ? 'Edit Tournament' : 'Create Tournament'}
        centered
        actions={(
          <div className="flex flex-wrap justify-center gap-2">
            <CancelFormButton className="min-w-28 rounded-full px-4" onDiscard={() => { editLoadId.current += 1; setCreateOpen(false); }} />
            <Button className="min-w-28 rounded-full px-4" type="submit" form="tournament-form" haptic disabled={busy}>
              {editingTournament ? 'Save Changes' : 'Create'}
            </Button>
          </div>
        )}
      >
        <form id="tournament-form" onSubmit={handleSave} className="space-y-4">
          {formError ? <div role="alert" className="rounded-xl border border-[var(--status-rejected-border)] bg-[var(--status-rejected-bg)] px-3 py-2 text-sm text-[var(--status-rejected-fg)]">{formError}</div> : null}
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
          <div>
            <label className="mb-1 block text-sm font-medium" htmlFor="t-date">Date</label>
            <input id="t-date" type="date" required value={eventDate} onChange={(e) => setEventDate(e.target.value)} className="min-h-12 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3" />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium" htmlFor="t-rounds">
              {terminology.playUnitPlural} per player
            </label>
            <div className="flex items-center gap-2">
              <Button type="button" variant="secondary" className="h-11 w-11 shrink-0 rounded-full p-0" aria-label="Decrease rounds per player" title="Decrease" onClick={() => setRoundsPerDay((value) => String(Math.max(1, (Number(value) || 1) - 1)))}><Minus className="h-4 w-4" aria-hidden="true" /></Button>
              <input id="t-rounds" type="text" inputMode="numeric" value={roundsPerDay} onChange={(event) => { const digits = event.target.value.replace(/\D/g, ''); setRoundsPerDay(digits ? String(Number(digits)) : ''); }} className="min-h-11 min-w-0 flex-1 rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3" />
              <Button type="button" variant="secondary" className="h-11 w-11 shrink-0 rounded-full p-0" aria-label="Increase rounds per player" title="Increase" onClick={() => setRoundsPerDay((value) => String(Math.min(100, (Number(value) || 0) + 1)))}><Plus className="h-4 w-4" aria-hidden="true" /></Button>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">{terminology.tierPlural} ({customTiers.length}) · Total points: {formatPointsInput(maximumPoints)}</span>
              <Button
                variant="secondary"
                disabled={customTiers.length >= (Number(roundsPerDay) || 1)}
                onClick={() =>
                  setCustomTiers((prev) => [...prev, { name: '', ruleText: '', points: '0' }])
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
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[var(--text-muted)]" htmlFor={`tier-points-${idx}`}>
                      Points (minimum 0)
                    </label>
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        variant="secondary"
                        className="h-11 w-11 shrink-0 p-0"
                        disabled={(Number(tier.points) || 0) <= 0}
                        aria-label={`Decrease points for ${terminology.tierLabel} ${idx + 1}`}
                        title="Decrease points by 1 (minimum 0)"
                        onClick={() => setCustomTiers((prev) => prev.map((t, i) => i === idx ? { ...t, points: stepPoints(t.points, -1) } : t))}
                      >
                        <Minus className="h-4 w-4" aria-hidden="true" />
                      </Button>
                      <input
                        id={`tier-points-${idx}`}
                        type="text"
                        inputMode="decimal"
                        value={tier.points}
                        onChange={(event) => setCustomTiers((prev) => prev.map((t, i) => i === idx ? { ...t, points: sanitizePointsInput(event.target.value) } : t))}
                        onBlur={() => setCustomTiers((prev) => prev.map((t, i) => i === idx ? { ...t, points: formatPointsInput(Number(t.points) || 0) } : t))}
                        aria-label={`Points for ${terminology.tierLabel} ${idx + 1}`}
                        placeholder="0"
                        className="min-h-11 min-w-0 flex-1 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 text-sm"
                      />
                      <Button
                        type="button"
                        variant="secondary"
                        className="h-11 w-11 shrink-0 p-0"
                        aria-label={`Increase points for ${terminology.tierLabel} ${idx + 1}`}
                        title="Increase points by 1"
                        onClick={() => setCustomTiers((prev) => prev.map((t, i) => i === idx ? { ...t, points: stepPoints(t.points, 1) } : t))}
                      >
                        <Plus className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

        </form>
      </BottomSheet>

      <ConfirmDialog
        open={Boolean(goLiveTarget)}
        title="Go live with this tournament?"
        message={`Going live locks the details for ${goLiveTarget?.name ?? 'this tournament'}. Tournament details cannot be edited after going live.`}
        confirmLabel="Go Live"
        dismissLabel="Keep scheduled"
        onClose={() => setGoLiveTarget(null)}
        onConfirm={async () => {
          if (!goLiveTarget) return;
          await setTournamentStatus(activeSportId, goLiveTarget.id, 'live');
          setGoLiveTarget(null);
        }}
      />

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title="Cancel tournament?"
        message={`Cancel ${cancelTarget?.name ?? 'this tournament'}? Players will no longer be able to participate.`}
        confirmLabel="Cancel tournament"
        dismissLabel="Keep tournament"
        onClose={() => setCancelTarget(null)}
        onConfirm={async () => {
          if (!cancelTarget) return;
          await setTournamentStatus(activeSportId, cancelTarget.id, 'cancelled');
          setCancelTarget(null);
        }}
      />

      <CenteredDialog
        open={Boolean(viewTournament)}
        onClose={() => setViewTournament(null)}
        title={viewTournament?.name ?? 'Tournament details'}
        actions={<div className="flex flex-wrap justify-center gap-2"><Button className="min-w-28 rounded-full px-4" variant="secondary" onClick={() => setViewTournament(null)}>Close</Button></div>}
      >
        {viewTournament ? (
          <div className="space-y-4 text-sm text-[var(--text-2)]">
            <div className="grid grid-cols-2 gap-3">
              <p><strong className="text-[var(--text)]">Date</strong><br />{formatDateDDMMYYYY(viewTournament.date)}</p>
              <p><strong className="text-[var(--text)]">Status</strong><br />{tournamentStatusToChip(viewTournament.status).label}</p>
              <p><strong className="text-[var(--text)]">{terminology.playUnitPlural} per player</strong><br />{viewTournament.totalRoundsPerDay}</p>
              <p><strong className="text-[var(--text)]">Total points</strong><br />{viewTiersLoading ? 'Loading…' : formatPointsInput(viewTiers.reduce((total, tier) => total + Math.max(0, tier.points), 0))}</p>
              <p className="col-span-2"><strong className="text-[var(--text)]">Time</strong><br />{viewTournament.date} · {viewTournament.totalRoundsPerDay} {terminology.playUnitPlural} per player</p>
            </div>
            <h3 className="font-semibold text-[var(--text)]">{terminology.tierPlural}</h3>
            {viewTiers.length ? viewTiers.map((tier, index) => (
              <section key={tier.id} className="rounded-xl border border-[var(--border)] p-3">
                <div className="flex items-start justify-between gap-3">
                  <h4 className="font-semibold text-[var(--text)]">{index + 1}. {tier.name}</h4>
                  <span className="shrink-0 font-semibold tabular-nums text-[var(--text)]">{formatPointsInput(tier.points)} pts</span>
                </div>
                <p className="mt-1">{tier.ruleText}</p>
              </section>
            )) : viewTiersLoading ? <p>Loading challenges…</p> : <p>No challenges found for this tournament.</p>}
          </div>
        ) : null}
      </CenteredDialog>

      {/* End Tournament Confirmation */}
      <CenteredDialog
        open={Boolean(endConfirmTarget)}
        onClose={() => setEndConfirmTarget(null)}
        title="End Tournament?"
        actions={(
          <div className="flex flex-wrap justify-center gap-2">
            <Button className="min-w-28 rounded-full px-4" variant="secondary" onClick={() => setEndConfirmTarget(null)}>
              No
            </Button>
            <Button
              className="min-w-28 rounded-full px-4"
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
        )}
      >
        <p className="text-sm text-[var(--text-muted)]">
          Are you sure you want to end <strong>{endConfirmTarget?.name}</strong>? This will
          close the tournament for all players.
        </p>
      </CenteredDialog>
    </div>
  );
}

