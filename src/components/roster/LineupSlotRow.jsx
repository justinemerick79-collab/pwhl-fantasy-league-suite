import { PlayerRow } from '../ui/PlayerRow';

// One lineup row on the Roster screen: a starter slot (filled or empty) or a bench player.
// Built on the kit PlayerRow (default density, 56 px): slot pill (F / D / G / BE, roster/SlotPill.jsx), headshot,
// name. The pill is the move control (CEO, 2026-12-03); tap the rest of the row → player card (`onOpen`).
// `dragProps` are spread on the row only on fine pointers (HTML drag-and-drop is an extra; it does not work on iPhone).

// `blank`: no "Empty" word (before the draft every slot is empty, so the word adds nothing).
export function EmptySlotBody({ blank = false }) {
  return (
    <span className="flex-1 min-w-0 flex items-center gap-3 pl-1 pr-3 py-2">
      <span className="w-10 h-10 shrink-0 rounded-full border border-dashed border-slate-300" aria-hidden="true" />
      {!blank && <span className="text-sm text-slate-500">Empty</span>}
    </span>
  );
}

export default function LineupSlotRow({
  pos,
  pill,
  player,
  meta,
  detail,
  value,
  badges,
  onOpen,
  dragProps,
  blank = false,
}) {
  if (!player) {
    return (
      <li {...dragProps}>
        <div className="flex items-center min-h-[56px] bg-white">
          <div className="shrink-0 pl-1 flex items-center">{pill}</div>
          <EmptySlotBody blank={blank} />
          <span className="sr-only">{`Empty ${pos} slot`}</span>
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
        detail={detail}
        value={value}
        valueLabel="Points"
        badges={badges}
        onOpen={onOpen}
        lead={pill}
        hidePos
      />
    </li>
  );
}
