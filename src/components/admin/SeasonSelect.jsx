import { useId } from 'react';
import { inputClass } from '../ui/styles';

// Labelled season dropdown for the Admin console (16 px text, 44 px tall, full width).
export default function SeasonSelect({ label = 'Season', value, onChange, seasons, includeAll = false, className = '' }) {
  const id = useId();
  return (
    <div className={`flex flex-col gap-1.5 min-w-0 ${className}`}>
      <label htmlFor={id} className="text-sm font-medium text-[var(--text-primary)]">{label}</label>
      <select
        id={id}
        value={value}
        onChange={e => onChange(e.target.value)}
        className={`${inputClass} cursor-pointer`}
      >
        {includeAll && <option value="all">All seasons</option>}
        {seasons.map(s => (
          <option key={s.id} value={s.season_id}>{s.season_name}</option>
        ))}
      </select>
    </div>
  );
}
