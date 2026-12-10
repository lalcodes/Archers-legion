import { CancelFormButton } from '../../components/ui/ConfirmDialog';
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from 'react';
import { Calendar, CheckCircle2, QrCode, Search, Trash2, Trophy, Upload, UserPlus } from 'lucide-react';
import { httpsCallable } from 'firebase/functions';
import {
  CheckinRecord,
  formatDateDDMMYYYY,
  PlayerRecord,
  SessionRecord,
  TournamentEntryRecord,
  TournamentRecord,
} from '@archers-legion/shared';
import { functions } from '../../lib/firebase';
import { useSportProfile } from '../../modules/SportProfileContext';
import { subscribeSessions } from '../../repositories/sessionsRepository';
import {
  enrollPlayerInTournament,
  subscribeTournamentEntries,
  subscribeTournaments,
} from '../../repositories/tournamentsRepository';
import {
  checkInPlayer,
  createOrGetWalkInPlayer,
  defaultTicketResolver,
  importTicketsCsv,
  listPlayers,
  subscribeSessionCheckins,
} from '../../repositories/checkinRepository';
import { Card, CardContent, CardHeader } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { CenteredDialog } from '../../components/ui/CenteredDialog';
import { StatusChip } from '../../components/ui/StatusChip';
import { BottomSheet } from '../../components/ui/BottomSheet';
import { Skeleton, StateView } from '../../components/ui/StateView';
import { triggerHaptic } from '../../lib/utils';
import { useTransientFeedback } from '../../components/ui/useTransientFeedback';

const LazyQrScannerView = lazy(() =>
  import('../../components/checkin/QrScannerView').then((m) => ({
    default: m.QrScannerView,
  }))
);

type ActiveEvent =
  | { kind: 'session'; id: string; label: string; session: SessionRecord }
  | { kind: 'tournament'; id: string; label: string; tournament: TournamentRecord };

