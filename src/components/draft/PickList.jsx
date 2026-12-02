import { PositionChip } from '../ui/PositionChip';

// Compact pick rows: "12. Ice Queens · Sarah Fillier" with the position chip.
// `rows` are pre-resolved: { key, pickNumber, teamName, playerName, pos, mine }.
// With `onOpen`, the row opens the player card. `showTeam={false}` drops the team (team-grouped lists).
export default function PickList({ rows, onOpen, showTeam = true, label }) {
  return (
    <ol aria-label={label} className="flex flex-col divide-y divide-[var(--border-subtle)]">
      {rows.map(row => {
        const body = (
          <>
            <span className="w-8 shrink-0 text-right text-sm font-semibold tabular-nums text-[var(--text-secondary)]">
              {row.pickNumber}.
            </span>
            <PositionChip pos={row.pos} size="sm" />
            <span className="flex-1 min-w-0 truncate text-sm">
              {showTeam && (
                <span className={row.mine ? 'font-semibold text-[var(--brand-primary-hover)]' : 'text-[var(--text-secondary)]'}>
                  {row.teamName} ·{' '}
                </span>
              )}
              <span className="font-semibold text-[var(--text-primary)]">{row.playerName}</span>
            </span>
          </>
        );
        const rowClass = 'w-full min-h-[44px] flex items-center gap-2 px-2 text-left';
        return (
          <li key={row.key}>
            {onOpen ? (
              <button type="button" onClick={() => onOpen(row)} className={`${rowClass} rounded-lg cursor-pointer hover:bg-slate-900/[0.03]`}>
                {body}
              </button>
            ) : (
              <div className={rowClass}>{body}</div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
