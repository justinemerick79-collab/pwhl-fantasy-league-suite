import { useCallback, useContext, useMemo, useRef, useState } from 'react';
import { FeedbackContext } from './feedbackContextObject';
import { ToastViewport } from '../components/ui/Toast';
import { ConfirmSheet } from '../components/ui/Sheet';

// App-wide feedback: replaces window.alert() and window.confirm() (pwhl-ui-design skill, rule 7).
//
//   const toast = useToast();
//   toast('Rules saved');                              // success (default)
//   toast("Couldn't save. Try again.", { tone: 'error' });
//   toast('Player dropped', { action: { label: 'Undo', onClick: undo } });
//
//   const confirm = useConfirm();
//   if (!(await confirm({ title: 'Drop Sarah Fillier?', confirmLabel: 'Drop', tone: 'danger' }))) return;

const DURATION = { success: 3000, info: 3000, error: 5000 };

export function FeedbackProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const [confirmState, setConfirmState] = useState(null);
  const nextId = useRef(1);

  const dismiss = useCallback((id) => {
    setToasts(list => list.filter(t => t.id !== id));
  }, []);

  const toast = useCallback((message, { tone = 'success', action, duration } = {}) => {
    const id = nextId.current++;
    // Keep at most 3 on screen; the newest is last.
    setToasts(list => [...list.slice(-2), { id, message, tone, action }]);
    setTimeout(() => dismiss(id), duration ?? DURATION[tone] ?? 3000);
    return id;
  }, [dismiss]);

  const confirm = useCallback((options) => new Promise(resolve => {
    setConfirmState({ ...options, resolve });
  }), []);

  const settle = (answer) => {
    confirmState?.resolve(answer);
    setConfirmState(null);
  };

  const value = useMemo(() => ({ toast, confirm }), [toast, confirm]);

  return (
    <FeedbackContext.Provider value={value}>
      {children}
      <ToastViewport toasts={toasts} onDismiss={dismiss} />
      <ConfirmSheet
        open={!!confirmState}
        title={confirmState?.title}
        body={confirmState?.body}
        confirmLabel={confirmState?.confirmLabel}
        cancelLabel={confirmState?.cancelLabel}
        tone={confirmState?.tone}
        onConfirm={() => settle(true)}
        onCancel={() => settle(false)}
      />
    </FeedbackContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(FeedbackContext);
  if (!ctx) throw new Error('useToast must be used inside FeedbackProvider');
  return ctx.toast;
}

export function useConfirm() {
  const ctx = useContext(FeedbackContext);
  if (!ctx) throw new Error('useConfirm must be used inside FeedbackProvider');
  return ctx.confirm;
}
