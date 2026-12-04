import { useEffect, useState } from 'react';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../../firebase';
import { useToast, useConfirm } from '../../contexts/FeedbackContext';
import { resolveLogoReport } from '../../services/teamLogo';
import { Button } from '../ui/Button';
import { TeamAvatar } from '../ui/TeamAvatar';
import AdminCard from './AdminCard';

// Admin console → Logo reports (issue #127): open reports from league members, newest first. Reset sets the team's
// logo to initials (functions/teamLogos.js#resolveLogoReport); Keep closes the report and leaves the logo.

const when = (ts) => {
  const d = ts?.toDate ? ts.toDate() : null;
  return d ? d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
};

export default function LogoReportsCard() {
  const toast = useToast();
  const confirm = useConfirm();
  const [reports, setReports] = useState(null); // null = loading
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(null);

  useEffect(() => {
    const q = query(collection(db, 'logo_reports'), where('status', '==', 'open'), limit(50));
    return onSnapshot(q, (snap) => {
      const list = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      list.sort((a, b) => (b.lastReportedAt?.toMillis?.() || 0) - (a.lastReportedAt?.toMillis?.() || 0));
      setReports(list);
      setLoadError('');
    }, (err) => setLoadError(err.message));
  }, []);

  const resolve = async (r, action) => {
    if (action === 'reset' && !(await confirm({ title: 'Reset this logo?', body: `${r.teamName || 'The team'} shows its initials instead.`, confirmLabel: 'Reset', tone: 'danger' }))) return;
    setBusy(r.id);
    try {
      const res = await resolveLogoReport(r.id, action);
      toast(action === 'keep' ? 'Logo kept' : res.logoChanged ? 'Logo reset' : 'The team already has another logo');
    } catch (err) {
      toast(err.message || "Couldn't save. Try again.", { tone: 'error' });
    } finally {
      setBusy(null);
    }
  };

  return (
    <AdminCard
      title="Logo reports"
      hint="Team logos that league members reported."
      log={loadError ? `Error: ${loadError}` : ''}
      logTone="danger"
    >
      {reports === null && !loadError && <p className="text-sm text-[var(--text-secondary)]">Loading…</p>}
      {reports?.length === 0 && <p className="text-sm text-[var(--text-secondary)]">No open reports</p>}
      {reports?.length > 0 && (
        <ul className="flex flex-col divide-y divide-[var(--border-subtle)]">
          {reports.map(r => (
            <li key={r.id} className="flex flex-wrap items-center gap-3 py-3">
              <TeamAvatar name={r.teamName} logo={{ type: 'image', url: r.logoUrl }} size="lg" />
              <div className="flex-1 min-w-[10rem]">
                <p className="text-sm font-semibold text-[var(--text-primary)] truncate">{r.teamName || r.teamId}</p>
                <p className="text-sm text-[var(--text-secondary)] truncate">{r.leagueName || r.leagueId}</p>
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
