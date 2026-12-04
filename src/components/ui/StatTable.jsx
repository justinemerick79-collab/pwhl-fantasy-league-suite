import { ChevronDown, ChevronUp } from 'lucide-react';

// Wide stats table (desktop and tablets). Scrolls sideways inside its own container, so the page never does;
// the name column stays put (sticky) so a row is always readable. Sortable heads are buttons with
// `aria-sort` on the <th>. Numbers are right-aligned `tabular-nums`. The name cell is a button that opens
// the row (`onRowClick`), so the row works by keyboard; a click anywhere else on the row does the same.
// The action cell is last and never opens the row.
//
// columns: [{ key, label, align = 'right', sortable = true, format?: (value, row) => node, title? }]
// The name column is separate: `renderName(row)`, headed `nameLabel`, sorted by `nameSortKey` (omit = not sortable).
// `renderLead(row)` puts an action in the name cell, left of the name button (Players: "+" to add); never opens the row.
// `nameWidth` sets the name column's width classes (default 12rem minimum); Players narrows it on phones so stats show.

function ariaSort(active, dir) {
  if (!active) return 'none';
  return dir === 'asc' ? 'ascending' : 'descending';
}

function SortHead({ label, title, active, dir, onSort, align }) {
  const Arrow = dir === 'asc' ? ChevronUp : ChevronDown;
  return (
    <button
      type="button"
      onClick={onSort}
      title={title}
      className={`inline-flex items-center gap-0.5 min-h-[44px] w-full cursor-pointer whitespace-nowrap
        ${align === 'left' ? 'justify-start' : 'justify-end'}
        ${active ? 'text-[var(--text-primary)]' : 'text-slate-500 hover:text-[var(--text-primary)]'}`}
    >
      {label}
      <Arrow className={`w-3 h-3 shrink-0 ${active ? '' : 'invisible'}`} aria-hidden="true" />
    </button>
  );
}

export function StatTable({
  columns,
  rows,
  sortKey,
  sortDir = 'desc',
  onSort,
  rowKey,
  renderName,
  nameLabel = 'Player',
  nameSortKey,
  onRowClick,
  renderAction,
  renderLead,
  actionLabel = 'Actions',
  highlightRow,
  stickyName = true,
  nameWidth = 'min-w-[12rem]',
  caption,
  className = '',
}) {
  const sticky = stickyName ? 'sticky left-0' : '';
  const headCell = 'px-3 text-xs font-semibold text-slate-500 bg-[var(--bg-surface-alt)]';

  return (
    // `relative`: the sr-only caption and action head are absolutely positioned; without a positioned box they escape
    // the sideways scroll and widen the whole page on a phone (same cause as the Home card row in CLAUDE.md).
    <div className={`relative overflow-x-auto rounded-xl border border-[var(--border-primary)] bg-white ${className}`}>
      <table className="w-full border-collapse text-left">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead>
          <tr className="border-b border-[var(--border-primary)]">
            <th
              scope="col"
              aria-sort={nameSortKey && onSort ? ariaSort(sortKey === nameSortKey, sortDir) : undefined}
              className={`${headCell} ${sticky} z-20 ${nameWidth}`}
            >
              {nameSortKey && onSort ? (
                <SortHead
                  label={nameLabel}
                  align="left"
                  active={sortKey === nameSortKey}
                  dir={sortDir}
                  onSort={() => onSort(nameSortKey)}
                />
              ) : nameLabel}
            </th>
            {columns.map(col => {
              const sortable = col.sortable !== false && !!onSort;
              const align = col.align || 'right';
              return (
                <th
                  key={col.key}
                  scope="col"
                  aria-sort={sortable ? ariaSort(sortKey === col.key, sortDir) : undefined}
                  className={`${headCell} ${align === 'left' ? 'text-left' : 'text-right'}`}
                >
                  {sortable ? (
                    <SortHead
                      label={col.label}
                      title={col.title}
                      align={align}
                      active={sortKey === col.key}
                      dir={sortDir}
                      onSort={() => onSort(col.key)}
                    />
                  ) : (
                    <span title={col.title} className="inline-flex items-center min-h-[44px] whitespace-nowrap">{col.label}</span>
                  )}
                </th>
              );
            })}
            {renderAction && (
              <th scope="col" className={headCell}>
                <span className="sr-only">{actionLabel}</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map(row => {
            const lit = highlightRow ? highlightRow(row) : false;
            const cellBg = lit ? 'bg-[var(--brand-primary-tint)]' : 'bg-white group-hover:bg-slate-50';
            return (
              <tr
                key={rowKey(row)}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                className={`group border-b border-[var(--border-subtle)] last:border-b-0 ${onRowClick ? 'cursor-pointer' : ''}`}
              >
                <th scope="row" className={`${sticky} z-10 ${nameWidth} ${renderLead ? 'pl-1 pr-2' : 'px-3'} py-1.5 text-left font-normal ${cellBg}`}>
                  <div className="flex items-center gap-1">
                    {renderLead && (
                      <span className="shrink-0" onClick={(e) => e.stopPropagation()}>{renderLead(row)}</span>
                    )}
                    {onRowClick ? (
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); onRowClick(row); }}
                        className="flex-1 min-w-0 min-h-[44px] flex items-center text-left cursor-pointer rounded-md"
                      >
                        {renderName(row)}
                      </button>
                    ) : renderName(row)}
                  </div>
                </th>
                {columns.map(col => {
                  const value = row[col.key];
                  const align = col.align || 'right';
                  return (
                    <td
                      key={col.key}
                      className={`px-3 py-1.5 text-sm tabular-nums whitespace-nowrap
                        ${align === 'left' ? 'text-left' : 'text-right'}
                        ${sortKey === col.key ? 'font-semibold text-[var(--text-primary)]' : 'text-slate-700'} ${cellBg}`}
                    >
                      {col.format ? col.format(value, row) : value}
                    </td>
                  );
                })}
                {renderAction && (
                  <td
                    onClick={(e) => e.stopPropagation()}
                    className={`px-3 py-1.5 text-right whitespace-nowrap ${cellBg}`}
                  >
                    {renderAction(row)}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
