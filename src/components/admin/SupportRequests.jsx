import { useEffect, useMemo, useState } from 'react';
import { collection, limit, onSnapshot, orderBy, query, where } from 'firebase/firestore';
import { Inbox } from 'lucide-react';
import { db } from '../../firebase';
import { useToast } from '../../contexts/FeedbackContext';
import { Button } from '../ui/Button';
import { SegmentedControl, SelectField, TextArea } from '../ui/Form';
import { StatusPill } from '../ui/StatusPill';
import { EmptyState, ErrorState, SkeletonRows } from '../ui/States';
import { Sheet } from '../ui/Sheet';
import { SUPPORT_CATEGORIES, categoryLabel, formatWhen, resolveSupportRequest } from '../../services/support';

// Admin console → Customer Support → Requests (CEO, 2026-12-04). The workflow is simple for now: Open → Resolve
// (with an optional reply the manager sees in their contact tray) → gone from the Open list. Resolved keeps the last
// 50, newest first, and can reopen one.

function ResolveSheet({ request, onClose }) {
  const toast = useToast();
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  if (!request) return null;
  const resolve = async () => {
    setBusy(true);
    try {
      await resolveSupportRequest(request.id, 'resolve', reply);
      toast('Request resolved');
      onClose();
    } catch (err) {
      toast(err.message || "Couldn't save. Try again.", { tone: 'error' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet open onClose={onClose} title="Resolve request" size="lg">
      <div className="flex flex-col gap-4">
        <div className="rounded-lg bg-[var(--bg-surface-alt)] p-3 flex flex-col gap-1">
          <p className="text-xs font-semibold text-[var(--text-secondary)]">{categoryLabel(request.category)} · {request.email || request.uid}</p>
          <p className="text-sm text-[var(--text-primary)] whitespace-pre-line break-words">{request.message}</p>
        </div>
        <TextArea
          label="Reply to the manager (optional)"
          hint="Shown in their Contact support tray."
          value={reply}
          maxLength={1000}
          rows={4}
          onChange={(e) => setReply(e.target.value)}
        />
        <Button variant="primary" size="lg" fullWidth onClick={resolve} loading={busy}>Resolve</Button>
      </div>
    </Sheet>
  );
}

export default function SupportRequests() {
  const toast = useToast();
  const [view, setView] = useState('open');
  const [category, setCategory] = useState('all');
  const [data, setData] = useState({ view: null, list: [] });
  const [error, setError] = useState('');
  const [resolving, setResolving] = useState(null);
  const [busy, setBusy] = useState(null);

  useEffect(() => {
    // Open: every open request (oldest first — first in, first out). Resolved: the newest 50. No composite index needed.
    const q = view === 'open'
      ? query(collection(db, 'support_requests'), where('status', '==', 'open'), limit(200))
      : query(collection(db, 'support_requests'), orderBy('resolvedAt', 'desc'), limit(50));
    return onSnapshot(q, (snap) => {
      const list = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      if (view === 'open') list.sort((a, b) => (a.createdAt?.toMillis?.() ?? Infinity) - (b.createdAt?.toMillis?.() ?? Infinity));
      setData({ view, list });
      setError('');
    }, (err) => setError(err.message));
  }, [view]);

  const loading = data.view !== view && !error;
  const shown = useMemo(
    () => (data.view === view ? data.list : []).filter(r => category === 'all' || r.category === category),
    [data, view, category],
  );

  const reopen = async (r) => {
    setBusy(r.id);
    try {
      await resolveSupportRequest(r.id, 'reopen');
      toast('Request reopened');
    } catch (err) {
      toast(err.message || "Couldn't save. Try again.", { tone: 'error' });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <SegmentedControl
          label="Requests to show"
          options={[
            { value: 'open', label: data.view === 'open' ? `Open (${data.list.length})` : 'Open' },
            { value: 'resolved', label: 'Resolved' },
          ]}
          value={view}
          onChange={setView}
        />
        <SelectField
          label="Topic"
          className="w-56"
          value={category}
          onChange={setCategory}
          options={[{ value: 'all', label: 'All topics' }, ...SUPPORT_CATEGORIES]}
        />
      </div>

      {error && <ErrorState title="Couldn't load requests" />}
      {loading && <SkeletonRows count={4} />}
      {!loading && !error && shown.length === 0 && (
        <EmptyState icon={<Inbox className="w-8 h-8" />} title={view === 'open' ? 'No open requests' : 'No resolved requests'} />
      )}

      {shown.length > 0 && (
        <ul className="flex flex-col gap-2">
          {shown.map(r => (
            <li key={r.id} className="rounded-xl border border-[var(--border-subtle)] bg-white p-4 flex flex-col gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <StatusPill tone={r.category === 'bug' ? 'danger' : 'neutral'}>{categoryLabel(r.category)}</StatusPill>
                <span className="text-sm font-medium text-[var(--text-primary)] truncate max-w-full">{r.email || r.uid}</span>
                <span className="text-xs text-[var(--text-secondary)] tabular-nums ml-auto">{formatWhen(r.createdAt)}</span>
              </div>
              <p className="text-sm text-[var(--text-primary)] whitespace-pre-line break-words">{r.message}</p>
              <p className="text-xs text-[var(--text-secondary)] break-all">
                {[r.page && `Page ${r.page}`, r.leagueId && `League ${r.leagueId}`, `User ${r.uid}`].filter(Boolean).join(' · ')}
              </p>
              {r.reply && (
                <p className="text-sm rounded-md bg-[var(--bg-surface-alt)] px-2.5 py-2 whitespace-pre-line"><span className="font-semibold">Reply: </span>{r.reply}</p>
              )}
              <div className="flex gap-2 pt-1">
                {view === 'open' ? (
                  <Button variant="primary" onClick={() => setResolving(r)}>Resolve</Button>
                ) : (
                  <>
                    <span className="text-xs text-[var(--text-secondary)] self-center">Resolved {formatWhen(r.resolvedAt)}</span>
                    <Button className="ml-auto" onClick={() => reopen(r)} loading={busy === r.id}>Reopen</Button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      <ResolveSheet key={resolving?.id || 'none'} request={resolving} onClose={() => setResolving(null)} />
    </div>
  );
}
