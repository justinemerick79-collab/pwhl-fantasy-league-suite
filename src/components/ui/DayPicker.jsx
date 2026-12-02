import { ChevronLeft, ChevronRight } from 'lucide-react';
import { IconButton } from './Button';
import { parseDay } from './format';

// One week of days: chevrons move a week, each of the 7 cells picks a day.
// Fits 343 px (iPhone SE content width) with no scroll. Dates are 'YYYY-MM-DD' (league days, Pacific).
export function DayPicker({ days = [], value, onChange, onPrevWeek, onNextWeek, canPrev = true, canNext = true, weekLabel, className = '' }) {
  return (
    <div className={`flex flex-col gap-1 ${className}`}>
      <div className="flex items-center justify-between gap-2">
        <IconButton label="Previous week" onClick={onPrevWeek} disabled={!canPrev || !onPrevWeek} className="disabled:opacity-30 disabled:cursor-not-allowed">
          <ChevronLeft className="w-5 h-5" aria-hidden="true" />
        </IconButton>
        <span className="text-sm font-semibold text-[var(--text-primary)] truncate">{weekLabel}</span>
        <IconButton label="Next week" onClick={onNextWeek} disabled={!canNext || !onNextWeek} className="disabled:opacity-30 disabled:cursor-not-allowed">
          <ChevronRight className="w-5 h-5" aria-hidden="true" />
        </IconButton>
      </div>
      <div className="grid grid-cols-7 gap-1">
        {days.map(day => {
          const d = parseDay(day.date);
          const selected = day.date === value;
          const weekday = d.toLocaleDateString(undefined, { weekday: 'narrow' });
          const full = d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
          const tone = selected
            ? 'bg-[var(--brand-primary)] text-white'
            : day.isToday
              ? 'bg-[var(--brand-primary-tint)] text-[var(--brand-primary-hover)]'
              : 'text-[var(--text-primary)] enabled:hover:bg-[var(--bg-surface-alt)]';
          return (
            <button
              key={day.date}
              type="button"
              aria-pressed={selected}
              aria-current={day.isToday ? 'date' : undefined}
              aria-label={day.label ? `${full}, ${day.label}` : full}
              disabled={day.disabled}
              onClick={() => onChange?.(day.date)}
              className={`min-w-0 min-h-[44px] flex flex-col items-center justify-center rounded-lg py-1 leading-tight
                transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${tone}`}
            >
              <span className={`text-xs ${selected ? 'text-white/80' : 'text-[var(--text-secondary)]'}`}>
                {day.isToday ? 'Today' : weekday}
              </span>
              <span className="text-sm font-semibold tabular-nums">{d.getDate()}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
