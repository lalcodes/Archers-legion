import { useEffect, useState } from 'react';
import { CloudCheck, CloudOff, CloudUpload, Headset } from 'lucide-react';
import { onSnapshotsInSync, waitForPendingWrites } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { ThemeToggle } from '../../lib/theme';

type SyncState = 'synced' | 'syncing' | 'offline';

export function GlobalHeaderActions() {
  const [syncState, setSyncState] = useState<SyncState>(
    typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'synced'
  );

  useEffect(() => {
    let active = true;
    const online = () => setSyncState('syncing');
    const offline = () => setSyncState('offline');
    const unsubscribe = onSnapshotsInSync(db, () => {
      if (!navigator.onLine) {
        setSyncState('offline');
        return;
      }
      setSyncState('syncing');
      void waitForPendingWrites(db)
        .then(() => { if (active) setSyncState('synced'); })
        .catch(() => { if (active) setSyncState(navigator.onLine ? 'syncing' : 'offline'); });
    });
    window.addEventListener('online', online);
    window.addEventListener('offline', offline);
    return () => {
      active = false;
      unsubscribe();
      window.removeEventListener('online', online);
      window.removeEventListener('offline', offline);
    };
  }, []);

  const SyncIcon = syncState === 'offline' ? CloudOff : syncState === 'syncing' ? CloudUpload : CloudCheck;
  const syncLabel = syncState === 'offline' ? 'Offline' : syncState === 'syncing' ? 'Syncing' : 'Synced';

  return (
    <div className="flex items-center gap-1.5">
      <span role="status" aria-label={syncLabel} title={syncLabel} className="inline-flex h-11 w-8 items-center justify-center text-[var(--text-muted)]">
        <SyncIcon className="h-4 w-4" aria-hidden="true" />
      </span>
      <a
        href="https://wa.me/918848331145"
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Contact support on WhatsApp"
        title="Contact support on WhatsApp"
        className="inline-flex h-11 w-11 items-center justify-center bg-transparent p-3 text-[var(--text-muted)] transition-colors hover:text-[var(--text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]"
      >
        <Headset className="h-5 w-5" aria-hidden="true" />
      </a>
      <ThemeToggle />
    </div>
  );
}
