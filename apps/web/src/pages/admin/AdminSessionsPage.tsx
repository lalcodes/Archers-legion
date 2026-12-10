import { withUpdateProtection } from '../../lib/updateProtection';
import { CancelFormButton, ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Plus, Minus, Play, Square, XCircle, Pencil, Search, Calendar } from 'lucide-react';
import { ZodError } from 'zod';
import {
  CheckinRecord,
  formatDateDDMMYYYY,
  PlayerRecord,
  SessionRecord,
  SessionStatus,
} from '@archers-legion/shared';
import { useSportProfile } from '../../modules/SportProfileContext';
import {
  createSession,
  subscribeSessions,
  updateSession,
} from '../../repositories/sessionsRepository';
import { listPlayers, subscribeSessionCheckins } from '../../repositories/checkinRepository';
import { Card, CardContent, CardHeader } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { StatusChip, type StatusKind } from '../../components/ui/StatusChip';
import { BottomSheet } from '../../components/ui/BottomSheet';
import { CenteredDialog } from '../../components/ui/CenteredDialog';
import { Skeleton, StateView } from '../../components/ui/StateView';

function statusToChip(status: SessionStatus): { kind: StatusKind; label: string } {
  switch (status) {
    case 'open':
      return { kind: 'shooting', label: 'Live' };
    case 'closed':
      return { kind: 'done', label: 'Closed' };
    case 'cancelled':
      return { kind: 'rejected', label: 'Cancelled' };
    default:
      return { kind: 'waiting', label: 'Scheduled' };
  }
}

