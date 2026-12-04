import { Lock } from 'lucide-react';
import { PlayerRow } from '../ui/PlayerRow';
import { PositionChip } from '../ui/PositionChip';

// One lineup row on the Roster screen: a starter slot (filled or empty) or a bench player.
// Built on the kit PlayerRow (default density, 56 px). Tap the row → player card (`onOpen`);
// the action cell (Move / Start / Locked) is a separate target. `dragProps` are spread on the
// row only on fine pointers (HTML drag-and-drop is an extra; it does not work on iPhone).

export function LockedTag({ reason }) {
  return (
    <span
      title={reason || 'Locked'}
      className="inline-flex items-center gap-1 min-h-[44px] px-2 text-xs font-semibold text-amber-700 whitespace-nowrap"
    >
      <Lock className="w-3.5 h-3.5" aria-hidden="true" />
      Locked
      {reason && reason !== 'Locked' && <span className="sr-only">: {reason}</span>}
    </span>
  );
}

export default function LineupSlotRow({
  pos,
  player,
  meta,
  value,
  badges,
  onOpen,
  action,
  emptyAction,
  dragProps,
}) {
  if (!player) {
    return (
      <li {...dragProps}>
        <div className="flex items-center min-h-[56px] bg-white">
          <span className="flex-1 min-w-0 flex items-center gap-3 px-3 py-2">
            <PositionChip pos={pos} />
            <span className="text-sm text-slate-600">Empty {pos} slot</span>
          </span>
          {emptyAction && <div className="shrink-0 pr-2 flex items-center">{emptyAction}</div>}
        </div>
      </li>
    );
  }

  return (
    <li {...dragProps}>
      <PlayerRow
        pos={player.pos || pos}
        name={player.name}
        image={player.player_image || ''}
        team={player.team}
        teamLogo={player.teamLogo}
        meta={meta}
        value={value}
        valueLabel="Points"
        badges={badges}
        onOpen={onOpen}
        action={action}
      />
    </li>
  );
}
