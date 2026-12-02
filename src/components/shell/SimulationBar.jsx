import { CalendarDays, FastForward, Plus, RefreshCw, Power } from 'lucide-react';

// Admin-only simulation controls. Dense by design, but every control is a 44 px target and it wraps at 375 px.
export default function SimulationBar({ label, dateText, busy, syncing, onAdvanceDay, onSkipWeek, onSync, onEnd }) {
  const btn = `inline-flex items-center gap-1.5 min-h-[44px] px-3 rounded-lg text-sm font-semibold
    disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer`;
  return (
    <div className="bg-[var(--bg-surface-alt)] border-b border-[var(--border-primary)]">
      <div className="max-w-6xl mx-auto px-4 py-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700">
          <span className="w-2 h-2 rounded-full bg-amber-500" aria-hidden="true" /> {label}
        </span>
        <span className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
          <CalendarDays className="w-3.5 h-3.5" aria-hidden="true" /> {dateText}
        </span>
        <div className="ml-auto flex flex-wrap gap-1">
          <button type="button" onClick={onAdvanceDay} disabled={busy} className={`${btn} text-[var(--text-primary)] hover:bg-white`}>
            <Plus className="w-4 h-4" aria-hidden="true" /> 1 day
          </button>
          <button type="button" onClick={onSkipWeek} disabled={busy} className={`${btn} text-[var(--text-primary)] hover:bg-white`}>
            <FastForward className="w-4 h-4" aria-hidden="true" /> End week
          </button>
          <button type="button" onClick={onSync} disabled={busy || syncing} className={`${btn} text-[var(--text-primary)] hover:bg-white`}>
            <RefreshCw className={`w-4 h-4 ${syncing ? 'motion-safe:animate-spin' : ''}`} aria-hidden="true" /> Sync
          </button>
          <button type="button" onClick={onEnd} disabled={busy} className={`${btn} text-red-700 hover:bg-red-50`}>
            <Power className="w-4 h-4" aria-hidden="true" /> End
          </button>
        </div>
      </div>
    </div>
  );
}
