import { formatPoints } from '../matchup/matchupFormat';
import { gameDateText, gameStatLine } from './playerFormat';

// One game in the player card's "Last 5 games": two lines, points on the right.
//   Sat, Dec 6 · vs BOS · W 3-2
//   1G · 1A · +1 · 3SOG                       4.5
// `game` is a row from pwhlService.fetchPlayerGameHistory.
export default function GameLogRow({ game, isGoalie }) {
  const head = [gameDateText(game.date), game.matchupLabel, game.result].filter(Boolean).join(' · ');
  return (
    <li className="flex items-center gap-3 min-h-[56px] py-2">
      <span className="flex-1 min-w-0 flex flex-col">
        <span className="truncate text-sm font-semibold text-[var(--text-primary)]">{head}</span>
        <span className="truncate text-xs text-[var(--text-secondary)]">{gameStatLine(game.stats, isGoalie)}</span>
      </span>
      <span className="shrink-0 min-w-[3rem] text-right tabular-nums font-semibold text-sm text-[var(--text-primary)]">
        <span className="sr-only">Points: </span>{formatPoints(game.points)}
      </span>
    </li>
  );
}