export function AdminPlayersPage() {
  const { activeSportId } = useSportProfile();
  const [players, setPlayers] = useState<PlayerRecord[]>([]);
  const [openSessions, setOpenSessions] = useState<SessionRecord[]>([]);
  const [liveTournaments, setLiveTournaments] = useState<TournamentRecord[]>([]);
  const [selectedEventKey, setSelectedEventKey] = useState<string>('');
  const [sessionCheckins, setSessionCheckins] = useState<CheckinRecord[]>([]);
  const [tournamentEntries, setTournamentEntries] = useState<TournamentEntryRecord[]>([]);
  const [searchText, setSearchText] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [removeBusy, setRemoveBusy] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [feedback, setFeedback] = useTransientFeedback<{ kind: 'success' | 'info' | 'error'; text: string }>();

  const [qrOpen, setQrOpen] = useState(false);
  const [eventPickerAction, setEventPickerAction] = useState<'qr' | 'walkin' | null>(null);
  const [walkInOpen, setWalkInOpen] = useState(false);
  const [csvOpen, setCsvOpen] = useState(false);
  const [walkInName, setWalkInName] = useState('');
  const [walkInPhone, setWalkInPhone] = useState('+91');
  const [csvText, setCsvText] = useState('');

  const [removeTarget, setRemoveTarget] = useState<{
    targetType: 'session_checkin' | 'tournament_entry' | 'registered_player';
    eventId?: string;
    playerId: string;
    name: string;
  } | null>(null);

  const refreshPlayers = useCallback(async () => {
    const list = await listPlayers(activeSportId);
    setPlayers(list);
  }, [activeSportId]);

  useEffect(() => {
    setLoading(true);
    const unsub = subscribeSessions(
      activeSportId,
      (items) => setOpenSessions(items.filter((s) => s.status === 'open')),
      () => { }
    );
    const unsubT = subscribeTournaments(
      activeSportId,
      (items) => setLiveTournaments(items.filter((t) => t.status === 'live')),
      () => { }
    );
    void refreshPlayers().finally(() => setLoading(false));
    return () => {
      unsub();
      unsubT();
    };
  }, [activeSportId, refreshPlayers]);

  const activeEvents = useMemo<ActiveEvent[]>(() => {
    return [
      ...openSessions.map((s) => ({
        kind: 'session' as const,
        id: s.id,
        label: `Session: ${s.name || formatDateDDMMYYYY(s.date)}`,
        session: s,
      })),
      ...liveTournaments.map((t) => ({
        kind: 'tournament' as const,
        id: t.id,
        label: `Tournament: ${t.name}`,
        tournament: t,
      })),
    ];
  }, [openSessions, liveTournaments]);

  useEffect(() => {
    if (activeEvents.length === 0) {
      setSelectedEventKey('');
      return;
    }
    if (activeEvents.length === 1) {
      setSelectedEventKey(`${activeEvents[0].kind}:${activeEvents[0].id}`);
      return;
    }
    setSelectedEventKey('');
  }, [activeEvents]);

  const selectedEvent = useMemo(
    () => activeEvents.find((e) => `${e.kind}:${e.id}` === selectedEventKey) ?? null,
    [activeEvents, selectedEventKey]
  );

  useEffect(() => {
    if (!selectedEvent) {
      setSessionCheckins([]);
      setTournamentEntries([]);
      return;
    }
    if (selectedEvent.kind === 'session') {
      setTournamentEntries([]);
      return subscribeSessionCheckins(
        activeSportId,
        selectedEvent.id,
        (items) => setSessionCheckins(items),
        () => { }
      );
    }
    setSessionCheckins([]);
    return subscribeTournamentEntries(
      activeSportId,
      selectedEvent.id,
      setTournamentEntries
    );
  }, [activeSportId, selectedEvent]);

  const playerMap = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);

  const checkedInList = useMemo(() => {
    if (!selectedEvent) return [];
    if (selectedEvent.kind === 'session') {
      return sessionCheckins.map((c) => ({
        playerId: c.id,
        name: playerMap.get(c.id)?.name ?? c.id,
        status: c.status,
      }));
    }
    return tournamentEntries.map((e) => ({
      playerId: e.id,
      name: playerMap.get(e.id)?.name ?? e.id,
      status: e.status,
    }));
  }, [selectedEvent, sessionCheckins, tournamentEntries, playerMap]);

  const checkedInIds = useMemo(
    () => new Set(checkedInList.map((c) => c.playerId)),
    [checkedInList]
  );

  // Registered players sorted alphabetically
  const sortedRegisteredPlayers = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    const list = q
      ? players.filter((p) => p.name.toLowerCase().includes(q) || p.phone.includes(q))
      : players;
    return [...list].sort((a, b) => a.name.localeCompare(b.name));
  }, [players, searchText]);

  const canAdmit = activeEvents.length > 0;

  const openAdmitAction = (action: 'qr' | 'walkin') => {
    if (selectedEvent) {
      if (action === 'qr') setQrOpen(true);
      else setWalkInOpen(true);
      return;
    }
    setEventPickerAction(action);
  };

  const admitToSelectedEvent = useCallback(
    async (
      player: { id: string; name: string; uid: string | null },
      method: 'qr' | 'manual',
      ticketRef: string | null
    ) => {
      if (!selectedEvent) return;
      if (selectedEvent.kind === 'session') {
        const outcome = await checkInPlayer(activeSportId, {
          sessionId: selectedEvent.id,
          playerId: player.id,
          playerUid: player.uid,
          method,
          ticketRef,
          roundsAllotted: selectedEvent.session.roundsPerPlayer,
        });
        triggerHaptic(16);
        setFeedback({
          kind: outcome.status === 'already_checked_in' ? 'info' : 'success',
          text:
            outcome.status === 'already_checked_in'
              ? `${player.name} is already in this session.`
              : `Admitted ${player.name} to ${selectedEvent.label}.`,
        });
      } else {
        await enrollPlayerInTournament(activeSportId, selectedEvent.id, player.id);
        triggerHaptic(16);
        setFeedback({
          kind: 'success',
          text: `Admitted ${player.name} to ${selectedEvent.label}.`,
        });
      }
    },
    [activeSportId, selectedEvent]
  );

  const handleQrDecoded = useCallback(
    async (rawPayload: string) => {
      if (!selectedEvent) return;
      const res = await defaultTicketResolver.resolve(rawPayload, {
        sportId: activeSportId,
        sessionId: selectedEvent.id,
      });
      if (!res.ok) {
        triggerHaptic([30, 40, 30]);
        setFeedback({ kind: 'error', text: res.reason });
        return;
      }
      await admitToSelectedEvent(
        { id: res.playerId, name: res.name, uid: res.uid },
        'qr',
        res.ticketRef
      );
      setQrOpen(false);
      void refreshPlayers();
    },
    [activeSportId, admitToSelectedEvent, refreshPlayers, selectedEvent]
  );

  const handleWalkInSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canAdmit) return;
    setBusy(true);
    try {
      const { player } = await createOrGetWalkInPlayer(activeSportId, {
        name: walkInName,
        phone: walkInPhone,
      });
      await admitToSelectedEvent(player, 'manual', null);
      setWalkInOpen(false);
      setWalkInName('');
      setWalkInPhone('+91');
      await refreshPlayers();
    } catch (err: unknown) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Invalid player details.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCsvSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedEvent || selectedEvent.kind !== 'session') return;
    setBusy(true);
    try {
      const { imported, errors } = await importTicketsCsv(
        activeSportId,
        selectedEvent.id,
        csvText
      );
      await refreshPlayers();
      setCsvOpen(false);
      setCsvText('');
      setFeedback({
        kind: errors.length > 0 ? 'info' : 'success',
        text: `Imported ${imported} ticket(s)${errors.length > 0 ? ` (${errors.length} skipped)` : ''}.`,
      });
    } catch {
      setFeedback({ kind: 'error', text: 'Failed to import CSV.' });
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <Skeleton className="h-44 w-full" />;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Players</h1>
          {!canAdmit ? (
            <p className="text-sm text-[var(--status-rejected-fg)]">
              Players cannot be admitted: no active events.
            </p>
          ) : null}
        </div>

        <div className="flex flex-wrap gap-2">
          <Button className="rounded-full px-4" haptic disabled={!canAdmit} onClick={() => openAdmitAction('qr')}>
            <QrCode className="h-4 w-4" aria-hidden="true" />
            Scan QR
          </Button>
          <Button
            variant="secondary"
            className="rounded-full px-4"
            disabled={!canAdmit}
            onClick={() => openAdmitAction('walkin')}
          >
            <UserPlus className="h-4 w-4" aria-hidden="true" />
            Check-in
          </Button>
          {selectedEvent?.kind === 'session' ? (
            <Button variant="ghost" onClick={() => setCsvOpen(true)}>
              <Upload className="h-4 w-4" aria-hidden="true" />
              CSV
            </Button>
          ) : null}
        </div>
      </div>

      {/* Active Event Pills */}
      {activeEvents.length > 0 ? (
        <div className="space-y-1.5">
          <h2 className="text-sm font-bold">Active Events</h2>
          <p className="text-xs text-[var(--text-muted)]">
            Select an active event to view or manage its admitted players.
          </p>
          <div
            className="no-scrollbar flex flex-nowrap gap-2 overflow-x-auto snap-x snap-mandatory pb-1"
            role="tablist"
            aria-label="Active events"
          >
            {activeEvents.map((ev) => {
              const key = `${ev.kind}:${ev.id}`;
              const active = key === selectedEventKey;
              return (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSelectedEventKey(key)}
                  className={`min-h-10 shrink-0 snap-start whitespace-nowrap rounded-full border px-3.5 text-xs font-semibold transition-colors ${active
                      ? 'border-[var(--sport-accent)] bg-[var(--sport-accent)] text-[var(--sport-accent-fg)]'
                      : 'border-[var(--border-strong)] bg-[var(--surface)] text-[var(--text)]'
                    }`}
                >
                  {ev.label}
                </button>
              );
            })}
          </div>
          {activeEvents.length > 1 && !selectedEvent ? (
            <p className="text-sm text-[var(--text-muted)]">Choose an event before admitting players.</p>
          ) : null}
        </div>
      ) : null}

      <CenteredDialog
        open={Boolean(eventPickerAction)}
        onClose={() => setEventPickerAction(null)}
        title="Choose an active event"
        actions={(
          <div className="flex justify-end">
            <Button className="min-w-24 rounded-full px-5" variant="secondary" onClick={() => setEventPickerAction(null)}>Cancel</Button>
          </div>
        )}
      >
        <div className="space-y-3">
          <p className="text-sm leading-relaxed text-[var(--text-2)]">
            Select the open session or live tournament where you want to admit players.
          </p>
          <div className="space-y-2">
            {activeEvents.map((event) => (
              <button
                key={`${event.kind}:${event.id}`}
                type="button"
                className="flex min-h-12 w-full min-w-0 items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-left text-sm font-semibold text-[var(--text)] transition-colors hover:bg-[var(--surface-muted)] focus-visible:outline-2 focus-visible:outline-[var(--sport-accent)]"
                onClick={() => {
                  setSelectedEventKey(`${event.kind}:${event.id}`);
                  if (eventPickerAction === 'qr') setQrOpen(true);
                  if (eventPickerAction === 'walkin') setWalkInOpen(true);
                  setEventPickerAction(null);
                }}
              >
                {event.kind === 'session'
                  ? <Calendar className="h-5 w-5 shrink-0 text-[var(--sport-accent)]" aria-hidden="true" />
                  : <Trophy className="h-5 w-5 shrink-0 text-[var(--sport-accent)]" aria-hidden="true" />}
                <span className="min-w-0 flex-1 break-words">{event.label}</span>
              </button>
            ))}
          </div>
        </div>
      </CenteredDialog>

      {feedback ? (
        <div
          role="status"
          className={`rounded-xl border px-3.5 py-2 text-sm font-medium ${feedback.kind === 'error'
              ? 'border-[var(--status-rejected-border)] bg-[var(--status-rejected-bg)] text-[var(--status-rejected-fg)]'
              : feedback.kind === 'info'
                ? 'border-[var(--status-waiting-border)] bg-[var(--status-waiting-bg)] text-[var(--status-waiting-fg)]'
                : 'border-[var(--status-done-border)] bg-[var(--status-done-bg)] text-[var(--status-done-fg)]'
            }`}
        >
          {feedback.text}
        </div>
      ) : null}

      {/* Section 1: Checked-in Players (filtered by selected event pill, in check-in order) */}
      {selectedEvent ? (
        <Card>
          <CardHeader>
            <h2 className="text-base font-bold">
              {selectedEvent.label} — Checked-in Players ({checkedInList.length})
            </h2>
          </CardHeader>
          <CardContent>
            {checkedInList.length === 0 ? (
              <p className="text-sm text-[var(--text-muted)]">
                No players checked in for this event yet.
              </p>
            ) : (
              <div className="divide-y divide-[var(--border)]">
                {checkedInList.map((item, idx) => (
                  <div
                    key={item.playerId}
                    className="flex items-center justify-between gap-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <span className="mr-2 text-xs font-bold text-[var(--text-muted)]">
                        #{idx + 1}
                      </span>
                      <span className="font-semibold">{item.name}</span>
                    </div>
                    <Button
                      variant="ghost"
                      onClick={() =>
                        setRemoveTarget({
                          targetType:
                            selectedEvent.kind === 'session'
                              ? 'session_checkin'
                              : 'tournament_entry',
                          eventId: selectedEvent.id,
                          playerId: item.playerId,
                          name: item.name,
                        })
                      }
                      aria-label={`Remove ${item.name} from event`}
                    >
                      <Trash2
                        className="h-4 w-4 text-[var(--status-rejected-fg)]"
                        aria-hidden="true"
                      />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      ) : null}

      {/* Section 2: Registered Players (Alphabetical) */}
      <div className="relative">
        <Search
          className="pointer-events-none absolute top-3.5 left-3.5 h-5 w-5 text-[var(--text-muted)]"
          aria-hidden="true"
        />
        <input
          type="search"
          value={searchText}
          onChange={(e) => setSearchText(e.target.value)}
          placeholder="Search registered players by name or phone..."
          className="min-h-12 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] pr-3 pl-10 text-sm focus:outline-2 focus:outline-[var(--sport-accent)]"
        />
      </div>

      {sortedRegisteredPlayers.length === 0 ? (
        <StateView
          kind="empty"
          title="No registered players"
          description="Players appear here when added via Check-in, QR Scan, CSV import, or self-registration."
        />
      ) : (
        <Card>
          <CardHeader>
            <h2 className="text-base font-bold">
              Registered Players ({sortedRegisteredPlayers.length})
            </h2>
          </CardHeader>
          <CardContent className="divide-y divide-[var(--border)]">
            {sortedRegisteredPlayers.map((p) => {
              const isCheckedIn = checkedInIds.has(p.id);
              return (
                <div key={p.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <div className="truncate font-semibold">{p.name}</div>
                    <div className="text-xs text-[var(--text-muted)]">
                      ••••{p.phone.slice(-4)} · {p.source} · {p.uid ? 'Linked' : 'Unlinked'}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {canAdmit ? (
                      isCheckedIn ? (
                        <StatusChip status="done" label="Admitted" />
                      ) : (
                        <Button
                          size="md"
                          className="rounded-full px-4"
                          haptic
                          disabled={busy}
                          onClick={() => admitToSelectedEvent(p, 'manual', null)}
                        >
                          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                          Admit
                        </Button>
                      )
                    ) : null}
                    <Button
                      variant="ghost"
                      onClick={() =>
                        {
                          setRemoveError(null);
                          setRemoveTarget({
                            targetType: 'registered_player',
                            playerId: p.id,
                            name: p.name,
                          });
                        }
                      }
                      aria-label={`Remove registered player ${p.name}`}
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
          </CardContent>
        </Card>
      )}

      {/* Lazy QR Scanner Sheet */}
      <BottomSheet open={qrOpen} onClose={() => setQrOpen(false)} title="Scan Booking QR" centered>
        <Suspense fallback={<Skeleton className="h-64 w-full" />}>
          <LazyQrScannerView
            onScan={handleQrDecoded}
            onManualFallback={() => setQrOpen(false)}
          />
        </Suspense>
      </BottomSheet>

      {/* Check-in Quick-Add Dialog */}
      <CenteredDialog
        open={walkInOpen}
        onClose={() => setWalkInOpen(false)}
        title="Check-in Player"
        actions={(
          <div className="flex flex-wrap justify-end gap-2">
            <CancelFormButton className="rounded-full px-4" onDiscard={() => setWalkInOpen(false)} />
            <Button className="rounded-full px-5" type="submit" form="walkin-form" haptic disabled={busy}>
              {busy ? 'Adding…' : 'Add & Admit'}
            </Button>
          </div>
        )}
      >
        <form id="walkin-form" onSubmit={handleWalkInSubmit} className="space-y-4">
          <div>
            <label className="mb-1 block text-sm font-medium" htmlFor="walkin-name">
              Player name
            </label>
            <input
              id="walkin-name"
              type="text"
              required
              maxLength={80}
              value={walkInName}
              onChange={(e) => setWalkInName(e.target.value)}
              className="min-h-12 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3"
            />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium" htmlFor="walkin-phone">
              Phone (with country code)
            </label>
            <input
              id="walkin-phone"
              type="tel"
              required
              value={walkInPhone}
              onChange={(e) => setWalkInPhone(e.target.value)}
              placeholder="+919876543210"
              className="min-h-12 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3"
            />
          </div>
        </form>
      </CenteredDialog>

      {/* CSV Ticket Import Sheet */}
      <BottomSheet
        open={csvOpen}
        onClose={() => setCsvOpen(false)}
        title="Import Tickets (CSV)"
      >
        <form onSubmit={handleCsvSubmit} className="space-y-4">
          <p className="text-xs text-[var(--text-muted)]">
            Paste CSV text for tickets for the selected session. Each valid row creates a ticket and adds the player to your roster if they are not already there. Use one row per ticket, with columns <code>ticketRef,name,phone</code> (up to 500 rows). This field accepts pasted text, not a file upload.
          </p>
          <textarea
            rows={5}
            required
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            placeholder={'MMP-101,Asha Rao,+919876543210\nMMP-102,Vikram Patel,+919876543211'}
            className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] p-3 font-mono text-xs"
          />
          <div className="flex justify-end gap-2">
            <CancelFormButton onDiscard={() => setCsvOpen(false)} />
            <Button type="submit" disabled={busy}>
              Import Tickets
            </Button>
          </div>
        </form>
      </BottomSheet>

      {/* Remove Confirmation Dialog */}
      <CenteredDialog
        open={Boolean(removeTarget)}
        onClose={() => {
          if (removeBusy) return;
          setRemoveError(null);
          setRemoveTarget(null);
        }}
        title={
          removeTarget?.targetType === 'registered_player'
            ? 'Remove Registered Player?'
            : 'Remove Player from Event?'
        }
        actions={(
          <div className="flex flex-wrap justify-center gap-2">
            <Button
              className="min-w-28 rounded-full px-4"
              variant="secondary"
              disabled={removeBusy}
              onClick={() => {
                setRemoveError(null);
                setRemoveTarget(null);
              }}
            >
              No
            </Button>
            <Button
              className="min-w-28 rounded-full px-4"
              variant="danger"
              disabled={removeBusy}
              onClick={async () => {
                if (!removeTarget || removeBusy) return;
                const target = removeTarget;
                setRemoveBusy(true);
                setRemoveError(null);
                try {
                  const fn = httpsCallable(functions, 'adminRemoveFromEvent');
                  await fn({
                    sportId: activeSportId,
                    targetType: target.targetType,
                    ...(target.eventId ? { eventId: target.eventId } : {}),
                    playerId: target.playerId,
                  });
                  setRemoveTarget(null);
                  if (target.targetType === 'registered_player') {
                    try {
                      await refreshPlayers();
                    } catch {
                      setFeedback({
                        kind: 'info',
                        text: 'Player was removed, but the list could not refresh. Reload the page to see the updated list.',
                      });
                      return;
                    }
                    setFeedback({ kind: 'success', text: 'Registered player removed.' });
                  }
                } catch (error: unknown) {
                  const code =
                    typeof error === 'object' && error !== null && 'code' in error &&
                    typeof error.code === 'string'
                      ? error.code
                      : 'unknown';
                  const message =
                    error instanceof Error ? error.message : 'The request could not be completed.';
                  setRemoveError(`${code}: ${message}`);
                } finally {
                  setRemoveBusy(false);
                }
              }}
            >
              {removeBusy ? 'Removing…' : 'Remove'}
            </Button>
          </div>
        )}
      >
        <p className="text-sm text-[var(--text-muted)]">
          Are you sure you want to remove <strong>{removeTarget?.name}</strong>?
        </p>
        {removeError ? (
          <p role="alert" className="mt-3 rounded-xl border border-[var(--status-rejected-border)] bg-[var(--status-rejected-bg)] px-3 py-2 text-sm text-[var(--status-rejected-fg)]">
            Removal failed: {removeError}
          </p>
        ) : null}
      </CenteredDialog>
    </div>
  );
}
