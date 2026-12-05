import { ChevronRight } from 'lucide-react';

/**
 * Breadcrumb trail: `items` = [{ label, onClick? }], the last one is the current page (no link, aria-current).
 * Real links (href) so a long-press or middle-click opens a new tab; a plain click calls onClick instead.
 * Wraps on a phone; each link has a 44 px tall tap area.
 */
export function Breadcrumbs({ items, className = '' }) {
  return (
    <nav aria-label="Breadcrumb" className={className}>
      <ol className="flex flex-wrap items-center gap-x-1 text-sm">
        {items.map((item, i) => {
          const last = i === items.length - 1;
          return (
            <li key={`${item.label}-${i}`} className="flex items-center gap-1 min-w-0">
              {last ? (
                <span aria-current="page" className="font-semibold text-[var(--text-primary)] truncate max-w-[16rem] py-2">{item.label}</span>
              ) : (
                <a
                  href={item.href}
                  onClick={(e) => {
                    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                    e.preventDefault();
                    item.onClick?.();
                  }}
                  className="inline-flex items-center min-h-[44px] text-[var(--brand-primary-hover)] font-medium hover:underline truncate max-w-[12rem]"
                >
                  {item.label}
                </a>
              )}
              {!last && <ChevronRight className="w-4 h-4 shrink-0 text-slate-400" aria-hidden="true" />}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
