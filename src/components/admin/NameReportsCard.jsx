import { useEffect, useState } from 'react';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../../firebase';
import { useToast, useConfirm } from '../../contexts/FeedbackContext';
import { resolveNameReport } from '../../services/teamLogo';
import { Button } from '../ui/Button';
import AdminCard from './AdminCard';

// Admin console → Name reports (issue #130): team and league names that members reported, newest first. Reset gives
// the default name ("Team N" / "My PWHL League"; functions/teamNames.js#resolveNameReport); Keep closes the report.

const when = (ts) => {
  const d = ts?.toDate ? ts.toDate() : null;
  return d ? d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
};

export default function NameReportsCard() {
  const toast = useToast();
  const confirm = useConfirm();
  const [reports, setReports] = useState(null); // null = loading
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(null);

  useEffect(() => {
    const q = query(collection(db, 'name_reports'), where('status', '==', 'open'), limit(50));
    return onSnapshot(q, (snap) => {
      const list = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      list.sort((a, b) => (b.lastReportedAt?.toMillis?.() || 0) - (a.lastReportedAt?.toMillis?.() || 0));
      setReports(list);
      setLoadError('');
    }, (err) => setLoadError(err.message));
  }, []);

  const resolve = async (r, action) => {
    if (action === 'reset' && !(await confirm({ title: 'Reset this name?', body: `"${r.name}" gets a default name.`, confirmLabel: 'Reset', tone: 'danger' }))) return;
    setBusy(r.id);
    try {
      const res = await resolveNameReport(r.id, action);
      toast(action === 'keep' ? 'Name kept' : res.nameChanged ? `Renamed to ${res.newName}` : 'The name was already changed');
    } catch (err) {
      toast(err.message || "Couldn't save. Try again.", { tone: 'error' });
    } finally {
      setBusy(null);
    }
  };

  return (
    <AdminCard title="Name reports" hint="Team and league names that members reported." log={loadError ? `Error: ${loadError}` : ''} logTone="danger">
      {reports === null && !loadError && <p className="text-sm text-[var(--text-secondary)]">Loading…</p>}
      {reports?.length === 0 && <p className="text-sm text-[var(--text-secondary)]">No open reports</p>}
      {reports?.length > 0 && (
        <ul className="flex flex-col divide-y divide-[var(--border-subtle)]">
          {reports.map(r => (
            <li key={r.id} className="flex flex-wrap items-center gap-3 py-3">
              <div className="flex-1 min-w-[10rem]">
                <p className="text-sm font-semibold text-[var(--text-primary)] break-words">{r.name}</p>
                <p className="text-sm text-[var(--text-secondary)] truncate">
                  {r.kind === 'league' ? 'League name' : 'Team name'} · {r.leagueName || r.leagueId}
                </p>
                <p className="text-sm text-[var(--text-secondary)] tabular-nums">
                  {r.reportCount} {r.reportCount === 1 ? 'report' : 'reports'} · {when(r.lastReportedAt)}
                </p>
              </div>
              <div className="flex gap-2">
                <Button variant="danger" onClick={() => resolve(r, 'reset')} loading={busy === r.id} disabled={busy !== null && busy !== r.id}>Reset</Button>
                <Button onClick={() => resolve(r, 'keep')} disabled={busy !== null}>Keep</Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </AdminCard>
  );
}
