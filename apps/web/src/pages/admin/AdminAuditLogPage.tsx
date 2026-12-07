import { useEffect, useState } from 'react';
import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { useSportProfile } from '../../modules/SportProfileContext';
import { Card, CardContent, CardHeader } from '../../components/ui/Card';
import { Skeleton, StateView } from '../../components/ui/StateView';

interface AuditRow {
  id: string;
  action: string;
  actorRole: string;
  targetPath: string;
}

export function AdminAuditLogPage() {
  const { activeSportId } = useSportProfile();
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    const q = query(
      collection(db, 'auditLog'),
      where('sportId', '==', activeSportId),
      orderBy('at', 'desc'),
      limit(50)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setRows(
          snap.docs.map((d) => ({
            id: d.id,
            action: String(d.data().action ?? ''),
            actorRole: String(d.data().actorRole ?? ''),
            targetPath: String(d.data().targetPath ?? ''),
          }))
        );
        setLoading(false);
      },
      () => setLoading(false)
    );
    return () => unsub();
  }, [activeSportId]);

  if (loading) return <Skeleton className="h-36 w-full" />;

  return rows.length === 0 ? (
    <StateView
      kind="empty"
      title="No audit entries"
      description="Admin and system actions will appear here."
    />
  ) : (
    <Card>
      <CardHeader>
        <h2 className="text-base font-bold">Audit Log (Latest 50)</h2>
      </CardHeader>
      <CardContent className="divide-y divide-[var(--border)]">
        {rows.map((r) => (
          <div key={r.id} className="py-2 text-xs">
            <div className="font-semibold">
              {r.action} <span className="text-[var(--text-muted)]">({r.actorRole})</span>
            </div>
            <div className="truncate text-[var(--text-muted)]">{r.targetPath}</div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
