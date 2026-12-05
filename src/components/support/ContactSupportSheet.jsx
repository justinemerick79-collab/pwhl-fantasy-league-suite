import { useEffect, useState } from 'react';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { CheckCircle2 } from 'lucide-react';
import { db } from '../../firebase';
import { Sheet } from '../ui/Sheet';
import { Button } from '../ui/Button';
import { TextArea } from '../ui/Form';
import { StatusPill } from '../ui/StatusPill';
import { InlineError } from '../ui/States';
import { SUPPORT_CATEGORIES, MESSAGE_MIN, MESSAGE_MAX, categoryLabel, formatWhen, submitSupportRequest } from '../../services/support';

// Contact support (CEO, 2026-12-04): a tray, so a manager can write in from any screen and stay where they were.
// Signed-in only — the shell never opens it signed out. Pick a topic, write, send (functions/support.js).
// "Your messages" lists the manager's own requests with the staff reply, read live (firestore.rules lets a manager
// read only their own).

function MyMessages({ uid }) {
  const [items, setItems] = useState(null);
  useEffect(() => {
    if (!uid) return undefined;
    const q = query(collection(db, 'support_requests'), where('uid', '==', uid), limit(20));
    return onSnapshot(q, (snap) => {
      const list = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      list.sort((a, b) => (b.createdAt?.toMillis?.() ?? Infinity) - (a.createdAt?.toMillis?.() ?? Infinity));
      setItems(list.slice(0, 5));
    }, () => setItems([]));
  }, [uid]);

  if (!items?.length) return null;
  return (
    <section aria-labelledby="my-messages" className="flex flex-col gap-2 border-t border-[var(--border-subtle)] pt-4">
      <h3 id="my-messages" className="text-sm font-semibold text-[var(--text-primary)]">Your messages</h3>
      <ul className="flex flex-col gap-2">
        {items.map(r => (
          <li key={r.id} className="rounded-lg border border-[var(--border-subtle)] p-3 flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--text-secondary)] truncate">{categoryLabel(r.category)} · {formatWhen(r.createdAt) || 'Just now'}</span>
              <StatusPill tone={r.status === 'resolved' ? 'success' : 'neutral'}>{r.status === 'resolved' ? 'Resolved' : 'Open'}</StatusPill>
            </div>
            <p className="text-sm text-[var(--text-primary)] line-clamp-2 whitespace-pre-line">{r.message}</p>
            {r.reply && (
              <p className="text-sm rounded-md bg-[var(--bg-surface-alt)] px-2.5 py-2 text-[var(--text-primary)] whitespace-pre-line">
                <span className="font-semibold">Support: </span>{r.reply}
              </p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function ContactSupportSheet({ open, onClose, uid, page, leagueId, initialCategory = '' }) {
  const [category, setCategory] = useState(initialCategory);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);

  const close = () => {
    onClose();
    // Start clean next time, but keep an unsent draft.
    if (sent) { setSent(false); setMessage(''); setCategory(initialCategory); }
    setError('');
  };

  const send = async (e) => {
    e.preventDefault();
    if (!category) { setError('Pick a topic.'); return; }
    if (message.trim().length < MESSAGE_MIN) { setError(`Write at least ${MESSAGE_MIN} characters.`); return; }
    setSending(true);
    setError('');
    try {
      await submitSupportRequest({ category, message, page, leagueId });
      setSent(true);
    } catch (err) {
      setError(err?.message && err.code !== 'functions/internal' ? err.message : "Couldn't send. Try again.");
    } finally {
      setSending(false);
    }
  };

  return (
    <Sheet open={open} onClose={close} title="Contact support" size="lg">
      {sent ? (
        <div className="flex flex-col gap-5">
          <div className="flex flex-col items-center text-center gap-2 py-4">
            <CheckCircle2 className="w-10 h-10 text-emerald-600" aria-hidden="true" />
            <h3 className="text-base font-semibold text-[var(--text-primary)]">Message sent</h3>
            <p className="text-sm text-[var(--text-secondary)]">Our reply shows here, under Your messages.</p>
          </div>
          <div className="flex gap-2">
            <Button fullWidth onClick={() => { setSent(false); setMessage(''); }}>Send another</Button>
            <Button variant="primary" fullWidth onClick={close}>Done</Button>
          </div>
          <MyMessages uid={uid} />
        </div>
      ) : (
        <form onSubmit={send} className="flex flex-col gap-5" noValidate>
          <fieldset className="flex flex-col gap-2">
            <legend className="text-sm font-medium text-[var(--text-primary)] mb-2">Topic</legend>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {SUPPORT_CATEGORIES.map(c => {
                const selected = c.value === category;
                return (
                  <label
                    key={c.value}
                    className={`min-h-[44px] flex items-center gap-2.5 px-3 rounded-lg border text-sm font-medium cursor-pointer transition-colors
                      ${selected
                        ? 'border-[var(--brand-primary)] bg-[var(--brand-primary-tint)] text-[var(--brand-primary-hover)]'
                        : 'border-[var(--border-primary)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-alt)]'}`}
                  >
                    <input
                      type="radio"
                      name="support-category"
                      value={c.value}
                      checked={selected}
                      onChange={() => { setCategory(c.value); setError(''); }}
                      className="accent-[var(--brand-primary)] w-4 h-4"
                    />
                    {c.label}
                  </label>
                );
              })}
            </div>
          </fieldset>
          <TextArea
            label="Message"
            hint="Say what happened and what you expected."
            value={message}
            onChange={(e) => { setMessage(e.target.value); setError(''); }}
            maxLength={MESSAGE_MAX}
            rows={6}
          />
          <InlineError>{error}</InlineError>
          <Button type="submit" variant="primary" size="lg" fullWidth loading={sending}>
            {sending ? 'Sending…' : 'Send'}
          </Button>
          <MyMessages uid={uid} />
        </form>
      )}
    </Sheet>
  );
}
