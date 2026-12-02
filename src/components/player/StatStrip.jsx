// One row of season stats, no boxes: small label over a tabular value. Fits 343 px with 7 items.
// `items`: [{ label, value }].
export default function StatStrip({ items = [], className = '' }) {
  return (
    <dl className={`grid grid-flow-col auto-cols-fr gap-1 ${className}`}>
      {items.map(item => (
        <div key={item.label} className="min-w-0 flex flex-col items-center text-center">
          <dt className="text-xs font-medium text-[var(--text-secondary)]">{item.label}</dt>
          <dd className="text-base font-semibold tabular-nums text-[var(--text-primary)]">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}
