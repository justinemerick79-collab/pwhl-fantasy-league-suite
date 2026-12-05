import { useEffect, useState } from 'react';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../../firebase';
import { useToast } from '../../contexts/FeedbackContext';
import { callFunction } from '../../services/errorReporting';
import { Button } from '../ui/Button';
import AdminCard from './AdminCard';

// Admin console → Browser errors (issue #19): open errors from managers' browsers (functions/clientErrors.js), the
// most recent first. One row per distinct error, with how often and for how many managers. Resolve hides it until it
// happens again.

const when = (ts) => {
  const d = ts?.toDate ? ts.toDate() : null;
  return d ? d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
};

const KIND_LABEL = { error: 'Error', rejection: 'Promise', react: 'Screen', callable: 'Server call' };

export default function ClientErrorsCard() {
  const toast = useToast();
  const [errors, setErrors] = useState(null); // null = loading
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(null);
  const [open, setOpen] = useState(null);

  useEffect(() => {
    const q = query(collection(db, 'client_errors'), where('status', '==', 'open'), limit(50));
    return onSnapshot(q, (snap) => {
      const list = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      list.sort((a, b) => (b.lastSeenAt?.toMillis?.() || 0) - (a.lastSeenAt?.toMillis?.() || 0));
      setErrors(list);
      setLoadError('');
    }, (err) => setLoadError(err.message));
  }, []);

  const resolve = async (e) => {
    setBusy(e.id);
    try {
      await callFunction('resolveClientError', { errorId: e.id, action: 'resolve' });
      toast('Marked resolved');
    } catch (err) {
      toast(err.message || "Couldn't save. Try again.", { tone: 'error' });
    } finally {
      setBusy(null);
    }
  };

  return (
    <AdminCard
      title="Browser errors"
      hint="Errors in managers' browsers. Ids only, no names or emails."
      log={loadError ? `Error: ${loadError}` : ''}
      logTone="danger"
    >
      {errors === null && !loadError && <p className="text-sm text-[var(--text-secondary)]">Loading…</p>}
      {errors?.length === 0 && <p className="text-sm text-[var(--text-secondary)]">No open errors</p>}
      {errors?.length > 0 && (
        <ul className="flex flex-col divide-y divide-[var(--border-subtle)]">
          {errors.map(e => (
            <li key={e.id} className="flex flex-col gap-2 py-3">
              <div className="flex flex-wrap items-start gap-3">
                <div className="flex-1 min-w-[12rem]">
                  <p className="text-sm font-semibold text-[var(--text-primary)] break-words">{e.message}</p>
                  <p className="text-sm text-[var(--text-secondary)] tabular-nums">
                    {KIND_LABEL[e.kind] || e.kind}
                    {e.callable ? ` · ${e.callable} (${e.code})` : ''}
                    {' · '}{e.count} {e.count === 1 ? 'time' : 'times'}
                    {' · '}{e.userCount >= 10 ? '10+' : e.userCount || 0} {e.userCount === 1 ? 'manager' : 'managers'}
                    {e.signedOutCount ? ` · ${e.signedOutCount} signed out` : ''}
                  </p>
                  <p className="text-sm text-[var(--text-secondary)] tabular-nums">
                    Last {when(e.lastSeenAt)} · {e.page || '/'}{e.release ? ` · build ${e.release}` : ''}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button onClick={() => setOpen(open === e.id ? null : e.id)} aria-expanded={open === e.id}>
                    {open === e.id ? 'Hide' : 'Details'}
                  </Button>
                  <Button onClick={() => resolve(e)} loading={busy === e.id} disabled={busy !== null && busy !== e.id}>Resolve</Button>
                </div>
              </div>
              {open === e.id && (
                <pre className="text-xs whitespace-pre-wrap break-words bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] rounded-lg p-3 max-h-72 overflow-auto">
                  {[
                    `id ${e.id}`,
                    e.leagueId && `league ${e.leagueId}`,
                    e.lastUid && `last uid ${e.lastUid}`,
                    e.source && `source ${e.source}`,
                    e.userAgent,
                    e.stack,
                    e.componentStack && `Components:${e.componentStack}`,
                  ].filter(Boolean).join('\n')}
                </pre>
              )}
            </li>
          ))}
        </ul>
      )}
    </AdminCard>
  );
}
