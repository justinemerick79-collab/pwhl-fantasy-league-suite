import { useState } from 'react';
import { Sheet } from '../ui/Sheet';
import { Button } from '../ui/Button';
import { TeamAvatar } from '../ui/TeamAvatar';
import { StatusPill } from '../ui/StatusPill';
import { useToast } from '../../contexts/FeedbackContext';
import { reportName, reportTeamLogo } from '../../services/teamLogo';
import { setTeamHidden } from '../../services/hiddenTeams';
import { useHiddenTeamIds } from '../../hooks/useHiddenTeams';

// League info → "Report or hide" (issues #127, #130; Apple App Review 1.2). For each other team: report its name,
// report its logo (uploaded or linked logos only), or hide it — its name shows as "Team N" with initials on this
// member's screens only. Members other than the commissioner can also report the league's name.
// `teams` are already masked for this member (useMaskedTeams). Mount only while open.

const errorText = (err) => (String(err?.code || '').startsWith('functions/') && err.code !== 'functions/internal'
  ? err.message : (err?.message && !err?.code ? err.message : "Couldn't send. Try again."));

export default function ReportSheet({ leagueId, leagueName, isCommissioner, teams, myUid, onClose }) {
  const toast = useToast();
  const hiddenIds = useHiddenTeamIds(leagueId);
  const [busy, setBusy] = useState(null); // action key in progress
  const [done, setDone] = useState({}); // action key → true, for this sheet
  const others = teams.filter(t => t.ownerId !== myUid);

  const run = async (key, fn, message) => {
    setBusy(key);
    try {
      await fn();
      setDone(d => ({ ...d, [key]: true }));
      toast(message);
    } catch (err) {
      toast(errorText(err), { tone: 'error' });
    } finally {
      setBusy(null);
    }
  };
  const THANKS = "Thanks. We'll review it.";
  const btn = (key, label, onClick, variant = 'secondary', doneLabel = 'Reported') => (
    <Button
      variant={variant}
      onClick={onClick}
      loading={busy === key}
      disabled={done[key] || (busy !== null && busy !== key)}
    >
      {done[key] ? doneLabel : label}
    </Button>
  );

  return (
    <Sheet open onClose={onClose} title="Report or hide">
      <ul className="flex flex-col divide-y divide-[var(--border-subtle)]">
        {!isCommissioner && leagueName && (
          <li className="flex flex-wrap items-center gap-3 py-3">
            <span className="flex-1 min-w-[10rem]">
              <span className="block text-sm text-slate-600">League name</span>
              <span className="block text-sm font-semibold text-[var(--text-primary)] truncate">{leagueName}</span>
            </span>
            {btn('league:name', 'Report name', () => run('league:name', () => reportName(leagueId), THANKS))}
          </li>
        )}
        {others.map(t => {
          const hidden = hiddenIds.includes(t.id);
          const hasImage = !hidden && t.logo?.type === 'image';
          const name = t.teamName || 'Team';
          return (
            <li key={t.id} className="flex flex-col gap-2 py-3">
              <div className="flex items-center gap-3 min-w-0">
                <TeamAvatar name={name} logo={t.logo} size="md" />
                <span className="flex-1 min-w-0 truncate text-sm font-semibold text-[var(--text-primary)]">{name}</span>
                {hidden && <StatusPill>Hidden</StatusPill>}
              </div>
              <div className="flex flex-wrap gap-2">
                {btn(`name:${t.id}`, 'Report name', () => run(`name:${t.id}`, () => reportName(leagueId, t.id), THANKS))}
                {hasImage && btn(`logo:${t.id}`, 'Report logo', () => run(`logo:${t.id}`, () => reportTeamLogo(leagueId, t.id), THANKS))}
                <Button
                  variant="ghost"
                  onClick={() => run(`hide:${t.id}`, () => setTeamHidden(leagueId, myUid, hiddenIds, t.id, !hidden), hidden ? 'Team shown' : 'Team hidden on your screens')}
                  loading={busy === `hide:${t.id}`}
                  disabled={busy !== null && busy !== `hide:${t.id}`}
                >
                  {hidden ? 'Show' : 'Hide'}
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
    </Sheet>
  );
}
