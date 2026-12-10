import { withUpdateProtection } from '../../lib/updateProtection';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import {
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  Lock,
  UserPlus,
  Search,
  Edit3,
  Play,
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
  TournamentAttemptRecord,
  TournamentRecord,
  TournamentState,
  TournamentTier,
  calculateTournamentScoreCents,
  calculateTournamentPassedChallengeCount,
  evaluateTournamentAttempts,
  formatTournamentScore,
  getTournamentDateKey,
} from '@archers-legion/shared';
import { useAuth } from '../../lib/auth';
import { functions } from '../../lib/firebase';
import { useSportProfile } from '../../modules/SportProfileContext';
import { subscribeSessions } from '../../repositories/sessionsRepository';
import {
  checkInPlayer,
  listPlayers,
  subscribeSessionCheckins,
} from '../../repositories/checkinRepository';
import {
  adjustRounds,
  markRoundPlayed,
  setPlayerStaged,
  undoLastRound,
} from '../../repositories/roundsRepository';
import {
  recordTournamentAttempt,
  enrollPlayerInTournament,
  subscribeTournamentAttempts,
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
import { useTransientFeedback } from '../../components/ui/useTransientFeedback';
import { CancelFormButton, ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { CenteredDialog } from '../../components/ui/CenteredDialog';

type FloorEvent =
  | { kind: 'session'; id: string; label: string; session: SessionRecord }
  | { kind: 'tournament'; id: string; label: string; tournament: TournamentRecord };

function FloorQueueCard({
  id,
  onNode,
  className,
  children,
}: {
  id: string;
  onNode: (id: string, node: HTMLDivElement | null) => void;
  className: string;
  children: ReactNode;
}) {
  const setRef = useCallback((node: HTMLDivElement | null) => onNode(id, node), [id, onNode]);
  return <div ref={setRef} data-floor-queue-card data-queue-id={id} className={className}>{children}</div>;
}

export function AdminCheckinPage({
  preselectedEvent,
  onConsumePreselectedEvent,
}: {
  preselectedEvent?: { kind: 'session' | 'tournament'; id: string; requestId: number } | null;
  onConsumePreselectedEvent?: (requestId: number) => void;
}) {
  const { user } = useAuth();
  const { activeSportId, activeModule } = useSportProfile();
  const { terminology } = activeModule.base.config;
  const floorStorageKey = `floorEvent:${activeSportId}`;

  const [openSessions, setOpenSessions] = useState<SessionRecord[]>([]);
  const [liveTournaments, setLiveTournaments] = useState<TournamentRecord[]>([]);
  const [selectedKey, setSelectedKey] = useState<string>(() => localStorage.getItem(floorStorageKey) ?? '');
  const [selectionRestored, setSelectionRestored] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  const [checkins, setCheckins] = useState<CheckinRecord[]>([]);
  const [tTiers, setTTiers] = useState<TournamentTier[]>([]);
  const [tEntries, setTEntries] = useState<TournamentEntryRecord[]>([]);
  const [tournamentAttempts, setTournamentAttempts] = useState<Record<string, TournamentAttemptRecord[]>>({});
  const [attemptsLoaded, setAttemptsLoaded] = useState<Record<string, boolean>>({});
  const [pendingAttempts, setPendingAttempts] = useState<Record<string, { id: string; name: string; result: string; tournamentId: string }>>({});
  const [todayKey, setTodayKey] = useState(() => getTournamentDateKey());
  const [players, setPlayers] = useState<PlayerRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useTransientFeedback<{ kind: 'success' | 'info' | 'error'; text: string }>();
  const [viewportWidth, setViewportWidth] = useState(() => typeof window === 'undefined' ? 1024 : window.innerWidth);

  useEffect(() => {
    const refreshToday = () => setTodayKey(getTournamentDateKey());
    const interval = window.setInterval(refreshToday, 60_000);
    window.addEventListener('focus', refreshToday);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', refreshToday);
    };
  }, []);

  const [floorFilter, setFloorFilter] = useState<'all' | 'waiting' | 'shooting' | 'done'>('all');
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
  const [enrollOpen, setEnrollOpen] = useState(false);
  const [enrollSearch, setEnrollSearch] = useState('');
  const [selectedPlayers, setSelectedPlayers] = useState<string[]>([]);
  const [undoTarget, setUndoTarget] = useState<{ kind: 'session'; playerId: string; name: string } | { kind: 'tournament'; entry: TournamentEntryRecord; name: string } | null>(null);
  const queueNodes = useRef(new Map<string, HTMLDivElement>());
  const visibleQueueNodes = useRef(new Map<string, HTMLDivElement>());
  const queueObserver = useRef<IntersectionObserver | null>(null);
  const queueRects = useRef(new Map<string, { rect: DOMRect; node: HTMLDivElement }>());
  const queueAnimationPending = useRef(false);
  const queueAnimationTimer = useRef<number | null>(null);
  const queueAnimationRunning = useRef(false);

  const registerQueueNode = useCallback((id: string, node: HTMLDivElement | null) => {
    const previous = queueNodes.current.get(id);
    if (previous && previous !== node) {
      queueObserver.current?.unobserve(previous);
      visibleQueueNodes.current.delete(id);
    }
    if (node) {
      queueNodes.current.set(id, node);
      queueObserver.current?.observe(node);
    } else {
      queueNodes.current.delete(id);
      visibleQueueNodes.current.delete(id);
    }
  }, []);

  const beginQueueAnimation = (playerId: string) => {
    if (queueAnimationPending.current || queueAnimationRunning.current) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || !('animate' in Element.prototype)) return;
    queueRects.current.clear();
    visibleQueueNodes.current.forEach((node, id) => {
      const rect = node.getBoundingClientRect();
      if (rect.bottom > 0 && rect.top < window.innerHeight) queueRects.current.set(id, { rect, node });
    });
    const targetNode = queueNodes.current.get(playerId);
    if (targetNode && !queueRects.current.has(playerId)) {
      const rect = targetNode.getBoundingClientRect();
      if (rect.bottom > 0 && rect.top < window.innerHeight) queueRects.current.set(playerId, { rect, node: targetNode });
    }
    queueAnimationPending.current = true;
    queueAnimationTimer.current = window.setTimeout(() => {
      queueAnimationPending.current = false;
      queueRects.current.clear();
    }, 1800);
  };

  const cancelQueueAnimation = () => {
    queueAnimationPending.current = false;
    queueRects.current.clear();
    if (queueAnimationTimer.current !== null) window.clearTimeout(queueAnimationTimer.current);
    queueAnimationTimer.current = null;
  };

  useEffect(() => {
    if (!('IntersectionObserver' in window)) return;
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        const node = entry.target as HTMLDivElement;
        const id = node.dataset.queueId;
        if (!id) return;
        if (entry.isIntersecting) visibleQueueNodes.current.set(id, node);
        else visibleQueueNodes.current.delete(id);
      });
    }, { threshold: 0.01 });
    queueObserver.current = observer;
    queueNodes.current.forEach((node) => observer.observe(node));
    return () => {
      observer.disconnect();
      queueObserver.current = null;
      visibleQueueNodes.current.clear();
    };
  }, []);

  useEffect(() => () => {
    if (queueAnimationTimer.current !== null) window.clearTimeout(queueAnimationTimer.current);
  }, []);

  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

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
        session: s,
      })),
      ...liveTournaments.map((t) => ({
        kind: 'tournament' as const,
        id: t.id,
        label: t.name,
        tournament: t,
      })),
    ];
  }, [openSessions, liveTournaments]);

  useEffect(() => {
    if (selectedKey) localStorage.setItem(floorStorageKey, selectedKey);
    else localStorage.removeItem(floorStorageKey);
  }, [floorStorageKey, selectedKey]);

  useEffect(() => {
    setFloorFilter('all');
  }, [selectedKey]);

  useEffect(() => {
    if (preselectedEvent) {
      const key = `${preselectedEvent.kind}:${preselectedEvent.id}`;
      if (activeEvents.some((e) => `${e.kind}:${e.id}` === key)) {
        setSelectedKey(key);
        onConsumePreselectedEvent?.(preselectedEvent.requestId);
        return;
      }
      return;
    }
    if (!selectionRestored) {
      const remembered = localStorage.getItem(floorStorageKey) ?? '';
      if (activeEvents.some((event) => `${event.kind}:${event.id}` === remembered)) {
        setSelectedKey(remembered);
        setSelectionRestored(true);
        return;
      }
      setSelectionRestored(true);
    }
    if (activeEvents.length === 0) {
      setSelectedKey('');
      return;
    }
    if (!activeEvents.some((e) => `${e.kind}:${e.id}` === selectedKey)) {
      setSelectedKey(`${activeEvents[0].kind}:${activeEvents[0].id}`);
    }
  }, [activeEvents, floorStorageKey, preselectedEvent, selectedKey, onConsumePreselectedEvent, selectionRestored]);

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
          void meta;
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

  const tournamentIdForAttempts = selectedEvent?.kind === 'tournament' ? selectedEvent.id : null;
  const tournamentPlayerIdsKey = JSON.stringify(tEntries.map((entry) => entry.id).sort());

  useEffect(() => {
    setTournamentAttempts({});
    setAttemptsLoaded({});
    if (!tournamentIdForAttempts) return;
    const playerIds = JSON.parse(tournamentPlayerIdsKey) as string[];
    let active = true;
    const unsubscribers = playerIds.map((playerId) =>
      subscribeTournamentAttempts(
        activeSportId,
        tournamentIdForAttempts,
        playerId,
        (attempts) => {
          if (active) {
            setTournamentAttempts((previous) => ({ ...previous, [playerId]: attempts }));
            setAttemptsLoaded((previous) => ({ ...previous, [playerId]: true }));
          }
        },
        () => setFeedback({ kind: 'error', text: 'Failed to load tournament scores.' })
      )
    );
    return () => {
      active = false;
      unsubscribers.forEach((unsubscribe) => unsubscribe());
    };
  }, [activeSportId, tournamentIdForAttempts, tournamentPlayerIdsKey]);

  const tournamentScores = useMemo(() => new Map(
    tEntries.map((entry) => [
      entry.id,
      formatTournamentScore(calculateTournamentScoreCents(tournamentAttempts[entry.id] ?? [], tTiers)),
    ])
  ), [tEntries, tournamentAttempts, tTiers]);

  const tournamentPassedChallenges = useMemo(() => new Map(
    tEntries.map((entry) => [
      entry.id,
      calculateTournamentPassedChallengeCount(tournamentAttempts[entry.id] ?? []),
    ])
  ), [tEntries, tournamentAttempts]);

  const tournamentStatesToday = useMemo(() => {
    const orderedTiers = tTiers.map(({ id, orderIndex }) => ({ id, orderIndex }));
    if (orderedTiers.length === 0) return new Map<string, TournamentState>();
    return new Map(tEntries.map((entry) => {
      const acceptedAttempts = (tournamentAttempts[entry.id] ?? [])
        .filter((attempt) => attempt.rejected === false)
        .map(({ tierId, date, result }) => ({ tierId, date, result }));
      const evaluation = evaluateTournamentAttempts(
        orderedTiers,
        selectedEvent?.kind === 'tournament' ? selectedEvent.tournament.totalRoundsPerDay : 1,
        todayKey,
        acceptedAttempts
      );
      return [entry.id, evaluation.valid ? evaluation.state : undefined] as const;
    }).filter((item): item is readonly [string, TournamentState] => Boolean(item[1])));
  }, [tEntries, tTiers, tournamentAttempts, selectedEvent, todayKey]);

  const getTodayTournamentState = (entry: TournamentEntryRecord) =>
    attemptsLoaded[entry.id] ? tournamentStatesToday.get(entry.id) : undefined;

  useEffect(() => {
    Object.entries(pendingAttempts).forEach(([playerId, pending]) => {
      const result = tournamentAttempts[playerId]?.find((attempt) => attempt.id === pending.id);
      if (!result || result.rejected === undefined) return;
      if (result.rejected) {
        cancelQueueAnimation();
        setFeedback({
          kind: 'error',
          text: result.rejectReason || `${pending.name}'s attempt was rejected by the server.`,
        });
      } else {
        const message = pending.result === 'stage'
          ? `${pending.name} is now Shooting.`
          : pending.result === 'unstage'
            ? `${pending.name} moved back to Waiting.`
            : pending.result === 'pass'
              ? `${pending.name} passed the challenge.`
              : pending.result === 'fail'
                ? `${pending.name} did not pass the challenge.`
                : `${pending.name}'s last attempt was undone.`;
        setFeedback({ kind: pending.result === 'fail' ? 'info' : 'success', text: message });
      }
      setPendingAttempts((previous) => {
        if (previous[playerId]?.id !== pending.id) return previous;
        const next = { ...previous };
        delete next[playerId];
        return next;
      });
    });
  }, [pendingAttempts, tournamentAttempts, setFeedback]);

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
    const rank = (e: TournamentEntryRecord) => {
      const today = getTodayTournamentState(e);
      const status = e.status === 'completed' ? e.status : today?.status ?? e.status;
      const staged = today?.staged ?? e.staged;
      return status === 'completed' || status === 'out_of_rounds_today' ? 2 : staged ? 0 : 1;
    };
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
  }, [tEntries, playerMap, attemptsLoaded, tournamentStatesToday]);

  const tournamentFilterCounts = useMemo(() => {
    const statusOf = (entry: TournamentEntryRecord) => {
      const today = getTodayTournamentState(entry);
      return entry.status === 'completed' ? entry.status : today?.status ?? entry.status;
    };
    const stagedOf = (entry: TournamentEntryRecord) => getTodayTournamentState(entry)?.staged ?? entry.staged;
    return {
      all: tEntries.length,
      waiting: tEntries.filter((entry) => statusOf(entry) === 'active' && !stagedOf(entry)).length,
      shooting: tEntries.filter((entry) => statusOf(entry) === 'active' && stagedOf(entry)).length,
      done: tEntries.filter((entry) => statusOf(entry) !== 'active').length,
    };
  }, [tEntries, selectedEvent, attemptsLoaded, tournamentStatesToday]);
  const filteredTEntries = useMemo(() => sortedTEntries.filter((e) => {
    const today = getTodayTournamentState(e);
    const status = e.status === 'completed' ? e.status : today?.status ?? e.status;
    const completed = status !== 'active';
    if (floorFilter === 'waiting') return !completed && !(today?.staged ?? e.staged);
    if (floorFilter === 'shooting') return !completed && (today?.staged ?? e.staged);
    if (floorFilter === 'done') return completed;
    return true;
  }), [sortedTEntries, floorFilter, attemptsLoaded, tournamentStatesToday]);

  const queueStateSignature = selectedEvent?.kind === 'session'
    ? `session:${selectedEvent.id}:${floorFilter}:${filteredCheckins.map((c) => `${c.id}:${c.status}:${c.roundsPlayed}:${c.roundsRemaining}:${c.updatedAtMs ?? 0}`).join('|')}`
    : selectedEvent?.kind === 'tournament'
      ? `tournament:${selectedEvent.id}:${floorFilter}:${filteredTEntries.map((e) => `${e.id}:${e.status}:${e.staged}:${e.currentTierId}:${e.roundsUsedToday ?? 0}:${e.updatedAtMs ?? 0}`).join('|')}`
      : '';

  useLayoutEffect(() => {
    if (!queueAnimationPending.current) return;
    queueAnimationPending.current = false;
    if (queueAnimationTimer.current !== null) window.clearTimeout(queueAnimationTimer.current);

    const previous = queueRects.current;
    queueRects.current = new Map();
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || queueAnimationRunning.current) return;

    const visibleNow = new Map<string, { node: HTMLDivElement; rect: DOMRect }>();
    visibleQueueNodes.current.forEach((node, id) => {
      const rect = node.getBoundingClientRect();
      if (rect.bottom > 0 && rect.top < window.innerHeight) visibleNow.set(id, { node, rect });
    });

    const animations: Animation[] = [];
    visibleNow.forEach(({ node, rect }, id) => {
      const old = previous.get(id);
      if (old) {
        const deltaY = old.rect.top - rect.top;
        if (Math.abs(deltaY) > 1) {
          animations.push(node.animate(
            [{ transform: `translateY(${deltaY}px)` }, { transform: 'translateY(0)' }],
            { duration: 220, easing: 'ease-out' }
          ));
        }
      }
    });

    if (animations.length > 0) {
      queueAnimationRunning.current = true;
      window.setTimeout(() => { queueAnimationRunning.current = false; }, 280);
    }
  }, [queueStateSignature]);

  const filteredPlayers = players.filter((p) => p.name.toLowerCase().includes(enrollSearch.toLowerCase()) || p.phone.includes(enrollSearch));
  const enrolledPlayerIds = new Set(
    selectedEvent?.kind === 'session'
      ? checkins.map((checkin) => checkin.id)
      : tEntries.map((entry) => entry.id)
  );
  const eligibleFilteredPlayers = filteredPlayers.filter((player) => !enrolledPlayerIds.has(player.id));
  const allEligibleSelected = eligibleFilteredPlayers.length > 0
    && eligibleFilteredPlayers.every((player) => selectedPlayers.includes(player.id));
  const feedbackFontSize = feedback
    ? Math.max(12, Math.min(16, Math.floor(((viewportWidth - 180) * 0.9) / (feedback.text.length * 0.55 || 1))))
    : 14;

  const handleEnroll = withUpdateProtection(async () => {
    if (!selectedEvent || !user || selectedPlayers.length === 0) return;
    setBusy(true);
    try {
      for (const playerId of selectedPlayers) {
        if (selectedEvent.kind === 'session') {
          await checkInPlayer(activeSportId, { sessionId: selectedEvent.id, playerId, playerUid: players.find((p) => p.id === playerId)?.uid ?? null, method: 'manual', ticketRef: null, roundsAllotted: selectedEvent.session.roundsPerPlayer });
        } else {
          await enrollPlayerInTournament(activeSportId, selectedEvent.id, playerId);
        }
      }
      setSelectedPlayers([]); setEnrollOpen(false); setFeedback({ kind: 'success', text: 'Players enrolled.' });
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Could not enroll players.' });
    } finally { setBusy(false); }
  });

  const handleMarkRound = withUpdateProtection(async (c: CheckinRecord, name: string) => {
    if (!selectedEvent || selectedEvent.kind !== 'session' || !user) return;
    if (c.status !== 'shooting') {
      setFeedback({ kind: 'info', text: `Stage ${name} first before marking a round.` });
      return;
    }
    beginQueueAnimation(c.id);
    triggerHaptic(18);
    try {
      await markRoundPlayed(activeSportId, selectedEvent.id, c.id, user.uid);
    } catch {
      cancelQueueAnimation();
      setFeedback({ kind: 'error', text: 'Could not mark round.' });
    }
  });

  const handleToggleStage = withUpdateProtection(async (c: CheckinRecord, name: string) => {
    if (!selectedEvent || selectedEvent.kind !== 'session' || !user || c.roundsRemaining <= 0)
      return;
    const nextStaged = c.status !== 'shooting';
    if (!nextStaged) beginQueueAnimation(c.id);
    triggerHaptic(14);
    try {
      await setPlayerStaged(activeSportId, selectedEvent.id, c.id, user.uid, nextStaged);
      setFeedback({
        kind: 'info',
        text: nextStaged ? `${name} is now Shooting.` : `${name} moved back to Waiting.`,
      });
    } catch {
      cancelQueueAnimation();
      setFeedback({ kind: 'error', text: 'Could not update stage status.' });
    }
  });

  const handleAdjustSubmit = withUpdateProtection(async (e: FormEvent) => {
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
  });

  const handleTournamentAttempt = withUpdateProtection(async (
    entry: TournamentEntryRecord,
    result: 'pass' | 'fail' | 'attempt_undo' | 'stage' | 'unstage'
  ) => {
    if (!user || !selectedEvent || selectedEvent.kind !== 'tournament') return;
    if (pendingAttempts[entry.id]) return;
    if (result === 'pass' || result === 'unstage') beginQueueAnimation(entry.id);
    triggerHaptic(18);
    const attemptId = crypto.randomUUID();
    const playerName = playerMap.get(entry.id)?.name ?? entry.id;
    const tournamentId = selectedEvent.id;
    setPendingAttempts((previous) => ({ ...previous, [entry.id]: { id: attemptId, name: playerName, result, tournamentId } }));
    setFeedback({ kind: 'info', text: `Waiting for ${playerName}'s attempt to be confirmed…` });
    try {
      await recordTournamentAttempt(activeSportId, selectedEvent.id, entry.id, entry.currentTierId, result, user.uid, attemptId);
    } catch (err) {
      cancelQueueAnimation();
      setPendingAttempts((previous) => {
        if (previous[entry.id]?.id !== attemptId) return previous;
        const next = { ...previous };
        delete next[entry.id];
        return next;
      });
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Could not update tournament progress.' });
    }
  });

  const confirmUndo = withUpdateProtection(async () => {
    if (!undoTarget || !selectedEvent || !user) return;
    const target = undoTarget;
    try {
      if (target.kind === 'session' && selectedEvent.kind === 'session') {
        await undoLastRound(activeSportId, selectedEvent.id, target.playerId, user.uid);
        setUndoTarget(null);
        setFeedback({ kind: 'success', text: `Undid the last action for ${target.name}.` });
      } else if (target.kind === 'tournament' && selectedEvent.kind === 'tournament') {
        await handleTournamentAttempt(target.entry, 'attempt_undo');
        setUndoTarget(null);
      }
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Could not undo the last action.' });
    }
  });

  if (loading) {
    return <Skeleton className="h-44 w-full" />;
  }

  const heading = (
    <div className="flex items-center justify-between gap-2">
      <h1 className="text-xl font-bold tracking-tight">Live Events</h1>
      {activeEvents.length > 0 ? (
        <span className="inline-flex items-center gap-2 text-sm font-semibold tabular-nums text-[var(--text-muted)]">
          <span aria-hidden="true" className="size-3 shrink-0 rounded-full bg-green-500 motion-safe:animate-live-blink" />
          {activeEvents.length} active
        </span>
      ) : null}
    </div>
  );

  if (!selectedEvent) {
    return (
      <div className="space-y-4">
        {heading}
        <StateView
          kind="empty"
          title="No active events"
          description="Open a session or start a tournament to manage the live floor."
        />
      </div>
    );
  }

  return (
    <div
      className="space-y-4"
      data-pending-update-work={selectedEvent.kind === 'tournament' &&
        tEntries.some((entry) => pendingAttempts[entry.id]?.tournamentId === selectedEvent.id) ? '' : undefined}
    >
      {heading}
      {/* Modern Custom Event Selector */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-3 shadow-xs">
        {activeEvents.length > 0 ? (
          <p className="w-full text-center text-xs text-[var(--text-muted)]">Choose an event from the dropdown.</p>
        ) : null}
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
      </div>

      <div className="flex min-w-0 items-center gap-2">
        {selectedEvent ? <Button className="min-h-11 shrink-0 rounded-full px-4" disabled={selectedEvent.kind === 'session' && selectedEvent.session.status !== 'open'} onClick={() => { setEnrollSearch(''); setSelectedPlayers([]); setEnrollOpen(true); }}><UserPlus className="h-4 w-4" aria-hidden="true" /> Enroll Players</Button> : null}
        <div className="h-11 min-h-11 min-w-0 flex-1" aria-live="polite">
        {feedback ? (
          <div
            role="status"
            style={{ fontSize: `${feedbackFontSize}px` }}
            className={`flex h-full items-center overflow-hidden rounded-xl border px-2 py-1 font-medium leading-tight ${
              feedback.kind === 'error'
                ? 'border-[var(--status-rejected-border)] bg-[var(--status-rejected-bg)] text-[var(--status-rejected-fg)]'
                : feedback.kind === 'info'
                  ? 'border-[var(--status-waiting-border)] bg-[var(--status-waiting-bg)] text-[var(--status-waiting-fg)]'
                  : 'border-[var(--status-done-border)] bg-[var(--status-done-bg)] text-[var(--status-done-fg)]'
            }`}
          >
            <span className="line-clamp-2">{feedback.text}</span>
          </div>
        ) : null}
        </div>
      </div>

      {/* SESSION FLOOR */}
      {selectedEvent.kind === 'session' ? (
        <Card>
          <CardHeader className="flex-wrap gap-2">
            <h2 className="flex min-w-0 items-center gap-2 text-base font-bold">
              <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-green-500 motion-safe:animate-live-blink" />
              <span className="truncate">{selectedEvent.label}: Live Floor ({checkins.length})</span>
            </h2>
            <div className="flex max-w-full flex-nowrap gap-0.5 overflow-x-auto [&::-webkit-scrollbar]:hidden [scrollbar-width:none]">
              {(['all', 'waiting', 'shooting', 'done'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFloorFilter(f)}
                  className="min-h-11 shrink-0 px-1.5 text-[11px] font-semibold capitalize"
                >
                  <span className={`inline-flex h-7 items-center rounded-full px-2 transition-colors ${floorFilter === f ? 'bg-[var(--primary)] text-white' : 'bg-[var(--surface-2)] text-[var(--text-2)]'}`}>
                    {f === 'done' ? 'Completed' : f} ({checkins.filter((c) => f === 'all' || c.status === f).length})
                  </span>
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
                    <FloorQueueCard id={c.id} onNode={registerQueueNode} className="space-y-2.5 py-3">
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
                      <div className="floor-action-row">
                        <Button
                          className="floor-action floor-action-optional"
                          variant="ghost"
                          onClick={() => {
                            setAdjustTarget({ playerId: c.id, name: displayName });
                            setAdjustDelta(1);
                            setAdjustReason('');
                          }}
                          aria-label={`Adjust rounds for ${displayName}`}
                          title={`Edit ${displayName}`}
                        >
                          <Edit3 className="h-4 w-4 shrink-0" aria-hidden="true" /><span className="floor-action-label floor-action-optional-label">Edit</span>
                        </Button>
                        <Button
                          className="floor-action floor-action-required"
                          variant={c.status === 'shooting' ? 'primary' : 'secondary'}
                          haptic
                          disabled={c.roundsRemaining <= 0}
                          onClick={() => handleToggleStage(c, displayName)}
                        >
                          <Play className="h-4 w-4 shrink-0" aria-hidden="true" /><span className="floor-action-label">{c.status === 'shooting' ? 'Staged' : 'Stage'}</span>
                        </Button>
                        <Button
                          className="floor-action floor-action-required"
                          haptic
                          disabled={c.status !== 'shooting' || c.roundsRemaining <= 0}
                          onClick={() => handleMarkRound(c, displayName)}
                        >
                          <Play className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span className="floor-action-label">Mark {terminology.playUnitLabel}</span>
                        </Button>
                        <Button
                          className="floor-action floor-action-optional"
                          variant="ghost"
                          onClick={() => setRemoveTarget({
                              targetType: 'session_checkin',
                              eventId: selectedEvent.id,
                              playerId: c.id,
                              name: displayName,
                            })}
                          aria-label={`Remove ${displayName} from session`}
                          title={`Delete ${displayName}`}
                        >
                          <Trash2
                            className="h-4 w-4 shrink-0 text-[var(--status-rejected-fg)]"
                            aria-hidden="true"
                          /><span className="floor-action-label floor-action-optional-label">Delete</span>
                        </Button>
                        <Button className="floor-action floor-action-optional" variant="ghost" onClick={() => setUndoTarget({ kind: 'session', playerId: c.id, name: displayName })} aria-label={`Undo last round for ${displayName}`} title={`Undo for ${displayName}`}><Undo2 className="h-4 w-4 shrink-0" aria-hidden="true" /><span className="floor-action-label floor-action-optional-label">Undo</span></Button>
                      </div>
                    </FloorQueueCard>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      ) : (
        /* TOURNAMENT FLOOR */
        <Card>
          <CardHeader className="flex-col items-stretch gap-1.5">
            <h2 className="flex min-w-0 items-center gap-2 text-base font-bold">
              <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-green-500 motion-safe:animate-live-blink" />
              <span className="truncate">{selectedEvent.label}: Live Floor ({tEntries.length})</span>
            </h2>
            <div className="flex max-w-full flex-nowrap gap-0.5 overflow-x-auto [&::-webkit-scrollbar]:hidden [scrollbar-width:none]">
              {(['all', 'waiting', 'shooting', 'done'] as const).map((f) => <button key={f} type="button" onClick={() => setFloorFilter(f)} className="min-h-11 shrink-0 px-1.5 text-[11px] font-semibold"><span className={`inline-flex h-7 items-center rounded-full px-2 ${floorFilter === f ? 'bg-[var(--primary)] text-white' : 'bg-[var(--surface-2)] text-[var(--text-2)]'}`}>{f === 'done' ? 'Completed' : f[0].toUpperCase() + f.slice(1)} ({tournamentFilterCounts[f]})</span></button>)}
            </div>
          </CardHeader>
          <CardContent>
            {filteredTEntries.length === 0 ? (
              <p className="text-sm text-[var(--text-2)]">No players enrolled yet.</p>
            ) : (
              <div className="divide-y divide-[var(--border)]">
                {filteredTEntries.map((entry) => {
                  const p = playerMap.get(entry.id);
                  const displayName = p?.name ?? entry.id;
                  const total = selectedEvent.tournament.totalRoundsPerDay;
                  const todayState = getTodayTournamentState(entry);
                  const finished = todayState?.roundsUsedToday ?? entry.roundsUsedToday ?? 0;
                  const left = Math.max(0, total - finished);
                  const statusToday = entry.status === 'completed' ? entry.status : todayState?.status ?? entry.status;
                  const stagedToday = todayState?.staged ?? entry.staged;
                  const currentTierIdx = tTiers.findIndex(
                    (t) => t.id === entry.currentTierId
                  );
                  const isCompleted = statusToday === 'completed';
                  const roundsExhausted = !isCompleted && (statusToday === 'out_of_rounds_today' || left === 0);
                  const isFinished = isCompleted || roundsExhausted;
                  const challengeCount = attemptsLoaded[entry.id]
                    ? tournamentPassedChallenges.get(entry.id) ?? 0
                    : Math.min(tTiers.length, Math.max(0, currentTierIdx) + (isCompleted ? 1 : 0));
                  const disabled = statusToday !== 'active' || isFinished;
                  const attemptPending = Boolean(pendingAttempts[entry.id]);

                  return (
                    <FloorQueueCard id={entry.id} onNode={registerQueueNode} className="space-y-2.5 py-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="min-w-0 truncate font-semibold text-[var(--text)]">
                          {displayName}
                        </span>
                        <StatusChip
                          status={
                            isCompleted
                              ? 'done'
                              : roundsExhausted
                                ? 'waiting'
                              : stagedToday
                                ? 'shooting'
                                : 'waiting'
                          }
                          label={
                            isCompleted
                              ? 'Completed'
                              : roundsExhausted
                                ? 'Out of rounds today'
                              : stagedToday
                                ? 'Shooting'
                                : 'Waiting'
                          }
                        />
                      </div>

                      <div className="grid grid-cols-4 divide-x divide-[var(--border)] text-center">
                        <div className="min-w-0 px-0.5">
                          <div className="text-sm font-bold text-[var(--text)]">{finished} / {total}</div>
                          <div className="text-[11px] text-[var(--text-2)]">Rounds</div>
                        </div>
                        <div className="min-w-0 px-0.5">
                          <div className="text-sm font-bold text-[var(--text)]">{challengeCount}</div>
                          <div className="text-[11px] text-[var(--text-2)]">Challenges</div>
                        </div>
                        <div className="min-w-0 px-0.5">
                          <div className="text-sm font-bold text-[var(--text)]">{entry.failedCount ?? 0}</div>
                          <div className="text-[11px] text-[var(--text-2)]">Failed</div>
                        </div>
                        <div className="min-w-0 px-0.5">
                          <div className="truncate text-sm font-bold text-[var(--text)]" aria-label={`Score ${tournamentScores.get(entry.id) ?? '0'}`}>
                            {tournamentScores.get(entry.id) ?? '0'}
                          </div>
                          <div className="text-[11px] text-[var(--text-2)]">Score</div>
                        </div>
                      </div>

                      {/* Horizontally scrollable challenge checkpoints */}
                      {tTiers.length > 0 ? (
                        <div className={`challenge-checkpoint-viewport snap-x snap-mandatory py-1 ${tTiers.length > 5 ? 'challenge-checkpoint-viewport--five-mobile' : ''}`}>
                          <div
                            className={`challenge-checkpoint-track ${tTiers.length > 5 ? 'challenge-checkpoint-track--five-mobile' : ''}`}
                            style={{
                              width: tTiers.length > 5 ? `${tTiers.length * 20}%` : '100%',
                              gridTemplateColumns: `repeat(${tTiers.length}, minmax(0, 1fr))`,
                              '--checkpoint-center': '12px',
                              '--checkpoint-inset': `${50 / tTiers.length}%`,
                            } as CSSProperties}
                          >
                          {tTiers.map((t, idx) => {
                            const isPassed =
                              isCompleted || (currentTierIdx >= 0 && idx < currentTierIdx);
                            const isActive = !isFinished && idx === currentTierIdx;
                            return (
                              <div key={t.id} className="challenge-checkpoint snap-start gap-1">
                                <span
                                  className={`inline-flex h-6 w-6 items-center justify-center rounded-full ring-2 ring-[var(--card)] ${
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

                      {isCompleted ? (
                        <div className="flex items-center justify-center gap-1.5 text-center text-xs font-semibold text-[var(--status-done-fg)]">
                          <Trophy className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span>All challenges completed</span>
                        </div>
                      ) : roundsExhausted ? (
                        <div className="rounded-xl border border-[var(--status-waiting-border)] bg-[var(--status-waiting-bg)] px-3 py-2 text-center text-xs font-semibold text-[var(--status-waiting-fg)]">
                          Out of rounds today. The current challenge is not completed.
                        </div>
                      ) : currentTierIdx >= 0 ? (
                        <div className="rounded-xl border border-[var(--status-shooting-border)] bg-[var(--status-shooting-bg)] px-3 py-2 text-xs text-[var(--status-shooting-fg)]">
                          <div className="font-bold">{tTiers[currentTierIdx].name}</div>
                          <div className="opacity-90">Rule: {tTiers[currentTierIdx].ruleText}</div>
                        </div>
                      ) : null}

                      {/* Button order: Stage, Pass, Fail, Undo */}
                      <div className="floor-action-row">
                        <Button className="floor-action floor-action-required"
                          variant={stagedToday ? 'primary' : 'secondary'}
                          haptic
                          disabled={disabled || attemptPending}
                          onClick={() =>
                            handleTournamentAttempt(
                              entry,
                              stagedToday ? 'unstage' : 'stage'
                            )
                          }
                        >
                          <Play className="h-4 w-4 shrink-0" aria-hidden="true" /><span className="floor-action-label">{entry.staged ? 'Staged' : 'Stage'}</span>
                        </Button>
                        <Button className="floor-action floor-action-required"
                          haptic
                          disabled={disabled || !stagedToday || attemptPending}
                          onClick={() => handleTournamentAttempt(entry, 'pass')}
                        >
                          <Check className="h-4 w-4 shrink-0" aria-hidden="true" /><span className="floor-action-label">Pass</span>
                        </Button>
                        <Button className="floor-action floor-action-required"
                          variant="danger"
                          disabled={disabled || !stagedToday || attemptPending}
                          onClick={() => handleTournamentAttempt(entry, 'fail')}
                        >
                          <XCircle className="h-4 w-4 shrink-0" aria-hidden="true" /><span className="floor-action-label">Fail</span>
                        </Button>
                        <Button className="floor-action floor-action-optional"
                          variant="ghost"
                          disabled={attemptPending}
                          onClick={() => setUndoTarget({ kind: 'tournament', entry, name: displayName })}
                          aria-label="Undo last attempt"
                          title={`Undo last attempt for ${displayName}`}
                        >
                          <Undo2 className="h-4 w-4 shrink-0" aria-hidden="true" /><span className="floor-action-label floor-action-optional-label">Undo</span>
                        </Button>
                      </div>
                    </FloorQueueCard>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Adjust Rounds Sheet */}
      <BottomSheet
        open={enrollOpen}
        onClose={() => setEnrollOpen(false)}
        title={`Enroll players in ${selectedEvent?.label ?? 'event'}`}
      >
        <div className="space-y-3">
          <label className="flex min-h-11 items-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3">
            <Search className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
            <input aria-label="Search registered players" value={enrollSearch} onChange={(e) => setEnrollSearch(e.target.value)} className="min-w-0 flex-1 bg-transparent outline-none" placeholder="Search players" />
          </label>
          <div className={`flex min-h-6 items-center ${eligibleFilteredPlayers.length === 0 ? 'opacity-60' : ''}`}>
            <input
              type="checkbox"
              aria-label={enrollSearch ? 'Select all matching available players' : 'Select all available players'}
              checked={allEligibleSelected}
              disabled={eligibleFilteredPlayers.length === 0}
              onChange={(event) => {
                const visibleIds = new Set(eligibleFilteredPlayers.map((player) => player.id));
                setSelectedPlayers((current) => event.target.checked
                  ? [...new Set([...current, ...visibleIds])]
                  : current.filter((id) => !visibleIds.has(id))
                );
              }}
            />
          </div>
          <div className="max-h-72 divide-y divide-[var(--border)] overflow-y-auto">
            {filteredPlayers.map((p) => {
              const alreadyAdded = selectedEvent?.kind === 'session' ? checkins.some((c) => c.id === p.id) : tEntries.some((e) => e.id === p.id);
              return <label key={p.id} className={`flex min-h-11 items-center gap-3 py-2 text-sm ${alreadyAdded ? 'opacity-50' : ''}`}><input type="checkbox" disabled={alreadyAdded} checked={alreadyAdded || selectedPlayers.includes(p.id)} onChange={(e) => setSelectedPlayers((current) => e.target.checked ? [...current, p.id] : current.filter((id) => id !== p.id))} /><span className="min-w-0 flex-1 truncate">{p.name}{alreadyAdded ? ' (already added)' : ''}</span></label>;
            })}
          </div>
          <div className="flex justify-center sm:justify-end"><Button className="w-full max-w-full rounded-full px-5 sm:w-auto" disabled={busy || selectedPlayers.length === 0} onClick={() => void handleEnroll()}>{busy ? 'Enrolling…' : `Enroll ${selectedPlayers.length || ''}`}</Button></div>
        </div>
      </BottomSheet>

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
            <CancelFormButton onDiscard={() => setAdjustTarget(null)} />
            <Button type="submit" haptic disabled={busy}>
              Apply Adjustment
            </Button>
          </div>
        </form>
      </BottomSheet>

      <ConfirmDialog
        open={Boolean(undoTarget)}
        onClose={() => setUndoTarget(null)}
        title="Undo last action?"
        message={`Undo the latest ${undoTarget?.kind === 'session' ? 'round' : 'tournament attempt'} for ${undoTarget?.name ?? 'this player'}?`}
        onConfirm={confirmUndo}
      />

      {/* Remove Player Confirmation */}
      <CenteredDialog
        open={Boolean(removeTarget)}
        onClose={() => setRemoveTarget(null)}
        title="Remove Player?"
        actions={(
          <div className="flex flex-wrap justify-center gap-2">
            <Button className="min-w-28 rounded-full px-4" variant="secondary" onClick={() => setRemoveTarget(null)}>
              No
            </Button>
            <Button
              className="min-w-28 rounded-full px-4"
              variant="danger"
              onClick={withUpdateProtection(async () => {
                if (!removeTarget) return;
                const fn = httpsCallable(functions, 'adminRemoveFromEvent');
                await fn({
                  sportId: activeSportId,
                  targetType: removeTarget.targetType,
                  eventId: removeTarget.eventId,
                  playerId: removeTarget.playerId,
                });
                setRemoveTarget(null);
              })}
            >
              Remove
            </Button>
          </div>
        )}
      >
        <p className="text-sm text-[var(--text-2)]">
          Remove <strong>{removeTarget?.name}</strong> from this event?
        </p>
      </CenteredDialog>
    </div>
  );
}

