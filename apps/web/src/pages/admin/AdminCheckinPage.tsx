import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  Lock,
  Play,
  SlidersHorizontal,
  Target,
  Trash2,
  Trophy,
  Undo2,
  XCircle,
} from 'lucide-react';
import { httpsCallable } from 'firebase/functions';
import {
  CheckinRecord,
  formatDateDDMMYYYY,
  PlayerRecord,
  SessionRecord,
  TournamentEntryRecord,
  TournamentRecord,
  TournamentTier,
} from '@archers-legion/shared';
import { useAuth } from '../../lib/auth';
import { functions } from '../../lib/firebase';
import { useSportProfile } from '../../modules/SportProfileContext';
import { subscribeSessions } from '../../repositories/sessionsRepository';
import {
  listPlayers,
  subscribeSessionCheckins,
} from '../../repositories/checkinRepository';
import {
  adjustRounds,
  markRoundPlayed,
  setPlayerStaged,
} from '../../repositories/roundsRepository';
import {
  recordTournamentAttempt,
  subscribeTournamentEntries,
  subscribeTournaments,
  subscribeTournamentTiers,
} from '../../repositories/tournamentsRepository';
import { Card, CardContent, CardHeader } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { StatusChip } from '../../components/ui/StatusChip';
import { BottomSheet } from '../../components/ui/BottomSheet';
import { Skeleton, StateView } from '../../components/ui/StateView';
import { triggerHaptic } from '../../lib/utils';

type FloorEvent =
  | { kind: 'session'; id: string; label: string; sublabel: string; session: SessionRecord }
  | { kind: 'tournament'; id: string; label: string; sublabel: string; tournament: TournamentRecord };

