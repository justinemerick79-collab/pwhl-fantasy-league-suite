import { Lock } from 'lucide-react';
import { Sheet } from '../ui/Sheet';
import { PlayerHeadshot } from '../ui/PlayerHeadshot';
import PwhlTeamLabel from '../PwhlTeamLabel';
import { SlotPill } from './SlotPill';
import { EmptySlotBody } from './LineupSlotRow';

// Move tray (CEO, 2026-12-03, ESPN-style). The player being moved is on top with her pill in Ink; below, every place
// she can move to, as roster rows with their own slot pill (F / D / G / BE). Tapping a place's pill makes the move.
// A place whose player is locked stays visible with a locked pill and the reason.
// The caller builds the rows; this component only shows them:
//   current: { slotLabel, name, image, team, meta, value }
//   options: [{ key, slotLabel, name, image, team, meta, value, empty, disabled, reason, ariaLabel, onSelect }]

function PlaceRow({ pill, opt }) {
  if (opt.empty) {
    return (
      <div className="flex items-center min-h-[56px]">
        {pill}
        <EmptySlotBody />
      </div>
    );
  }
  return (
    <div className="flex items-center gap-3 min-h-[56px] pr-3">
      {pill}
      <PlayerHeadshot src={opt.image} name={opt.name} />
      <span className="flex-1 min-w-0 flex flex-col">
        <span className={`truncate text-sm font-semibold ${opt.disabled ? 'text-slate-500' : 'text-[var(--text-primary)]'}`}>
          {opt.name}
        </span>
        {opt.disabled && opt.reason ? (
          <span className="flex items-center gap-1 text-xs font-semibold text-amber-700">
            <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" /> {opt.reason}
          </span>
        ) : (opt.team !== undefined || opt.meta) ? (
          <span className="flex items-center gap-1.5 min-w-0 text-xs text-[var(--text-secondary)]">
            {opt.team !== undefined && <PwhlTeamLabel code={opt.team} />}
            {opt.meta && <span className="truncate">{opt.meta}</span>}
          </span>
        ) : null}
      </span>
      {opt.value !== undefined && opt.value !== null && (
        <span className="shrink-0 min-w-[3rem] text-right tabular-nums font-semibold text-sm text-[var(--text-primary)]">
          <span className="sr-only">Points: </span>{opt.value}
        </span>
      )}
    </div>
  );
}

export default function MoveSheet({ open, onClose, title, current, options = [], busy = false }) {
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      {current && (
        <div className="-mx-1 mb-2 rounded-lg bg-[var(--bg-surface-alt)]">
          <PlaceRow pill={<SlotPill mode="current" label={current.slotLabel} />} opt={current} />
        </div>
      )}
      {options.length === 0 ? (
        <p className="py-6 text-center text-sm text-slate-500">No eligible spots</p>
      ) : (
        <ul className="-mx-1 flex flex-col divide-y divide-[var(--border-subtle)]" aria-label="Move to">
          {options.map(opt => (
            <li key={opt.key}>
              <PlaceRow
                opt={opt}
                pill={opt.disabled ? (
                  <SlotPill mode="locked" label={opt.slotLabel} ariaLabel={opt.reason || 'Locked'} />
                ) : (
                  <SlotPill mode="target" label={opt.slotLabel} ariaLabel={opt.ariaLabel} onClick={opt.onSelect} disabled={busy} />
                )}
              />
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  );
}
