import { useState } from 'react';
import { Sheet } from '../ui/Sheet';
import { Button } from '../ui/Button';
import { TeamAvatar } from '../ui/TeamAvatar';
import { useToast } from '../../contexts/FeedbackContext';
import { reportTeamLogo, reportableTeams } from '../../services/teamLogo';

// League info → "Report a team logo" (issue #127; Apple App Review 1.2). Lists the other teams' uploaded or linked
// logos; Report sends one to the admins' review list (functions/teamLogos.js#reportTeamLogo). Built-in icons and
// initials cannot be offensive, so they are not listed. Mount only while open.

export default function ReportLogoSheet({ leagueId, teams, myUid, onClose }) {
  const toast = useToast();
  const [busyId, setBusyId] = useState(null);
  const [reported, setReported] = useState({}); // teamId → logo path reported in this sheet
  const list = reportableTeams(teams, myUid);

  const report = async (team) => {
    setBusyId(team.id);
    try {
      await reportTeamLogo(leagueId, team.id); // a repeat is fine: the server counts each member once
      setReported(r => ({ ...r, [team.id]: team.logo.path }));
      toast("Thanks. We'll review this logo.");
    } catch (err) {
      const msg = String(err?.code || '').startsWith('functions/') && err.code !== 'functions/internal' ? err.message : "Couldn't send. Try again.";
      toast(msg, { tone: 'error' });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Sheet open onClose={onClose} title="Report a logo">
      {list.length === 0 ? (
        <p className="text-sm text-slate-600 py-4">No team logos to report.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-[var(--border-subtle)]">
          {list.map(t => {
            const done = reported[t.id] === t.logo.path;
            return (
              <li key={t.id} className="flex items-center gap-3 py-3">
                <TeamAvatar name={t.teamName} logo={t.logo} size="lg" />
                <span className="flex-1 min-w-0 truncate text-sm font-semibold text-[var(--text-primary)]">{t.teamName || 'Team'}</span>
                <Button
                  onClick={() => report(t)}
                  loading={busyId === t.id}
                  disabled={done || (busyId !== null && busyId !== t.id)}
                  aria-label={done ? `${t.teamName || 'Team'} logo reported` : `Report ${t.teamName || 'team'} logo`}
                >
                  {done ? 'Reported' : 'Report'}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </Sheet>
  );
}
