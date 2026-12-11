import { useEffect, useState, type ReactNode } from 'react';
import { waitForPendingWrites } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { useOnlineStatus } from '../../lib/pwa';
import { hasUnfinishedWork } from '../../lib/updateProtection';
import { Button } from '../ui/Button';

function askWorker(worker: ServiceWorker, type: 'CHECK_UPDATE' | 'APPLY_UPDATE'): Promise<boolean> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const finish = (ready: boolean) => {
      window.clearTimeout(timeout);
      channel.port1.close();
      resolve(ready);
    };
    const timeout = window.setTimeout(() => finish(false), 3000);
    channel.port1.onmessage = (event) => finish(event.data === true);
    try {
      worker.postMessage({ type }, [channel.port2]);
    } catch {
      finish(false);
    }
  });
}

function waitForActivation(worker: ServiceWorker): Promise<boolean> {
  return new Promise((resolve) => {
    const finish = (activated: boolean) => {
      window.clearTimeout(timeout);
      worker.removeEventListener('statechange', check);
      resolve(activated);
    };
    const check = () => {
      if (worker.state === 'activated') finish(true);
      if (worker.state === 'redundant') finish(false);
    };
    const timeout = window.setTimeout(() => finish(false), 10000);
    worker.addEventListener('statechange', check);
    check();
  });
}

export function AppUpdate({ children }: { children: ReactNode }) {
  const online = useOnlineStatus();
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null);
  const [ready, setReady] = useState(false);
  const [applying, setApplying] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
    let disposed = false;
    let cleanup: (() => void) | undefined;
    void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).then((registration) => {
      if (disposed) return;
      let installing: ServiceWorker | null = null;
      let lastCheck = Date.now();
      const readWaiting = () => setWaiting(registration.waiting);
      const watchInstalling = () => {
        installing?.removeEventListener('statechange', readWaiting);
        installing = registration.installing;
        installing?.addEventListener('statechange', readWaiting);
        readWaiting();
      };
      const checkForUpdate = () => {
        if (navigator.onLine && document.visibilityState === 'visible' && Date.now() - lastCheck >= 60_000) {
          lastCheck = Date.now();
          void registration.update().catch(() => {});
        }
      };
      registration.addEventListener('updatefound', watchInstalling);
      window.addEventListener('focus', checkForUpdate);
      window.addEventListener('online', checkForUpdate);
      document.addEventListener('visibilitychange', checkForUpdate);
      const updateTimer = window.setInterval(checkForUpdate, 5 * 60_000);
      watchInstalling();
      cleanup = () => {
        installing?.removeEventListener('statechange', readWaiting);
        registration.removeEventListener('updatefound', watchInstalling);
        window.removeEventListener('focus', checkForUpdate);
        window.removeEventListener('online', checkForUpdate);
        document.removeEventListener('visibilitychange', checkForUpdate);
        window.clearInterval(updateTimer);
      };
    }).catch(() => { /* The app remains usable if registration is unavailable. */ });
    return () => {
      disposed = true;
      cleanup?.();
    };
  }, []);

  useEffect(() => {
    setReady(false);
    if (!waiting || !online || applying) return;
    let disposed = false;
    let checking = false;
    const check = async () => {
      if (hasUnfinishedWork()) {
        setReady(false);
        return;
      }
      if (checking) return;
      checking = true;
      try {
        const onlyTab = await askWorker(waiting, 'CHECK_UPDATE');
        if (!onlyTab) {
          if (!disposed) setReady(false);
          return;
        }
        await waitForPendingWrites(db);
        if (!disposed) setReady(navigator.onLine && !hasUnfinishedWork());
      } catch {
        if (!disposed) setReady(false);
      } finally {
        checking = false;
      }
    };
    void check();
    const timer = window.setInterval(() => void check(), 1500);
    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
  }, [waiting, online, applying]);

  const updateNow = async () => {
    if (!waiting || applying || !navigator.onLine || hasUnfinishedWork()) {
      setReady(false);
      return;
    }
    setApplying(true);
    setMessage('');
    let timer: number | undefined;
    let reloading = false;
    try {
      const writesSynced = await Promise.race([
        waitForPendingWrites(db).then(() => true),
        new Promise<boolean>((resolve) => { timer = window.setTimeout(() => resolve(false), 10000); }),
      ]);
      if (writesSynced && navigator.onLine && !hasUnfinishedWork() &&
          await askWorker(waiting, 'APPLY_UPDATE') && await waitForActivation(waiting)) {
        try {
          window.sessionStorage.setItem('archers-legion-skip-splash', 'true');
        } catch {
          // The splash also checks for ordinary reloads if storage is unavailable.
        }
        window.location.reload();
        reloading = true;
        return;
      }
      setMessage('Update paused. Finish syncing or close other Archers Legion tabs after saving.');
    } catch {
      setMessage('Could not apply the update. Your work is still open.');
    } finally {
      window.clearTimeout(timer);
      if (!reloading) setApplying(false);
    }
  };

  return (
    <>
      <div inert={applying}>{children}</div>
      {(ready || applying || message) && (
        <div className="safe-top pointer-events-none fixed inset-x-0 top-0 z-[60] px-3">
          <div className="pointer-events-auto mx-auto mt-4 flex w-fit max-w-full flex-wrap items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text)] shadow-sm motion-safe:animate-update-banner">
            <span role="status">{applying ? 'Applying update…' : ready ? 'Update available' : message}</span>
            {ready && !applying && <Button onClick={() => void updateNow()}>Update Now</Button>}
          </div>
        </div>
      )}
    </>
  );
}
