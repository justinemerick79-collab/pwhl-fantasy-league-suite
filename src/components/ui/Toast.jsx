import { createPortal } from 'react-dom';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

const ICONS = {
  success: <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" aria-hidden="true" />,
  error: <AlertCircle className="w-5 h-5 text-red-400 shrink-0" aria-hidden="true" />,
  info: <Info className="w-5 h-5 text-slate-300 shrink-0" aria-hidden="true" />,
};

// Toasts sit at the top, below the safe area, so they never cover a bottom sheet, the tab bar or a
// sticky action bar. Ink background; the action (e.g. Undo) is Volt, which the brand allows on Ink only.
export function ToastViewport({ toasts, onDismiss }) {
  // Portalled to <body> like Sheet, so a toast is never trapped under an open sheet.
  return createPortal(
    <div
      className="fixed inset-x-0 z-[1100] flex flex-col items-center gap-2 px-4 pointer-events-none
        top-[calc(12px+env(safe-area-inset-top))]"
    >
      {toasts.map(t => (
        <div
          key={t.id}
          role={t.tone === 'error' ? 'alert' : 'status'}
          className="pointer-events-auto w-full max-w-md flex items-center gap-3 rounded-xl bg-[var(--brand-ink)]
            text-white text-sm font-medium pl-4 pr-1 py-1 min-h-[48px] shadow-lg animate-toast-in"
        >
          {ICONS[t.tone] || ICONS.info}
          <span className="flex-1 py-2">{t.message}</span>
          {t.action && (
            <button
              type="button"
              onClick={() => { t.action.onClick(); onDismiss(t.id); }}
              className="min-h-[44px] px-3 rounded-lg font-semibold text-[var(--brand-highlight)] hover:bg-white/10 cursor-pointer"
            >
              {t.action.label}
            </button>
          )}
          <button
            type="button"
            aria-label="Dismiss"
            onClick={() => onDismiss(t.id)}
            className="w-11 h-11 inline-flex items-center justify-center rounded-lg text-slate-300 hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ))}
    </div>,
    document.body
  );
}
