import { Lock } from 'lucide-react';
import PwhlTeamLabel from '../PwhlTeamLabel';
import { PositionChip } from './PositionChip';
import { PlayerHeadshot } from './PlayerHeadshot';

// The one player row (fantasy-patterns.md → "Player row"). Used in Roster, Players, Draft room, Matchup,
// trade and waiver lists. Tap the row → player card (`onOpen`); the `action` sits in its own cell, never
// inside the row button, so the two targets do not overlap. Callers format `value` (1 decimal for points).
// `image` (the feed's `player_image`; '' for none) adds the headshot before the name; the position chip then moves to
// the second line. `lead` is a second action, left of the headshot (Players: "+" to add; Roster: the slot pill), also
// its own target. `hidePos` drops the chip when `lead` already says the position. `detail` is an optional third line
// (a live game's stat line, so it is not cut off on a phone).

const DENSITY = {
  compact: { row: 'min-h-[44px]', open: 'py-1.5 gap-2', name: 'text-sm', wrap: '' },
  default: { row: 'min-h-[56px]', open: 'py-2 gap-3', name: 'text-sm', wrap: '' },
  card: { row: 'min-h-[64px] rounded-xl border border-[var(--border-primary)]', open: 'py-3 gap-3', name: 'text-sm', wrap: 'px-1' },
};

export function PlayerRow({
  pos,
  name,
  team,
  teamLogo,
  meta,
  detail,
  value,
  valueLabel,
  badges,
  onOpen,
  action,
  density = 'default',
  selected = false,
  selectable = false, // row is a choice in a list (e.g. pick a player to drop): announces selected / not selected
  mine = false,
  locked = false,
  lockReason,
  image,
  lead,
  hidePos = false,
  className = '',
}) {
  const d = DENSITY[density] || DENSITY.default;
  const compact = density === 'compact';
  const bg = selected
    ? 'bg-[var(--brand-primary-tint)] ring-2 ring-inset ring-[var(--brand-primary)]'
    : mine
      ? 'bg-[var(--brand-primary-tint)]'
      : 'bg-white';

  const lockedTag = locked && (
    <span
      title={lockReason || 'Locked'}
      className="inline-flex items-center gap-1 shrink-0 text-xs font-semibold text-amber-700"
    >
      <Lock className="w-3.5 h-3.5" aria-hidden="true" />
      Locked
      {lockReason && <span className="sr-only">: {lockReason}</span>}
    </span>
  );

  const withImage = image !== undefined;
  const chipInName = !hidePos && !withImage;
  const chipInMeta = !hidePos && withImage && !compact;

  const body = (
    <>
      {chipInName && <PositionChip pos={pos} />}
      {withImage && <PlayerHeadshot src={image} name={name} size={compact ? 'sm' : 'md'} />}
      <span className="flex-1 min-w-0 flex flex-col">
        <span className="flex items-center gap-1.5 min-w-0">
          <span className={`truncate font-semibold text-[var(--text-primary)] ${d.name}`}>{name}</span>
          {badges}
          {compact && lockedTag}
        </span>
        {!compact && (team || meta || locked || chipInMeta) && (
          <span className="flex items-center gap-1.5 min-w-0 text-xs text-[var(--text-secondary)]">
            {chipInMeta && <PositionChip pos={pos} size="sm" />}
            {team !== undefined && <PwhlTeamLabel code={team} logo={teamLogo} />}
            {meta && <span className="truncate">{meta}</span>}
            {lockedTag}
          </span>
        )}
        {!compact && detail && (
          <span className="text-xs text-[var(--text-secondary)] truncate">{detail}</span>
        )}
      </span>
      {compact && team !== undefined && <PwhlTeamLabel code={team} logo={teamLogo} />}
      {value !== undefined && value !== null && value !== '' && (
        <span className="shrink-0 min-w-[3rem] text-right tabular-nums font-semibold text-sm text-[var(--text-primary)]">
          {valueLabel && <span className="sr-only">{valueLabel}: </span>}
          {value}
        </span>
      )}
    </>
  );

  const openClass = `flex-1 min-w-0 min-h-[44px] flex items-center text-left ${lead ? 'pl-1 pr-3' : 'px-3'} ${d.open} ${d.wrap}`;

  return (
    <div
      aria-current={selected || undefined}
      className={`flex items-center ${d.row} ${bg} ${className}`}
    >
      {lead && <div className="shrink-0 pl-1 flex items-center">{lead}</div>}
      {onOpen ? (
        <button
          type="button"
          onClick={onOpen}
          aria-pressed={selectable ? !!selected : undefined}
          className={`${openClass} self-stretch rounded-lg cursor-pointer hover:bg-slate-900/[0.03]`}
        >
          {body}
        </button>
      ) : (
        <div className={openClass}>{body}</div>
      )}
      {action && <div className="shrink-0 pr-2 flex items-center">{action}</div>}
    </div>
  );
}