export function AdminCheckinPage({
  preselectedEvent,
}: {
  preselectedEvent?: { kind: 'session' | 'tournament'; id: string } | null;
}) {
  const { user } = useAuth();
  const { activeSportId, activeModule } = useSportProfile();
  const { terminology } = activeModule.base.config;

  const [openSessions, setOpenSessions] = useState<SessionRecord[]>([]);
  const [liveTournaments, setLiveTournaments] = useState<TournamentRecord[]>([]);
  const [selectedKey, setSelectedKey] = useState<string>('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  const [checkins, setCheckins] = useState<CheckinRecord[]>([]);
  const [tTiers, setTTiers] = useState<TournamentTier[]>([]);
  const [tEntries, setTEntries] = useState<TournamentEntryRecord[]>([]);
  const [players, setPlayers] = useState<PlayerRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'info' | 'error'; text: string } | null>(null);

  const [floorFilter, setFloorFilter] = useState<'all' | 'waiting' | 'shooting' | 'done'>('all');
  const [hasPendingWrites, setHasPendingWrites] = useState(false);
  const [adjustTarget, setAdjustTarget] = useState<{ playerId: string; name: string } | null>(null);
  const [removeTarget, setRemoveTarget] = useState<{
    targetType: 'session_checkin' | 'tournament_entry';
    eventId: string;
    playerId: string;
    name: string;
  } | null>(null);
  const [adjustDelta, setAdjustDelta] = useState(1);
  const [adjustReason, setAdjustReason] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setLoading(true);
    const u1 = subscribeSessions(
      activeSportId,
      (items) => {
        setOpenSessions(items.filter((s) => s.status === 'open'));
        setLoading(false);
      },
      () => setLoading(false)
    );
    const u2 = subscribeTournaments(
      activeSportId,
      (items) => setLiveTournaments(items.filter((t) => t.status === 'live')),
      () => {}
    );
    return () => {
      u1();
      u2();
    };
  }, [activeSportId]);

  const refreshPlayers = useCallback(async () => {
    const list = await listPlayers(activeSportId);
    setPlayers(list);
  }, [activeSportId]);

  useEffect(() => {
    void refreshPlayers();
  }, [refreshPlayers]);

  const activeEvents = useMemo<FloorEvent[]>(() => {
    return [
      ...openSessions.map((s) => ({
        kind: 'session' as const,
        id: s.id,
        label: s.name || formatDateDDMMYYYY(s.date),
        sublabel: `${formatDateDDMMYYYY(s.date)} (${s.startTime}–${s.endTime})`,
        session: s,
      })),
      ...liveTournaments.map((t) => ({
        kind: 'tournament' as const,
        id: t.id,
        label: t.name,
        sublabel: `${formatDateDDMMYYYY(t.startDate)} – ${formatDateDDMMYYYY(t.endDate)}`,
        tournament: t,
      })),
    ];
  }, [openSessions, liveTournaments]);

  useEffect(() => {
    if (preselectedEvent) {
      const key = `${preselectedEvent.kind}:${preselectedEvent.id}`;
      if (activeEvents.some((e) => `${e.kind}:${e.id}` === key)) {
        setSelectedKey(key);
        return;
      }
    }
    if (activeEvents.length === 0) {
      setSelectedKey('');
      return;
    }
    if (!activeEvents.some((e) => `${e.kind}:${e.id}` === selectedKey)) {
      setSelectedKey(`${activeEvents[0].kind}:${activeEvents[0].id}`);
    }
  }, [activeEvents, preselectedEvent, selectedKey]);

  useEffect(() => {
    if (!dropdownOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDropdownOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onEsc);
    };
  }, [dropdownOpen]);

  const selectedEvent = useMemo(
    () => activeEvents.find((e) => `${e.kind}:${e.id}` === selectedKey) ?? null,
    [activeEvents, selectedKey]
  );

  useEffect(() => {
    if (!selectedEvent) {
      setCheckins([]);
      setTTiers([]);
      setTEntries([]);
      return;
    }
    if (selectedEvent.kind === 'session') {
      setTTiers([]);
      setTEntries([]);
      return subscribeSessionCheckins(
        activeSportId,
        selectedEvent.id,
        (items, meta) => {
          setCheckins(items);
          setHasPendingWrites(Boolean(meta?.hasPendingWrites));
        },
        () => setFeedback({ kind: 'error', text: 'Failed to load check-ins.' })
      );
    }
    setCheckins([]);
    const u1 = subscribeTournamentTiers(activeSportId, selectedEvent.id, setTTiers);
    const u2 = subscribeTournamentEntries(activeSportId, selectedEvent.id, setTEntries);
    return () => {
      u1();
      u2();
    };
  }, [activeSportId, selectedEvent]);

  const playerMap = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);

  const queueIndexMap = useMemo(() => {
    const map = new Map<string, number>();
    checkins.forEach((c, idx) => map.set(c.id, idx + 1));
    return map;
  }, [checkins]);

  const filteredCheckins = useMemo(() => {
    const list =
      floorFilter === 'all'
        ? checkins
        : checkins.filter((c) => c.status === floorFilter);
    const rank = (s: CheckinRecord['status']) =>
      s === 'shooting' ? 0 : s === 'waiting' ? 1 : 2;
    return [...list].sort((a, b) => {
      const ra = rank(a.status);
      const rb = rank(b.status);
      if (ra !== rb) return ra - rb;
      if (a.status === 'shooting') {
        const aName = playerMap.get(a.id)?.name ?? a.id;
        const bName = playerMap.get(b.id)?.name ?? b.id;
        return aName.localeCompare(bName);
      }
      return (a.updatedAtMs ?? 0) - (b.updatedAtMs ?? 0);
    });
  }, [checkins, floorFilter, playerMap]);

  const sortedTEntries = useMemo(() => {
    const rank = (e: TournamentEntryRecord) =>
      e.status === 'completed' || e.status === 'out_of_rounds_today' ? 2 : e.staged ? 0 : 1;
    return [...tEntries].sort((a, b) => {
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
  }, [tEntries, playerMap]);

  const handleMarkRound = async (c: CheckinRecord, name: string) => {
    if (!selectedEvent || selectedEvent.kind !== 'session' || !user) return;
    if (c.status !== 'shooting') {
      setFeedback({ kind: 'info', text: `Stage ${name} first before marking a round.` });
      return;
    }
    triggerHaptic(18);
    try {
      await markRoundPlayed(activeSportId, selectedEvent.id, c.id, user.uid);
    } catch {
      setFeedback({ kind: 'error', text: 'Could not mark round.' });
    }
  };

  const handleToggleStage = async (c: CheckinRecord, name: string) => {
    if (!selectedEvent || selectedEvent.kind !== 'session' || !user || c.roundsRemaining <= 0)
      return;
    const nextStaged = c.status !== 'shooting';
    triggerHaptic(14);
    try {
      await setPlayerStaged(activeSportId, selectedEvent.id, c.id, user.uid, nextStaged);
      setFeedback({
        kind: 'info',
        text: nextStaged ? `${name} is now Shooting.` : `${name} moved back to Waiting.`,
      });
    } catch {
      setFeedback({ kind: 'error', text: 'Could not update stage status.' });
    }
  };

  const handleAdjustSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedEvent || selectedEvent.kind !== 'session' || !user || !adjustTarget) return;
    setBusy(true);
    try {
      await adjustRounds(
        activeSportId,
        selectedEvent.id,
        adjustTarget.playerId,
        user.uid,
        adjustDelta,
        adjustReason
      );
      setAdjustTarget(null);
      setAdjustDelta(1);
      setAdjustReason('');
    } catch (err: unknown) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Adjustment failed.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleTournamentAttempt = async (
    entry: TournamentEntryRecord,
    result: 'pass' | 'fail' | 'attempt_undo' | 'stage' | 'unstage'
  ) => {
    if (!user || !selectedEvent || selectedEvent.kind !== 'tournament') return;
    triggerHaptic(18);
    await recordTournamentAttempt(
      activeSportId,
      selectedEvent.id,
      entry.id,
      entry.currentTierId,
      result,
      user.uid
    );
  };

  if (loading) {
    return <Skeleton className="h-44 w-full" />;
  }

  if (!selectedEvent) {
    return (
      <StateView
        kind="empty"
        title="No active events"
        description="Open a session or start a tournament to manage the live floor."
      />
    );
  }

  return (
    <div className="space-y-4">
      {/* Modern Custom Event Selector */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-3 shadow-xs">
        <div className="relative min-w-0 flex-1" ref={dropdownRef}>
          <button
            type="button"
            aria-haspopup="listbox"
            aria-expanded={dropdownOpen}
            onClick={() => setDropdownOpen((o) => !o)}
            className="flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-left text-sm font-semibold text-[var(--text)] focus-visible:outline-2 focus-visible:outline-[var(--primary)]"
          >
            <span className="flex min-w-0 items-center gap-2">
              {selectedEvent.kind === 'session' ? (
                <Calendar className="h-4 w-4 shrink-0 text-[var(--primary)]" aria-hidden="true" />
              ) : (
                <Trophy className="h-4 w-4 shrink-0 text-[var(--primary)]" aria-hidden="true" />
              )}
              <span className="truncate">{selectedEvent.label}</span>
            </span>
            <ChevronDown className="h-4 w-4 shrink-0 text-[var(--text-2)]" aria-hidden="true" />
          </button>

          {dropdownOpen ? (
            <div
              role="listbox"
              aria-label="Active events"
              className="absolute left-0 right-0 z-40 mt-1.5 max-h-72 overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--card)] p-1.5 shadow-md"
            >
              {openSessions.length > 0 ? (
                <div className="mb-1">
                  <div className="px-2.5 py-1 text-[11px] font-bold tracking-wide text-[var(--text-muted)] uppercase">
                    Sessions
                  </div>
                  {activeEvents
                    .filter((e) => e.kind === 'session')
                    .map((ev) => {
                      const key = `${ev.kind}:${ev.id}`;
                      const isSel = key === selectedKey;
                      return (
                        <button
                          key={key}
                          type="button"
                          role="option"
                          aria-selected={isSel}
                          onClick={() => {
                            setSelectedKey(key);
                            setDropdownOpen(false);
                          }}
                          className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg px-2.5 text-left text-sm font-medium text-[var(--text)] hover:bg-[var(--surface-2)]"
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <Calendar className="h-4 w-4 shrink-0 text-[var(--text-2)]" aria-hidden="true" />
                            <span className="truncate">{ev.label}</span>
                          </span>
                          {isSel ? (
                            <Check className="h-4 w-4 shrink-0 text-[var(--primary)]" aria-hidden="true" />
                          ) : null}
                        </button>
                      );
                    })}
                </div>
              ) : null}

              {liveTournaments.length > 0 ? (
                <div>
                  <div className="px-2.5 py-1 text-[11px] font-bold tracking-wide text-[var(--text-muted)] uppercase">
                    Tournaments
                  </div>
                  {activeEvents
                    .filter((e) => e.kind === 'tournament')
                    .map((ev) => {
                      const key = `${ev.kind}:${ev.id}`;
                      const isSel = key === selectedKey;
                      return (
                        <button
                          key={key}
                          type="button"
                          role="option"
                          aria-selected={isSel}
                          onClick={() => {
                            setSelectedKey(key);
                            setDropdownOpen(false);
                          }}
                          className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg px-2.5 text-sm font-medium text-[var(--text)] hover:bg-[var(--surface-2)]"
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <Trophy className="h-4 w-4 shrink-0 text-[var(--text-2)]" aria-hidden="true" />
                            <span className="truncate">{ev.label}</span>
                          </span>
                          {isSel ? (
                            <Check className="h-4 w-4 shrink-0 text-[var(--primary)]" aria-hidden="true" />
                          ) : null}
                        </button>
                      );
                    })}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="text-xs text-[var(--text-2)]">
          {selectedEvent.sublabel} · {hasPendingWrites ? 'Pending sync…' : 'Synced'}
        </div>
      </div>

      {feedback ? (
        <div
          role="status"
          className={`rounded-xl border px-3.5 py-2.5 text-sm font-medium ${
            feedback.kind === 'error'
              ? 'border-[var(--status-rejected-border)] bg-[var(--status-rejected-bg)] text-[var(--status-rejected-fg)]'
              : feedback.kind === 'info'
                ? 'border-[var(--status-waiting-border)] bg-[var(--status-waiting-bg)] text-[var(--status-waiting-fg)]'
                : 'border-[var(--status-done-border)] bg-[var(--status-done-bg)] text-[var(--status-done-fg)]'
          }`}
        >
          {feedback.text}
        </div>
      ) : null}

      {/* SESSION FLOOR */}
      {selectedEvent.kind === 'session' ? (
        <Card>
          <CardHeader className="flex-wrap gap-2">
            <h2 className="text-base font-bold">Live Floor ({checkins.length})</h2>
            <div className="flex flex-wrap gap-1.5">
              {(['all', 'waiting', 'shooting', 'done'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFloorFilter(f)}
                  className={`min-h-9 rounded-full px-3 text-xs font-semibold capitalize transition-colors ${
                    floorFilter === f
                      ? 'bg-[var(--primary)] text-white'
                      : 'bg-[var(--surface-2)] text-[var(--text-2)]'
                  }`}
                >
                  {f === 'done' ? 'Completed' : f}
                </button>
              ))}
            </div>
          </CardHeader>
          <CardContent>
            {filteredCheckins.length === 0 ? (
              <p className="text-sm text-[var(--text-2)]">No players in this filter.</p>
            ) : (
              <div className="divide-y divide-[var(--border)]">
                {filteredCheckins.map((c) => {
                  const p = playerMap.get(c.id);
                  const displayName = p?.name ?? c.id;
                  const queueNo = queueIndexMap.get(c.id) ?? 0;
                  return (
                    <div key={c.id} className="space-y-2.5 py-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="min-w-0 truncate font-semibold text-[var(--text)]">
                          {displayName}
                        </span>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <span className="text-xs font-bold text-[var(--text-2)]">
                            #{queueNo}
                          </span>
                          <StatusChip
                            status={c.status}
                            label={
                              c.status === 'waiting'
                                ? 'Waiting'
                                : c.status === 'shooting'
                                  ? 'Shooting'
                                  : 'Completed'
                            }
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--status-done-bg)] px-2.5 py-0.5 text-xs font-bold text-[var(--status-done-fg)]">
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          {c.roundsPlayed} finished
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--status-shooting-bg)] px-2.5 py-0.5 text-xs font-extrabold text-[var(--status-shooting-fg)]">
                          <Target className="h-3.5 w-3.5" aria-hidden="true" />
                          {c.roundsRemaining} left
                        </span>
                        <span className="text-xs text-[var(--text-2)]">
                          of {c.roundsAllotted}
                        </span>
                      </div>

                      {/* Button order: Settings, Stage, Mark Round, Delete */}
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          variant="ghost"
                          onClick={() => {
                            setAdjustTarget({ playerId: c.id, name: displayName });
                            setAdjustDelta(1);
                            setAdjustReason('');
                          }}
                          aria-label={`Adjust rounds for ${displayName}`}
                        >
                          <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
                        </Button>
                        <Button
                          variant={c.status === 'shooting' ? 'primary' : 'secondary'}
                          haptic
                          disabled={c.roundsRemaining <= 0}
                          onClick={() => handleToggleStage(c, displayName)}
                        >
                          {c.status === 'shooting' ? 'Staged' : 'Stage'}
                        </Button>
                        <Button
                          haptic
                          disabled={c.status !== 'shooting' || c.roundsRemaining <= 0}
                          onClick={() => handleMarkRound(c, displayName)}
                        >
                          <Play className="h-4 w-4" aria-hidden="true" />
                          Mark {terminology.playUnitLabel}
                        </Button>
                        <Button
                          variant="ghost"
                          onClick={() =>
                            setRemoveTarget({
                              targetType: 'session_checkin',
                              eventId: selectedEvent.id,
                              playerId: c.id,
                              name: displayName,
                            })
                          }
                          aria-label={`Remove ${displayName} from session`}
                        >
                          <Trash2
                            className="h-4 w-4 text-[var(--status-rejected-fg)]"
                            aria-hidden="true"
                          />
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      ) : (
        /* TOURNAMENT FLOOR */
        <Card>
          <CardHeader>
            <h2 className="text-base font-bold">
              {selectedEvent.label} — Floor ({sortedTEntries.length})
            </h2>
          </CardHeader>
          <CardContent>
            {sortedTEntries.length === 0 ? (
              <p className="text-sm text-[var(--text-2)]">No players enrolled yet.</p>
            ) : (
              <div className="divide-y divide-[var(--border)]">
                {sortedTEntries.map((entry) => {
                  const p = playerMap.get(entry.id);
                  const displayName = p?.name ?? entry.id;
                  const total = selectedEvent.tournament.totalRoundsPerDay;
                  const finished = entry.roundsUsedToday ?? 0;
                  const left = Math.max(0, total - finished);
                  const currentTierIdx = tTiers.findIndex(
                    (t) => t.id === entry.currentTierId
                  );
                  const isFinished =
                    entry.status === 'completed' ||
                    entry.status === 'out_of_rounds_today' ||
                    left === 0;
                  const disabled = entry.status !== 'active' || isFinished;

                  return (
                    <div key={entry.id} className="space-y-2.5 py-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="min-w-0 truncate font-semibold text-[var(--text)]">
                          {displayName}
                        </span>
                        <StatusChip
                          status={
                            isFinished
                              ? 'done'
                              : entry.staged
                                ? 'shooting'
                                : 'waiting'
                          }
                          label={
                            isFinished
                              ? 'Completed'
                              : entry.staged
                                ? 'Shooting'
                                : 'Waiting'
                          }
                        />
                      </div>

                      {/* Horizontally scrollable challenge checkpoints */}
                      {tTiers.length > 0 ? (
                        <div className="no-scrollbar flex flex-nowrap items-center gap-2 overflow-x-auto snap-x snap-mandatory py-1">
                          {tTiers.map((t, idx) => {
                            const isPassed =
                              isFinished || (currentTierIdx >= 0 && idx < currentTierIdx);
                            const isActive = !isFinished && idx === currentTierIdx;
                            return (
                              <div
                                key={t.id}
                                className="flex shrink-0 snap-start flex-col items-center gap-1"
                              >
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
                            );
                          })}
                        </div>
                      ) : null}

                      {isFinished ? (
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--status-done-fg)]">
                          <Trophy className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span>All challenges completed</span>
                        </div>
                      ) : null}

                      {/* Button order: Stage, Pass, Fail, Undo */}
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          variant={entry.staged ? 'primary' : 'secondary'}
                          haptic
                          disabled={disabled}
                          onClick={() =>
                            handleTournamentAttempt(
                              entry,
                              entry.staged ? 'unstage' : 'stage'
                            )
                          }
                        >
                          {entry.staged ? 'Staged' : 'Stage'}
                        </Button>
                        <Button
                          haptic
                          disabled={disabled || !entry.staged}
                          onClick={() => handleTournamentAttempt(entry, 'pass')}
                        >
                          <Check className="h-4 w-4" aria-hidden="true" />
                          Pass
                        </Button>
                        <Button
                          variant="danger"
                          disabled={disabled || !entry.staged}
                          onClick={() => handleTournamentAttempt(entry, 'fail')}
                        >
                          <XCircle className="h-4 w-4" aria-hidden="true" />
                          Fail
                        </Button>
                        <Button
                          variant="ghost"
                          onClick={() => handleTournamentAttempt(entry, 'attempt_undo')}
                          aria-label="Undo last attempt"
                        >
                          <Undo2 className="h-4 w-4" aria-hidden="true" />
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Adjust Rounds Sheet */}
      <BottomSheet
        open={Boolean(adjustTarget)}
        onClose={() => setAdjustTarget(null)}
        title={`Adjust ${terminology.playUnitPlural} — ${adjustTarget?.name ?? ''}`}
      >
        <form onSubmit={handleAdjustSubmit} className="space-y-4">
          <div>
            <label className="mb-1 block text-sm font-medium" htmlFor="adj-delta">
              Delta (+ to add, - to remove)
            </label>
            <input
              id="adj-delta"
              type="number"
              min={-50}
              max={50}
              required
              value={adjustDelta}
              onChange={(e) => setAdjustDelta(Number(e.target.value))}
              className="min-h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--card)] px-3"
            />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium" htmlFor="adj-reason">
              Reason (required)
            </label>
            <input
              id="adj-reason"
              type="text"
              required
              maxLength={200}
              value={adjustReason}
              onChange={(e) => setAdjustReason(e.target.value)}
              placeholder="e.g. Extra practice round"
              className="min-h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--card)] px-3"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setAdjustTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" haptic disabled={busy}>
              Apply Adjustment
            </Button>
          </div>
        </form>
      </BottomSheet>

      {/* Remove Player Confirmation */}
      <BottomSheet
        open={Boolean(removeTarget)}
        onClose={() => setRemoveTarget(null)}
        title="Remove Player?"
      >
        <p className="text-sm text-[var(--text-2)]">
          Remove <strong>{removeTarget?.name}</strong> from this event?
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setRemoveTarget(null)}>
            Cancel
          </Button>
          <Button
            variant="danger"
            onClick={async () => {
              if (!removeTarget) return;
              const fn = httpsCallable(functions, 'adminRemoveFromEvent');
              await fn({
                sportId: activeSportId,
                targetType: removeTarget.targetType,
                eventId: removeTarget.eventId,
                playerId: removeTarget.playerId,
              });
              setRemoveTarget(null);
            }}
          >
            Remove
          </Button>
        </div>
      </BottomSheet>
    </div>
  );
}
