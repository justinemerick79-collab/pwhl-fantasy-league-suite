import { Check, Shield } from 'lucide-react';
import CelebrationCard from './matchup/CelebrationCard';
import { formatPoints } from './matchup/matchupFormat';
import { leaguePeriods, leagueWeekLabel } from '../services/leaguePeriods';

/**
 * Playoff bracket for the Standings tab. Pure display: the bracket itself is
 * built on the server (functions/playoffs.js) and stored as matchup documents
 * with `isPlayoff: true`, plus `league.playoffs` for seeds, byes and champion.
 *
 * Optional: `myTeamId` highlights my team; `className` sets the grid placement (the parent's layout).
 */
const roundLabel = (round, totalRounds) => {
  const fromEnd = totalRounds - round;
  if (fromEnd === 0) return 'Final';
  if (fromEnd === 1) return 'Semifinals';
  if (fromEnd === 2) return 'Quarterfinals';
  return `Round ${round}`;
};

// Server reason codes (functions/playoffs.js) in short words.
const NO_PLAYOFF_REASON = {
  off: '',
  'fewer than 2 playoff teams': 'Not enough teams',
  'not enough playoff weeks': 'Not enough weeks',
};

const LABEL = 'text-xs font-semibold uppercase tracking-wide text-slate-500';

function Side({ seed, name, score, won, done, mine }) {
  return (
    <div className={`flex items-center gap-2 text-sm rounded-md px-1 ${mine ? 'bg-[var(--brand-primary-tint)]' : ''}
      ${done && !won ? 'text-slate-500 font-medium' : 'text-[var(--text-primary)]'} ${won ? 'font-bold' : 'font-medium'}`}>
      <span className="w-4 shrink-0" aria-hidden={!won}>
        {won && <Check className="w-4 h-4 text-emerald-600" aria-label="Winner" />}
      </span>
      <span className="flex-1 min-w-0 truncate">#{seed} {name}</span>
      <span className="shrink-0 tabular-nums">{done ? formatPoints(score) : '–'}</span>
    </div>
  );
}

export default function PlayoffBracket({ leagueData, teams, rankedTeams, playoffMatchups, myTeamId, className = 'lg:col-span-5' }) {
  const playoffs = leagueData?.playoffs;
  const playoffWeeks = leagueData?.schedule?.playoffWeeks || [];
  const nameOf = (id) => teams.find(t => t.id === id)?.teamName || 'Team';
  const playoffTeams = Math.min(Number(leagueData?.scheduleSettings?.playoffTeams ?? 4) || 0, teams.length, 8);
  const mineRow = (id) => Boolean(myTeamId && id === myTeamId);

  let body;
  if (playoffs?.status === 'none') {
    const reason = NO_PLAYOFF_REASON[playoffs.reason];
    body = <p className="text-sm text-slate-500">No playoffs{reason ? ` · ${reason}` : ''}</p>;
  } else if (!playoffs && playoffTeams === 0) {
    body = <p className="text-sm text-slate-500">No playoffs</p>;
  } else if (!playoffs) {
    body = playoffWeeks.length === 0 ? (
      <p className="text-sm text-slate-500">Set after the draft</p>
    ) : (
      <div className="space-y-3">
        <p className="text-sm text-slate-600 tabular-nums">Top {playoffTeams} · from week {playoffWeeks[0]}</p>
        <div>
          <h4 className={LABEL}>If the season ended today</h4>
          <ol className="mt-2 space-y-1">
            {rankedTeams.slice(0, playoffTeams).map((t, i) => (
              <li
                key={t.id}
                aria-current={mineRow(t.id) || undefined}
                className={`text-sm font-medium rounded-lg px-3 py-2 border ${mineRow(t.id)
                  ? 'bg-[var(--brand-primary-tint)] border-[var(--brand-primary-border)] text-[var(--brand-primary-hover)] font-semibold'
                  : 'bg-[var(--bg-surface-alt)] border-[var(--border-subtle)] text-[var(--text-primary)]'}`}
              >
                <span className="tabular-nums">#{i + 1}</span> {t.teamName}
              </li>
            ))}
          </ol>
        </div>
      </div>
    );
  } else {
    const seedOf = Object.fromEntries((playoffs.seeds || []).map((id, i) => [id, i + 1]));
    const firstRoundByes = (playoffs.seeds || []).slice(0, Math.max(0, 2 ** (playoffs.totalRounds || 0) - (playoffs.seeds || []).length));
    const rounds = Array.from({ length: playoffs.totalRounds || 0 }, (_, i) => i + 1);
    const championFinal = playoffs.championTeamId
      ? playoffMatchups.find(m => m.round === playoffs.totalRounds && m.status === 'completed'
        && (m.homeTeamId === playoffs.championTeamId || m.awayTeamId === playoffs.championTeamId))
      : null;
    const championScore = championFinal
      ? (championFinal.homeTeamId === playoffs.championTeamId
        ? [championFinal.homeScore, championFinal.awayScore]
        : [championFinal.awayScore, championFinal.homeScore])
      : null;
    body = (
      <div className="space-y-5">
        {playoffs.championTeamId && (
          <CelebrationCard title="Champion" name={nameOf(playoffs.championTeamId)}>
            {championScore && (
              <p className="mt-2 font-sports text-2xl font-black tabular-nums">
                {formatPoints(championScore[0])} – {formatPoints(championScore[1])}
              </p>
            )}
          </CelebrationCard>
        )}
        {rounds.map(r => {
          const games = playoffMatchups.filter(m => m.round === r).sort((a, b) => (a.homeSeed || 0) - (b.homeSeed || 0));
          const isFinal = r === playoffs.totalRounds;
          return (
            <div key={r}>
              <h4 className={LABEL}>
                {roundLabel(r, playoffs.totalRounds)}{games[0] ? ` · ${leagueWeekLabel(leaguePeriods(leagueData), games[0].week)}` : ''}
              </h4>
              <div className="space-y-2 mt-2">
                {games.length === 0 && <p className="text-sm text-slate-500">TBD</p>}
                {games.map(m => {
                  const done = m.status === 'completed';
                  return (
                    <div key={m.id} className={`${isFinal ? 'border-[var(--brand-primary-border)]' : 'border-[var(--border-primary)]'} bg-[var(--bg-surface-alt)] border p-2 rounded-xl space-y-1`}>
                      <Side seed={m.homeSeed} name={nameOf(m.homeTeamId)} score={m.homeScore} done={done} won={done && m.winnerId === m.homeTeamId} mine={mineRow(m.homeTeamId)} />
                      <Side seed={m.awaySeed} name={nameOf(m.awayTeamId)} score={m.awayScore} done={done} won={done && m.winnerId === m.awayTeamId} mine={mineRow(m.awayTeamId)} />
                    </div>
                  );
                })}
                {r === 1 && firstRoundByes.map(id => (
                  <div key={id} className={`text-sm font-medium text-slate-600 border border-dashed border-[var(--border-strong)] rounded-xl px-3 py-2 ${mineRow(id) ? 'bg-[var(--brand-primary-tint)]' : 'bg-white'}`}>
                    #{seedOf[id]} {nameOf(id)} · Bye
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div className={`${className} bg-white border border-[var(--border-primary)] p-4 md:p-6 rounded-xl`}>
      <h3 className="text-lg font-semibold text-[var(--text-primary)] mb-4 flex items-center gap-2">
        <Shield className="w-5 h-5 text-[var(--brand-primary)]" aria-hidden="true" /> Playoffs
      </h3>
      {body}
    </div>
  );
}
