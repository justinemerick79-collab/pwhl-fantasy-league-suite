import { Lock } from 'lucide-react';
import { Sheet } from '../ui/Sheet';
import { PositionChip } from '../ui/PositionChip';
import PwhlTeamLabel from '../PwhlTeamLabel';

// Bottom sheet listing only the valid places for a lineup move (tap-to-move, RO-01).
// The caller builds `options` from the lineup; this component only shows them:
//   { key, pos, label, team, meta, value, disabled, reason, onSelect }
// A disabled option stays visible with its reason ("Locked — game started 7:00 PM").

export default function MoveSheet({ open, onClose, title, options = [], busy = false }) {
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      {options.length === 0 ? (
        <p className="py-6 text-center text-sm text-slate-500">No open slots</p>
      ) : (
        <ul className="-mx-1 flex flex-col gap-1">
          {options.map(opt => {
            const disabled = busy || opt.disabled;
            return (
              <li key={opt.key}>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={opt.onSelect}
                  className="w-full min-h-[56px] flex items-center gap-3 rounded-lg px-3 py-2 text-left cursor-pointer
                    transition-colors enabled:hover:bg-[var(--bg-surface-alt)] disabled:cursor-not-allowed"
                >
                  {opt.pos ? <PositionChip pos={opt.pos} /> : <span className="w-7 shrink-0" aria-hidden="true" />}
                  <span className="flex-1 min-w-0 flex flex-col">
                    <span className={`truncate text-sm font-semibold ${opt.disabled ? 'text-slate-500' : 'text-[var(--text-primary)]'}`}>
                      {opt.label}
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
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Sheet>
  );
}
