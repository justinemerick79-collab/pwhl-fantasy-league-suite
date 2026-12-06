import { useEffect, useState } from 'react';
import { collection, getDocs } from 'firebase/firestore';
import { db } from '../../firebase.js';
import { ErrorState, EmptyState, SkeletonRows } from '../ui/States';
import { StatusPill } from '../ui/StatusPill';
import { TeamAvatar } from '../ui/TeamAvatar';
import { inputClass } from '../ui/styles';
import { CARD } from './leagueFormat';
import { formatScore, formatWeekRange, leagueSeasonId, loadSeasonWeeks } from './leagueData';
import { leaguePeriods, periodForWeek } from '../../services/leaguePeriods';

// League → Schedule: one team's matchup for every week (my team first; any team from the picker).
// A "week" is the league's matchup period (services/leaguePeriods.js): Week 1 of 2026-27 runs Dec 5 – 13, because
// the opening weekend joined the next week. PWHL breaks are not listed.
// Settled weeks show the score and W / L / T; the current week is marked Now (its live score is on Matchup);
// an ended week not yet settled shows Pending; later weeks show their dates.

const RESULT_TONE = { W: 'live', L: 'danger', T: 'neutral' };

function resultFor(m, teamId) {
  if (m.status !== 'completed') return null;
  if (!m.winnerId || m.winnerId === 'TIE') return 'T';
  return m.winnerId === teamId ? 'W' : 'L';
}

