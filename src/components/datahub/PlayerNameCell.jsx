import { PositionChip } from '../ui/PositionChip';
import PwhlTeamLabel from '../PwhlTeamLabel';

/** Name cell for Data Hub tables: optional rank, position chip, name, PWHL team chip with logo. */
export function PlayerNameCell({ rank, pos, name, teamCode, teamLogo, showTeam = true }) {
  return (
    <span className="flex items-center gap-2 min-w-0 whitespace-nowrap">
      {rank != null && (
        <span className="w-7 shrink-0 text-right text-xs font-semibold text-slate-500 tabular-nums">{rank}</span>
      )}
      {pos && <PositionChip pos={pos} size="sm" />}
      <span className="text-sm font-semibold text-[var(--text-primary)] truncate">{name}</span>
      {showTeam && <PwhlTeamLabel code={teamCode} logo={teamLogo || undefined} />}
    </span>
  );
}
