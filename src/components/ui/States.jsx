import { AlertCircle, RotateCw } from 'lucide-react';
import { Button } from './Button';

// Screen-level and inline states. Minimal copy: titles ≤ 5 words, one action, no paragraphs.

/** A load failed. Title says what (≤ 5 words); Retry re-runs the load. */
export function ErrorState({ title = "Couldn't load", onRetry, className = '' }) {
  return (
    <div role="alert" className={`flex flex-col items-center justify-center text-center gap-3 py-16 px-4 ${className}`}>
      <AlertCircle className="w-8 h-8 text-red-600" aria-hidden="true" />
      <h2 className="text-lg font-semibold text-[var(--text-primary)]">{title}</h2>
      {onRetry && (
        <Button variant="secondary" onClick={onRetry}>
          <RotateCw className="w-4 h-4" aria-hidden="true" /> Retry
        </Button>
      )}
    </div>
  );
}

/** Nothing here yet. One title and, at most, one action. */
export function EmptyState({ icon, title, action, className = '' }) {
  return (
    <div className={`flex flex-col items-center justify-center text-center gap-3 py-12 px-4 ${className}`}>
      {icon && <div className="text-slate-400" aria-hidden="true">{icon}</div>}
      <h2 className="text-base font-semibold text-[var(--text-primary)]">{title}</h2>
      {action}
    </div>
  );
}

/** Field or form error, under the thing it is about. ≤ 12 words: what happened and what to do. */
export function InlineError({ children, className = '' }) {
  if (!children) return null;
  return (
    <p role="alert" className={`flex items-start gap-1.5 text-sm text-red-700 ${className}`}>
      <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

/** Grey placeholder block while content loads. Size it with className. */
export function Skeleton({ className = '' }) {
  return <div className={`rounded-lg bg-slate-200/70 motion-safe:animate-pulse ${className}`} aria-hidden="true" />;
}

/** Placeholder player/list rows: use instead of a full-screen "Loading…" text. */
export function SkeletonRows({ count = 6, className = '' }) {
  return (
    <div className={`flex flex-col gap-2 ${className}`} role="status" aria-label="Loading">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="flex items-center gap-3 rounded-xl border border-[var(--border-subtle)] bg-white p-3">
          <Skeleton className="w-8 h-6" />
          <div className="flex-1 flex flex-col gap-1.5">
            <Skeleton className="h-3.5 w-2/5" />
            <Skeleton className="h-3 w-1/4" />
          </div>
          <Skeleton className="w-10 h-4" />
        </div>
      ))}
    </div>
  );
}

/** Quiet "Updating" for background reloads: content stays on screen. Derive `show` from a stamp. */
export function UpdatingIndicator({ show = true, className = '' }) {
  if (!show) return null;
  return (
    <span role="status" className={`inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] ${className}`}>
      <RotateCw className="w-3.5 h-3.5 motion-safe:animate-spin" aria-hidden="true" /> Updating
    </span>
  );
}