export function AdminSessionsPage({
  onOpenLiveFloor,
}: {
  onOpenLiveFloor?: (sessionId: string) => void;
}) {
  const { activeSportId, activeModule } = useSportProfile();
  const { terminology } = activeModule.base.config;

  const [sessions, setSessions] = useState<SessionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [searchText, setSearchText] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const dateInputRef = useRef<HTMLInputElement | null>(null);
  const cardsRef = useRef<HTMLDivElement | null>(null);
  const [cardIndex, setCardIndex] = useState(0);
  const [selectedSessionId, setSelectedSessionId] = useState<string>('');
  const [dashboardCheckins, setDashboardCheckins] = useState<CheckinRecord[]>([]);
  const [players, setPlayers] = useState<PlayerRecord[]>([]);
  const [cancelTarget, setCancelTarget] = useState<SessionRecord | null>(null);
  const [closeConfirmTarget, setCloseConfirmTarget] = useState<SessionRecord | null>(null);

  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<SessionRecord | null>(null);
  const [name, setName] = useState('');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [startTime, setStartTime] = useState('07:00');
  const [endTime, setEndTime] = useState('09:00');
  const [roundsPerPlayer, setRoundsPerPlayer] = useState('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setLoading(true);
    const unsub = subscribeSessions(
      activeSportId,
      (items) => {
        setSessions(items);
        setLoading(false);
        setError(null);
      },
      () => {
        setError('Unable to load sessions.');
        setLoading(false);
      }
    );
    void listPlayers(activeSportId).then(setPlayers);
    return () => unsub();
  }, [activeSportId]);

  const playerMap = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);

  useEffect(() => {
    if (!selectedSessionId) {
      setDashboardCheckins([]);
      return;
    }
    return subscribeSessionCheckins(
      activeSportId,
      selectedSessionId,
      (items) => setDashboardCheckins(items),
      () => {}
    );
  }, [activeSportId, selectedSessionId]);

  const filteredSessions = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    const list = sessions.filter((s) => {
      if (dateFilter && s.date !== dateFilter) return false;
      if (q && !s.name.toLowerCase().includes(q) && !formatDateDDMMYYYY(s.date).includes(q)) {
        return false;
      }
      return true;
    });
    return [...list].sort((a, b) => {
      const aCreated = a.createdAt as { toMillis?: () => number } | undefined;
      const bCreated = b.createdAt as { toMillis?: () => number } | undefined;
      const aTime = typeof aCreated?.toMillis === 'function' ? aCreated.toMillis() : 0;
      const bTime = typeof bCreated?.toMillis === 'function' ? bCreated.toMillis() : 0;
      return bTime - aTime || b.id.localeCompare(a.id);
    });
  }, [sessions, searchText, dateFilter]);

  useEffect(() => {
    if (
      filteredSessions.length > 0 &&
      !filteredSessions.some((s) => s.id === selectedSessionId)
    ) {
      setSelectedSessionId(filteredSessions[0].id);
    }
  }, [filteredSessions, selectedSessionId]);

  useEffect(() => {
    setCardIndex(0);
    if (cardsRef.current) cardsRef.current.scrollLeft = 0;
  }, [filteredSessions.map((session) => session.id).join('|')]);

  const selectedSession = useMemo(
    () => sessions.find((s) => s.id === selectedSessionId) ?? null,
    [sessions, selectedSessionId]
  );

  const openCreate = () => {
    setEditing(null);
    setName('');
    setDate(new Date().toISOString().slice(0, 10));
    setStartTime('07:00');
    setEndTime('09:00');
    setRoundsPerPlayer('');
    setNotes('');
    setFormError(null);
    setSheetOpen(true);
  };

  const openEdit = (session: SessionRecord) => {
    setEditing(session);
    setName(session.name);
    setDate(session.date);
    setStartTime(session.startTime);
    setEndTime(session.endTime);
    setRoundsPerPlayer(String(session.roundsPerPlayer));
    setNotes(session.notes);
    setFormError(null);
    setSheetOpen(true);
  };

  const handleSave = withUpdateProtection(async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    try {
      const trimmedName = name.trim().toLowerCase();
      const duplicate = sessions.some(
        (s) => s.id !== editing?.id && s.name.trim().toLowerCase() === trimmedName
      );
      if (duplicate) {
        setFormError('A session with this name already exists.');
        setSaving(false);
        return;
      }

      const parsedRounds = Number(roundsPerPlayer);
      if (!roundsPerPlayer.trim() || Number.isNaN(parsedRounds)) {
        setFormError(
          `Please enter the number of ${terminology.playUnitPlural.toLowerCase()} per player.`
        );
        setSaving(false);
        return;
      }
      if (editing) {
        await updateSession(activeSportId, editing.id, {
          name,
          date,
          startTime,
          endTime,
          roundsPerPlayer: parsedRounds,
          notes,
        });
      } else {
        await createSession(activeSportId, {
          name,
          date,
          startTime,
          endTime,
          roundsPerPlayer: parsedRounds,
          notes,
          status: 'scheduled',
        });
      }
      setSheetOpen(false);
    } catch (err: unknown) {
      if (err instanceof ZodError) {
        setFormError(err.issues[0]?.message ?? 'Please check your inputs and try again.');
      } else {
        setFormError(
          err instanceof Error ? err.message : 'Could not save session. Please try again.'
        );
      }
    } finally {
      setSaving(false);
    }
  });

  const handleStatusChange = withUpdateProtection(async (session: SessionRecord, status: SessionStatus) => {
    await updateSession(activeSportId, session.id, { status });
  });

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-xl font-bold tracking-tight">Sessions</h1>
        <Button haptic onClick={openCreate} className="h-11 w-11 rounded-full p-0" aria-label="New session" title="New session">
          <Plus className="h-4 w-4" aria-hidden="true" />
        </Button>
      </div>

      {loading ? (
        <div className="space-y-3">
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-28 w-full" />
        </div>
      ) : error ? (
        <StateView kind="error" title="Error loading sessions" description={error} />
      ) : sessions.length === 0 ? (
        <StateView
          kind="empty"
          title="No training sessions yet"
          description="Create your first session so players can see upcoming times live."
          action={
            <Button onClick={openCreate}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Create Session
            </Button>
          }
        />
      ) : (
        <div className="space-y-4">
          {/* Search & Calendar Icon Filter on same line */}
          <div className="flex items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <Search
                className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-[var(--text-muted)]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Search sessions..."
                className="min-h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] pr-3 pl-9 text-sm"
              />
            </div>
            <div className="relative shrink-0">
              <input
                ref={dateInputRef}
                type="date"
                value={dateFilter}
                onChange={(e) => setDateFilter(e.target.value)}
                aria-label="Filter by date"
                className="sr-only"
              />
              <Button
                variant={dateFilter ? 'primary' : 'secondary'}
                className="h-11 w-11 rounded-full border border-[var(--border-strong)] p-0"
                onClick={() => {
                  const el = dateInputRef.current;
                  if (el && typeof el.showPicker === 'function') {
                    el.showPicker();
                  } else {
                    el?.click();
                  }
                }}
                aria-label="Pick date filter"
              >
                <Calendar className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
            {dateFilter ? (
              <Button variant="ghost" onClick={() => setDateFilter('')}>
                Clear
              </Button>
            ) : null}
          </div>

          {/* Section 1: Session Cards (1 card per slide, swipeable horizontally) */}
          <section className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold tracking-tight">Session Cards</h2>
              {filteredSessions.length > 0 ? (
                <span className="text-xs text-[var(--text-muted)]">
                  {Math.min(cardIndex + 1, filteredSessions.length)}/{filteredSessions.length}{' '}
                  {filteredSessions.length === 1 ? 'session' : 'sessions'}
                </span>
              ) : null}
            </div>
            <p className="text-xs text-[var(--text-muted)]">Swipe through to select cards.</p>
            <div
              ref={cardsRef}
              onScroll={(event) => {
                const width = event.currentTarget.clientWidth;
                const stride = width + 12;
                if (stride > 0) setCardIndex(Math.round(event.currentTarget.scrollLeft / stride));
              }}
              className="flex snap-x snap-mandatory gap-3 overflow-x-auto pb-2"
            >
              {filteredSessions.map((session) => {
                const chip = statusToChip(session.status);
                const isSelected = session.id === selectedSessionId;
                return (
                  <Card
                    key={session.id}
                    className={`w-full min-w-0 shrink-0 snap-center ${
                      isSelected ? 'border-2 border-[var(--sport-accent)]' : ''
                    }`}
                  >
                    <CardHeader className="min-w-0 gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedSessionId(session.id)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="truncate text-base font-bold hover:underline">
                          {session.name || formatDateDDMMYYYY(session.date)}
                        </div>
                        <div className="text-xs text-[var(--text-muted)]">
                          {formatDateDDMMYYYY(session.date)} · {session.startTime} –{' '}
                          {session.endTime} · {session.roundsPerPlayer}{' '}
                          {terminology.playUnitPlural}
                        </div>
                      </button>
                      <StatusChip status={chip.kind} label={chip.label} />
                    </CardHeader>
                    <CardContent className="space-y-3">
                      {session.notes ? (
                        <p className="text-xs text-[var(--text-muted)]">{session.notes}</p>
                      ) : null}
                      <div className="flex w-full flex-nowrap items-center justify-center gap-1 sm:gap-2">
                        {session.status === 'scheduled' ? (
                          <Button className="min-w-0 flex-1 basis-0 gap-0.5 whitespace-nowrap rounded-full px-0.5 text-[11px] shadow-sm sm:gap-1.5 sm:px-3 sm:text-xs"
                            haptic
                            onClick={() => handleStatusChange(session, 'open')}
                          >
                            <Play className="h-3 w-3 shrink-0 sm:h-4 sm:w-4" aria-hidden="true" />
                            Open
                          </Button>
                        ) : null}
                        {session.status === 'open' ? (
                          <>
                            <Button className="min-w-0 flex-1 basis-0 gap-0.5 whitespace-nowrap rounded-full px-0 text-[11px] shadow-sm sm:gap-1.5 sm:px-2 sm:text-xs" onClick={() => onOpenLiveFloor?.(session.id)}>
                              <Play className="h-3 w-3 shrink-0 sm:h-4 sm:w-4" aria-hidden="true" />
                              Go to Floor
                            </Button>
                            <Button className="min-w-0 flex-1 basis-0 gap-0.5 whitespace-nowrap px-0 text-[11px] text-[var(--status-rejected-fg)] hover:bg-[var(--status-rejected-bg)] sm:gap-1.5 sm:px-2 sm:text-xs"
                              haptic
                              variant="ghost"
                              onClick={() => setCloseConfirmTarget(session)}
                            >
                              <Square className="h-3 w-3 shrink-0 sm:h-4 sm:w-4" aria-hidden="true" />
                              Close
                            </Button>
                          </>
                        ) : null}
                        {session.status !== 'cancelled' && session.status !== 'closed' ? (
                          <Button className="min-w-0 flex-1 basis-0 gap-0.5 whitespace-nowrap px-0 text-[11px] sm:gap-1.5 sm:px-2 sm:text-xs" variant="ghost" onClick={() => openEdit(session)}>
                            <Pencil className="h-3 w-3 shrink-0 sm:h-4 sm:w-4" aria-hidden="true" />
                            Edit
                          </Button>
                        ) : null}
                        {session.status === 'scheduled' ? (
                          <Button className="min-w-0 flex-1 basis-0 gap-0.5 whitespace-nowrap px-0 text-[11px] text-[var(--status-rejected-fg)] hover:bg-[var(--status-rejected-bg)] sm:gap-1.5 sm:px-2 sm:text-xs"
                            variant="ghost"
                            onClick={() => setCancelTarget(session)}
                          >
                            <XCircle className="h-3 w-3 shrink-0 sm:h-4 sm:w-4" aria-hidden="true" />
                            Cancel
                          </Button>
                        ) : null}
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </section>

          <hr className="border-[var(--border)]" />

          {/* Section 2: Session Dashboard (always shown, including live) */}
          <section className="space-y-2">
            <h2 className="text-sm font-bold tracking-tight">Session Dashboard</h2>
            {selectedSession ? (
              <Card>
                <CardHeader className="min-w-0 gap-2">
                  <div className="min-w-0 flex-1">
                    <h3 className="truncate text-base font-bold">
                      {selectedSession.name || formatDateDDMMYYYY(selectedSession.date)}
                    </h3>
                    <p className="text-xs text-[var(--text-muted)]">
                      {formatDateDDMMYYYY(selectedSession.date)} · {dashboardCheckins.length}{' '}
                      player(s)
                    </p>
                  </div>
                  <StatusChip
                    status={statusToChip(selectedSession.status).kind}
                    label={statusToChip(selectedSession.status).label}
                  />
                </CardHeader>
                <CardContent>
                  {dashboardCheckins.length === 0 ? (
                    <p className="text-sm text-[var(--text-muted)]">No players in this session.</p>
                  ) : (
                    <div className="divide-y divide-[var(--border)]">
                      {dashboardCheckins.map((c) => (
                        <div key={c.id} className="flex items-center justify-between py-2 text-sm">
                          <span className="truncate font-medium">
                            {playerMap.get(c.id)?.name ?? c.id}
                          </span>
                          <span className="shrink-0 text-[var(--text-muted)]">
                            {c.roundsPlayed} / {c.roundsAllotted} {terminology.playUnitPlural}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            ) : null}
          </section>
        </div>
      )}

      <BottomSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title={editing ? 'Edit Session' : 'Create Session'}
        centered
        actions={(
          <div className="flex flex-wrap justify-center gap-2">
            <CancelFormButton className="min-w-28 rounded-full px-4" onDiscard={() => setSheetOpen(false)} />
            <Button className="min-w-28 rounded-full px-4" type="submit" form="session-form" haptic disabled={saving}>
              {saving ? 'Saving...' : editing ? 'Save Changes' : 'Create Session'}
            </Button>
          </div>
        )}
      >
        <form id="session-form" onSubmit={handleSave} className="space-y-4">
          {formError ? (
            <div
              role="alert"
              className="rounded-xl border border-[var(--status-rejected-border)] bg-[var(--status-rejected-bg)] px-3 py-2 text-sm text-[var(--status-rejected-fg)]"
            >
              {formError}
            </div>
          ) : null}

          <div>
            <label className="mb-1 block text-sm font-medium" htmlFor="sess-name">
              Session name
            </label>
            <input
              id="sess-name"
              type="text"
              required
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Morning Practice"
              className="min-h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3"
            />
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium" htmlFor="sess-date">
              Date
            </label>
            <input
              id="sess-date"
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="min-h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-sm font-medium" htmlFor="sess-start">
                Start time
              </label>
              <input
                id="sess-start"
                type="time"
                required
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="min-h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium" htmlFor="sess-end">
                End time
              </label>
              <input
                id="sess-end"
                type="time"
                required
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="min-h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium" htmlFor="sess-rounds">
              {terminology.playUnitPlural} per player
            </label>
            <div className="flex items-center gap-2">
            <Button type="button" variant="secondary" aria-label="Decrease rounds per player" title="Decrease rounds" className="h-11 w-11 shrink-0 p-0" onClick={() => setRoundsPerPlayer((v) => String(Math.max(1, Number(v || 1) - 1)))}><Minus className="h-4 w-4" aria-hidden="true" /></Button>
            <input
              id="sess-rounds"
              type="text"
              inputMode="numeric"
              value={roundsPerPlayer}
              onChange={(e) => { const digits = e.target.value.replace(/\D/g, ''); setRoundsPerPlayer(digits ? String(Number(digits)) : ''); }}
              placeholder={`Enter ${terminology.playUnitPlural.toLowerCase()} per player`}
              className="min-h-11 min-w-0 flex-1 rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3"
            />
            <Button type="button" variant="secondary" aria-label="Increase rounds per player" title="Increase rounds" className="h-11 w-11 shrink-0 p-0" onClick={() => setRoundsPerPlayer((v) => String(v ? Number(v) + 1 : 1))}><Plus className="h-4 w-4" aria-hidden="true" /></Button>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium" htmlFor="sess-notes">
              Notes (optional)
            </label>
            <textarea
              id="sess-notes"
              rows={2}
              maxLength={500}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] p-3"
            />
          </div>

        </form>
      </BottomSheet>

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title="Cancel session?"
        message={`Cancel ${cancelTarget?.name ?? 'this session'}?`}
        confirmLabel="Cancel session"
        dismissLabel="Keep session"
        onClose={() => setCancelTarget(null)}
        onConfirm={async () => { if (cancelTarget) await handleStatusChange(cancelTarget, 'cancelled'); }}
      />

      {/* Close Session Confirmation */}
      <CenteredDialog
        open={Boolean(closeConfirmTarget)}
        onClose={() => setCloseConfirmTarget(null)}
        title="Close Session?"
        actions={(
          <div className="flex justify-center gap-2">
            <Button className="rounded-full px-4" variant="secondary" onClick={() => setCloseConfirmTarget(null)}>
              No
            </Button>
            <Button
              className="rounded-full px-4"
              variant="danger"
              onClick={async () => {
                if (!closeConfirmTarget) return;
                await handleStatusChange(closeConfirmTarget, 'closed');
                setCloseConfirmTarget(null);
              }}
            >
              Close Session
            </Button>
          </div>
        )}
      >
        <p className="text-sm text-[var(--text-muted)]">
          Are you sure you want to close{' '}
          <strong>{closeConfirmTarget?.name || 'this session'}</strong>? Players will no longer
          be able to check in or record rounds.
        </p>
      </CenteredDialog>
    </div>
  );
}
