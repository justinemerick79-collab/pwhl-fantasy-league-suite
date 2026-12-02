// One Admin console card: title, optional one-line hint, the card's controls, optional run log.
// Admin only — may stay dense. The log scrolls inside the card, so a long run never widens the page.

const ADMIN_CARD = 'rounded-xl border border-[var(--border-primary)] bg-white';

export default function AdminCard({
  title,
  hint,
  children,
  log,
  logPlaceholder,
  logTone = 'neutral',
  className = '',
}) {
  const logText = log || logPlaceholder;
  return (
    <section className={`${ADMIN_CARD} p-4 flex flex-col gap-3 min-w-0 ${className}`}>
      <div className="flex flex-col gap-0.5">
        <h2 className="text-base font-semibold text-[var(--text-primary)]">{title}</h2>
        {hint && <p className="text-sm text-[var(--text-secondary)]">{hint}</p>}
      </div>
      {children}
      {logText && (
        <pre
          tabIndex={0}
          aria-label={`${title} log`}
          className={`m-0 max-h-40 overflow-y-auto whitespace-pre-wrap break-words rounded-lg border
            border-[var(--border-subtle)] bg-[var(--bg-surface-alt)] p-3 font-mono text-xs
            ${logTone === 'danger' ? 'text-red-700' : 'text-[var(--text-secondary)]'}`}
        >
          {logText}
        </pre>
      )}
    </section>
  );
}