export default function ScheduleView({ activeLeagueId, leagueData, teams, myTeam }) {
  const [pickedTeamId, setPickedTeamId] = useState('');
  const [reload, setReload] = useState(0);
  const [data, setData] = useState({ key: null, matchups: [], weeks: [], error: false });
  const key = `${activeLeagueId}:${reload}`;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [snap, weeks] = await Promise.all([
          getDocs(collection(db, `fantasy_leagues/${activeLeagueId}/matchups`)),
          leagueSeasonId(leagueData).then(loadSeasonWeeks),
        ]);
        if (!cancelled) setData({ key, matchups: snap.docs.map(d => ({ id: d.id, ...d.data() })), weeks, error: false });
      } catch (err) {
        console.error('Error loading schedule:', err);
        if (!cancelled) setData({ key, matchups: [], weeks: [], error: true });
      }
    })();
    return () => { cancelled = true; };
  }, [key, activeLeagueId, leagueData]);

  const teamId = pickedTeamId || myTeam?.id || teams[0]?.id || '';
  const teamName = (id) => teams.find(t => t.id === id)?.teamName || 'Team';

  if (data.key !== key) return <SkeletonRows count={8} />;
  if (data.error) return <ErrorState title="Couldn't load schedule" onRetry={() => setReload(n => n + 1)} />;

  const regularWeeks = leagueData.schedule?.regularSeasonWeeks || [];
  if (regularWeeks.length === 0 && data.matchups.length === 0) {
    return <EmptyState title="No schedule yet" className="min-h-[40dvh]" />;
  }

  const periods = leaguePeriods(leagueData, data.weeks);
  const currentWeek = Number(leagueData.currentWeek) || null;
  const currentPeriod = currentWeek != null ? periodForWeek(periods, currentWeek) : null;
  const mine = data.matchups.filter(m => m.homeTeamId === teamId || m.awayTeamId === teamId);

  // Regular weeks (a week with no matchup is a bye), then this team's playoff matchups.
  // A matchup is stored under its period's last calendar week.
  const rows = [
    ...periods.filter(p => !p.playoff).map(p => ({
      key: `w${p.lastWeek}`,
      label: `Week ${p.n}`,
      period: p,
      matchup: mine.find(m => !m.isPlayoff && Number(m.week) === p.lastWeek) || null,
    })),
    ...mine.filter(m => m.isPlayoff).sort((a, b) => Number(a.week) - Number(b.week)).map(m => {
      const p = periodForWeek(periods, m.week);
      const first = periodForWeek(periods, Array.isArray(m.roundWeeks) && m.roundWeeks.length ? m.roundWeeks[0] : m.week);
      return {
        key: m.id,
        label: m.round ? `Playoffs · Round ${m.round}` : 'Playoffs',
        period: p && first ? { ...p, start: first.start, n: first.n } : p,
        matchup: m,
      };
    }),
  ];

  return (
    <div className="flex flex-col gap-4 max-w-2xl w-full mx-auto">
      <div className="flex flex-col gap-1.5">
        <label htmlFor="schedule-team" className="text-sm font-medium text-[var(--text-primary)]">Team</label>
        <select
          id="schedule-team"
          value={teamId}
          onChange={e => setPickedTeamId(e.target.value)}
          className={inputClass}
        >
          {[...teams]
            .sort((a, b) => (b.id === myTeam?.id) - (a.id === myTeam?.id) || (a.teamName || '').localeCompare(b.teamName || ''))
            .map(t => (
            <option key={t.id} value={t.id}>{t.teamName || 'Team'}{t.id === myTeam?.id ? ' (you)' : ''}</option>
          ))}
        </select>
      </div>

      <ol className={`${CARD} divide-y divide-[var(--border-subtle)]`} aria-label={`${teamName(teamId)} schedule`}>
        {rows.map(row => {
          const m = row.matchup;
          const isCurrent = Boolean(currentPeriod && row.period && currentPeriod.lastWeek === row.period.lastWeek) && m?.status !== 'completed';
          const result = m ? resultFor(m, teamId) : null;
          const opponentId = m ? (m.homeTeamId === teamId ? m.awayTeamId : m.homeTeamId) : null;
          const myScore = m ? (m.homeTeamId === teamId ? m.homeScore : m.awayScore) : 0;
          const oppScore = m ? (m.homeTeamId === teamId ? m.awayScore : m.homeScore) : 0;
          const range = formatWeekRange(row.period);
          // Scores are stored when a week settles; the live score of the current week is on Matchup.
          const isPending = Boolean(m) && !result && !isCurrent && currentWeek != null && Boolean(row.period) && row.period.lastWeek < currentWeek;
          return (
            <li key={row.key} className={`flex items-center gap-3 min-h-[60px] px-4 py-2 ${isCurrent ? 'bg-[var(--brand-primary-tint)]' : ''}`}>
              <div className="w-20 shrink-0">
                <div className="text-sm font-semibold text-[var(--text-primary)]">{row.label}</div>
                {range && <div className="text-xs text-[var(--text-secondary)] tabular-nums">{range}</div>}
              </div>
              <div className="flex-1 min-w-0 flex items-center gap-2">
                {m ? (
                  <>
                    <span className="text-xs text-[var(--text-secondary)]">{m.homeTeamId === teamId ? 'vs' : '@'}</span>
                    <span className="hidden sm:inline-flex"><TeamAvatar name={teamName(opponentId)} logo={teams.find(t => t.id === opponentId)?.logo} size="sm" /></span>
                    <span className="truncate text-sm font-semibold text-[var(--text-primary)]">{teamName(opponentId)}</span>
                  </>
                ) : (
                  <span className="text-sm text-[var(--text-secondary)]">Bye</span>
                )}
              </div>
              {result && (
                <div className="shrink-0 flex flex-col items-end gap-0.5">
                  <StatusPill tone={RESULT_TONE[result]} className="w-7 justify-center">{result}</StatusPill>
                  <span className="text-xs font-semibold tabular-nums text-[var(--text-primary)]">
                    {formatScore(myScore)}–{formatScore(oppScore)}
                  </span>
                </div>
              )}
              {isCurrent && m && <StatusPill tone="brand" className="shrink-0">Now</StatusPill>}
              {isPending && <StatusPill tone="neutral" className="shrink-0">Pending</StatusPill>}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
