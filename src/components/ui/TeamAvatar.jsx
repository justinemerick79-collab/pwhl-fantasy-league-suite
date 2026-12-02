import { initials } from './format';

// Fantasy team avatar: two-letter initials in a circle. `mine` = the manager's own team (brand tint).
export function TeamAvatar({ name, size = 'md', mine = false, className = '' }) {
  const dims = size === 'sm' ? 'w-8 h-8 text-xs' : 'w-10 h-10 text-sm';
  const tone = mine
    ? 'bg-[var(--brand-primary-tint)] text-[var(--brand-primary-hover)] border-[var(--brand-primary-border)]'
    : 'bg-slate-100 text-slate-600 border-slate-200';
  return (
    <span
      aria-hidden="true"
      className={`inline-flex items-center justify-center shrink-0 rounded-full border font-semibold ${dims} ${tone} ${className}`}
    >
      {initials(name)}
    </span>
  );
}
