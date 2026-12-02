import { Moon } from 'lucide-react';
import { Sheet } from './ui/Sheet';
import { Button } from './ui/Button';
import { TeamAvatar } from './ui/TeamAvatar';
import CelebrationCard from './matchup/CelebrationCard';
import { formatPoints } from './matchup/matchupFormat';

// Result of the week just settled. A win is a peak (Ink + Volt); a loss or tie stays plain.
function ScoreRow({ team, score, mine, lead, onInk }) {
  const scoreTone = onInk
    ? (lead ? 'text-[var(--brand-highlight)]' : 'text-white')
    : 'text-[var(--text-primary)]';
  return (
    <div className="flex items-center gap-3 min-h-[44px]">
      <TeamAvatar name={team?.teamName} logo={team?.logo} mine={mine} size="sm" />
      <span className={`flex-1 min-w-0 truncate text-sm font-semibold text-left ${onInk ? 'text-white' : 'text-[var(--text-primary)]'}`}>
        {team?.teamName || 'Team'}
      </span>
      <span className={`font-sports text-2xl font-black tabular-nums ${scoreTone}`}>{formatPoints(score)}</span>
    </div>
  );
}

export default function MatchupResultModal({ isOpen, onClose, matchup, myTeam, oppTeam, weekNum, isByeWeek }) {
  if (!isOpen || !myTeam) return null;
  if (!isByeWeek && !matchup) return null;

  const isHome = !isByeWeek && matchup ? myTeam.id === matchup.homeTeamId : false;
  const myScore = Number((!isByeWeek && matchup ? (isHome ? matchup.homeScore : matchup.awayScore) : 0) ?? 0);
  const oppScore = Number((!isByeWeek && matchup ? (isHome ? matchup.awayScore : matchup.homeScore) : 0) ?? 0);

  let outcome = 'tie'; // 'win' | 'loss' | 'tie' | 'bye'
  if (isByeWeek) outcome = 'bye';
  else if (myScore > oppScore) outcome = 'win';
  else if (myScore < oppScore) outcome = 'loss';

  const scores = (onInk) => (
    <div className="mt-3 flex flex-col gap-1">
      <ScoreRow team={myTeam} score={myScore} mine lead={myScore > oppScore} onInk={onInk} />
      <ScoreRow team={oppTeam} score={oppScore} lead={oppScore > myScore} onInk={onInk} />
    </div>
  );

  return (
    <Sheet
      open
      onClose={onClose}
      title={`Week ${weekNum}`}
      footer={<Button variant="primary" fullWidth onClick={onClose}>Done</Button>}
    >
      {outcome === 'win' && <CelebrationCard title="Win">{scores(true)}</CelebrationCard>}
      {(outcome === 'loss' || outcome === 'tie') && (
        <section className="rounded-xl border border-[var(--border-primary)] p-4 text-center">
          <h3 className="font-sports text-2xl font-bold text-[var(--text-primary)]">{outcome === 'loss' ? 'Loss' : 'Tie'}</h3>
          {scores(false)}
        </section>
      )}
      {outcome === 'bye' && (
        <section className="py-6 flex flex-col items-center gap-2 text-center">
          <Moon className="w-8 h-8 text-slate-400" aria-hidden="true" />
          <h3 className="font-sports text-2xl font-bold text-[var(--text-primary)]">Bye week</h3>
        </section>
      )}
    </Sheet>
  );
}
