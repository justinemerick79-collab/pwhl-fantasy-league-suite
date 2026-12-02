import { POSITION_STYLES, POSITION_NAMES } from './positions';

// Position chip: F / D / G. The letter carries the meaning; the colour helps scanning.
// Fixed width so rows line up in a column.
export function PositionChip({ pos, size = 'md', className = '' }) {
  const key = String(pos || '').toUpperCase();
  const tone = POSITION_STYLES[key] || 'text-slate-600 bg-slate-100';
  const dims = size === 'sm' ? 'w-6 h-5' : 'w-7 h-6';
  return (
    <span
      aria-label={POSITION_NAMES[key] || (key ? `Position ${key}` : 'No position')}
      className={`inline-flex items-center justify-center shrink-0 rounded-md text-xs font-semibold ${dims} ${tone} ${className}`}
    >
      <span aria-hidden="true">{key || '–'}</span>
    </span>
  );
}
