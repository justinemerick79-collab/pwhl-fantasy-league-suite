import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { Button, IconButton } from './Button';

// Open sheets, newest last: Escape and the focus trap act on the top one only.
const openStack = [];

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// Every modal in the app. Give it a `title`, or an `ariaLabel` when the visible heading is custom. Bottom sheet on phones, centred card from 768 px.
// Closes on Escape and backdrop tap, keeps keyboard focus inside, returns focus when closed.
export function Sheet({ open, onClose, title, ariaLabel, children, footer, size = 'md', hideClose = false }) {
  const panelRef = useRef(null);
  const onCloseRef = useRef(onClose);
  const titleId = useId();

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return undefined;
    const token = {};
    openStack.push(token);
    const previouslyFocused = document.activeElement;
    const panel = panelRef.current;
    const first = panel?.querySelector(FOCUSABLE);
    (first || panel)?.focus();

    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e) => {
      if (openStack[openStack.length - 1] !== token) return;
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current?.();
        return;
      }
      if (e.key !== 'Tab' || !panel) return;
      const items = [...panel.querySelectorAll(FOCUSABLE)];
      if (items.length === 0) { e.preventDefault(); return; }
      const firstItem = items[0];
      const lastItem = items[items.length - 1];
      if (e.shiftKey && document.activeElement === firstItem) { e.preventDefault(); lastItem.focus(); }
      else if (!e.shiftKey && document.activeElement === lastItem) { e.preventDefault(); firstItem.focus(); }
    };
    document.addEventListener('keydown', onKeyDown);

    return () => {
      document.removeEventListener('keydown', onKeyDown);
      openStack.splice(openStack.indexOf(token), 1);
      document.body.style.overflow = overflow;
      if (previouslyFocused && typeof previouslyFocused.focus === 'function') previouslyFocused.focus();
    };
  }, [open]);

  if (!open) return null;

  // 'full': nearly the whole screen on a phone (a team's roster, the trade steps); a large card from 768 px.
  const width = size === 'full'
    ? 'h-[94dvh] max-h-[94dvh] md:h-auto md:max-h-[90dvh] md:max-w-2xl flex flex-col'
    : `max-h-[90dvh] ${size === 'lg' ? 'md:max-w-2xl' : 'md:max-w-md'}`;

  return createPortal(
    <div
      className="fixed inset-0 z-[1000] flex items-end md:items-center justify-center md:p-4 bg-[rgba(11,16,38,0.5)] animate-fade-in"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onCloseRef.current?.(); }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        aria-label={title ? undefined : ariaLabel}
        tabIndex={-1}
        className={`w-full ${width} overflow-y-auto bg-white shadow-lg outline-none
          rounded-t-2xl md:rounded-2xl sheet-panel
          px-4 pt-2 pb-[calc(16px+env(safe-area-inset-bottom))] md:p-6`}
      >
        <div className="md:hidden shrink-0 mx-auto mb-2 h-1 w-10 rounded-full bg-slate-200" aria-hidden="true" />
        {(title || !hideClose) && (
          <div className="flex items-start justify-between gap-2 mb-3">
            {title ? (
              <h2 id={titleId} className="text-lg font-semibold text-[var(--text-primary)] pt-2">{title}</h2>
            ) : <span />}
            {!hideClose && (
              <IconButton label="Close" onClick={() => onCloseRef.current?.()} className="-mr-2 -mt-1 shrink-0">
                <X className="w-5 h-5" />
              </IconButton>
            )}
          </div>
        )}
        {children}
        {footer && <div className="mt-4">{footer}</div>}
      </div>
    </div>,
    document.body
  );
}

// Yes/no question. Use the action as the button text ("Drop Sarah Fillier"), never "OK".
export function ConfirmSheet({ open, title, body, confirmLabel = 'Confirm', cancelLabel = 'Cancel', tone = 'default', onConfirm, onCancel }) {
  return (
    <Sheet open={open} onClose={onCancel} title={title} hideClose>
      {body && <p className="text-sm text-[var(--text-secondary)] -mt-1 whitespace-pre-line">{body}</p>}
      <div className="mt-5 flex flex-col-reverse md:flex-row md:justify-end gap-2">
        <Button variant="secondary" onClick={onCancel} className="w-full md:w-auto">{cancelLabel}</Button>
        <Button variant={tone === 'danger' ? 'danger' : 'primary'} onClick={onConfirm} className="w-full md:w-auto">
          {confirmLabel}
        </Button>
      </div>
    </Sheet>
  );
}
