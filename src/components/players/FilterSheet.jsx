import { Check } from 'lucide-react';
import { Sheet } from '../ui/Sheet';
import { Button } from '../ui/Button';
import { SegmentedControl } from '../ui/Form';
import { AVAILABILITY_OPTIONS, STAT_VIEW_OPTIONS } from './playersFormat';

// Players → "Filters": availability, PWHL team and (before the season) the stat view.
// The caller owns every value; this sheet only shows and changes them.
//   teams: [{ value, label, name }] — `value` is what the team filter compares against.

function TeamOption({ selected, onSelect, children }) {
  return (
    <li>
      <button
        type="button"
        role="radio"
        aria-checked={selected}
        onClick={onSelect}
        className={`w-full min-h-[44px] flex items-center justify-between gap-3 rounded-lg px-3 text-left text-sm cursor-pointer
          transition-colors ${selected
            ? 'bg-[var(--brand-primary-tint)] font-semibold text-[var(--brand-primary-hover)]'
            : 'text-[var(--text-primary)] hover:bg-[var(--bg-surface-alt)]'}`}
      >
        <span className="min-w-0 truncate">{children}</span>
        {selected && <Check className="w-4 h-4 shrink-0" aria-hidden="true" />}
      </button>
    </li>
  );
}

export default function FilterSheet({
  open,
  onClose,
  availability,
  onAvailability,
  team,
  onTeam,
  teams = [],
  statView,
  onStatView,
  showStatView = false,
  onClear,
}) {
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Filters"
      footer={(
        <div className="flex gap-2">
          <Button variant="ghost" onClick={onClear} className="flex-1">Clear</Button>
          <Button variant="primary" onClick={onClose} className="flex-1">Done</Button>
        </div>
      )}
    >
      <div className="flex flex-col gap-5">
        {showStatView && (
          <section className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">Stats</h3>
            <SegmentedControl fullWidth label="Stats" value={statView} onChange={onStatView} options={STAT_VIEW_OPTIONS} />
          </section>
        )}

        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">Availability</h3>
          <SegmentedControl fullWidth label="Availability" value={availability} onChange={onAvailability} options={AVAILABILITY_OPTIONS} />
        </section>

        <section className="flex flex-col gap-2">
          <h3 id="players-team-filter" className="text-sm font-semibold text-[var(--text-primary)]">Team</h3>
          <ul role="radiogroup" aria-labelledby="players-team-filter" className="flex flex-col gap-0.5 -mx-1">
            <TeamOption selected={team === 'all'} onSelect={() => onTeam('all')}>All teams</TeamOption>
            {teams.map(t => (
              <TeamOption key={t.value} selected={team === t.value} onSelect={() => onTeam(t.value)}>
                <span className="font-semibold">{t.label}</span>
                {t.name && <span className="ml-2 text-[var(--text-secondary)] font-normal">{t.name}</span>}
              </TeamOption>
            ))}
          </ul>
        </section>
      </div>
    </Sheet>
  );
}
