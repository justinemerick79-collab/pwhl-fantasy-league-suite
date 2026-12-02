import { Sheet } from '../ui/Sheet';
import { Button } from '../ui/Button';
import { Countdown } from '../ui/Countdown';

// Draft details: type, pick clock, countdown, draft order and the way in.
// Display only: `canEnter`, the button text and `onEnter` (incl. the simulation fast-start) come from Matchup.
export default function DraftLobbySheet({
  open,
  onClose,
  pickTimeSeconds,
  draftDate,
  now,
  showCountdown,
  order,
  canEnter,
  enterLabel,
  onEnter,
}) {
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Draft"
      footer={
        <div className="flex flex-col gap-2">
          <Button variant="primary" fullWidth disabled={!canEnter} onClick={onEnter}>{enterLabel}</Button>
          {!canEnter && <p className="text-xs text-slate-500 text-center">Opens 1 hour before the draft</p>}
        </div>
      }
    >
      <div className="flex flex-wrap gap-2">
        <span className="rounded-full border border-[var(--border-primary)] bg-[var(--bg-surface-alt)] px-3 py-1 text-sm font-medium">Snake</span>
        <span className="rounded-full border border-[var(--border-primary)] bg-[var(--bg-surface-alt)] px-3 py-1 text-sm font-medium tabular-nums">
          {pickTimeSeconds} s per pick
        </span>
      </div>

      {showCountdown && draftDate && (
        <Countdown target={new Date(draftDate)} now={now} size="lg" className="mt-4 text-[var(--text-primary)]" />
      )}

      <h3 className="mt-6 mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Draft order</h3>
      <ol className="divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-primary)]">
        {order.map((row, idx) => (
          <li key={row.id} className="flex items-center gap-3 min-h-[44px] px-3">
            <span className="w-6 text-sm font-semibold tabular-nums text-slate-500 text-right">{idx + 1}</span>
            <span className="flex-1 min-w-0 truncate text-sm font-semibold text-[var(--text-primary)]">{row.name}</span>
            {row.isCommissioner && <span className="text-xs font-semibold text-slate-500">Commissioner</span>}
          </li>
        ))}
      </ol>
    </Sheet>
  );
}
