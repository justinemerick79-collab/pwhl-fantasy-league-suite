import { useEffect, useMemo, useState } from 'react';
import { collection, limit, onSnapshot, query } from 'firebase/firestore';
import { Lightbulb } from 'lucide-react';
import { db } from '../../firebase';
import { useToast, useConfirm } from '../../contexts/FeedbackContext';
import { Button } from '../ui/Button';
import { SelectField, TextArea } from '../ui/Form';
import { StatusPill } from '../ui/StatusPill';
import { EmptyState, ErrorState, SkeletonRows } from '../ui/States';
import { Sheet } from '../ui/Sheet';
import { findSimilar } from '../../services/suggestionMatch';
import { SUGGESTION_STATUS, formatWhen, mergeSuggestion, updateSuggestion } from '../../services/support';

// Admin console → Customer Support → Suggestions (CEO, 2026-12-04). Staff set an idea's status and a public response,
// remove spam (the text is kept for staff in suggestion_removals), and merge duplicates — the matcher lists likely
// duplicates on each idea, and a merge moves the voters (one vote per manager) to the idea kept.

const STATUS_OPTIONS = ['open', 'under_review', 'planned', 'in_progress', 'done', 'declined']
  .map(value => ({ value, label: SUGGESTION_STATUS[value].label }));

function ManageSheet({ idea, ideas, onClose }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [status, setStatus] = useState(idea.status);
  const [response, setResponse] = useState(idea.response || '');
  const [busy, setBusy] = useState('');
  const [mergeTarget, setMergeTarget] = useState('');

  const others = ideas.filter(s => s.id !== idea.id && s.status !== 'merged' && s.status !== 'removed');
  const likely = findSimilar(idea, others, { min: 0.25, limit: 5 }).map(r => others.find(s => s.id === r.id));

  const save = async () => {
    setBusy('save');
    try {
      await updateSuggestion(idea.id, { status, response });
      toast('Idea updated');
      onClose();
    } catch (err) {
      toast(err.message || "Couldn't save.", { tone: 'error' });
    } finally {
      setBusy('');
    }
  };
  const remove = async () => {
    if (!(await confirm({ title: 'Remove this idea?', body: 'Managers no longer see it. The text is kept for staff.', confirmLabel: 'Remove', tone: 'danger' }))) return;
    setBusy('remove');
    try {
      await updateSuggestion(idea.id, { status: 'removed' });
      toast('Idea removed');
      onClose();
    } catch (err) {
      toast(err.message || "Couldn't remove.", { tone: 'error' });
    } finally {
      setBusy('');
    }
  };
  const merge = async (targetId) => {
    const target = others.find(s => s.id === targetId);
    if (!target) return;
    if (!(await confirm({ title: 'Merge into this idea?', body: `"${idea.title}" → "${target.title}". Votes move to the idea you keep.`, confirmLabel: 'Merge' }))) return;
    setBusy('merge');
    try {
      const res = await mergeSuggestion(idea.id, target.id);
      toast(`Merged · ${res.voteCount} votes`);
      onClose();
    } catch (err) {
      toast(err.message || "Couldn't merge.", { tone: 'error' });
    } finally {
      setBusy('');
    }
  };

  return (
    <Sheet open onClose={onClose} title="Manage idea" size="lg">
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-1">
          <p className="text-base font-semibold text-[var(--text-primary)] break-words">{idea.title}</p>
          {idea.details && <p className="text-sm text-[var(--text-secondary)] whitespace-pre-line break-words">{idea.details}</p>}
          <p className="text-xs text-[var(--text-secondary)]">{idea.voteCount || 0} votes · {formatWhen(idea.createdAt)} · author {idea.authorUid}</p>
        </div>
        <SelectField label="Status" options={STATUS_OPTIONS} value={status} onChange={setStatus} />
        <TextArea label="Response from the team (public)" value={response} maxLength={600} rows={3} onChange={(e) => setResponse(e.target.value)} />
        <div className="flex gap-2">
          <Button variant="primary" className="flex-1" onClick={save} loading={busy === 'save'} disabled={Boolean(busy)}>Save</Button>
          <Button variant="danger" onClick={remove} loading={busy === 'remove'} disabled={Boolean(busy)}>Remove</Button>
        </div>

        <section className="flex flex-col gap-2 border-t border-[var(--border-subtle)] pt-4">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">Merge as a duplicate</h3>
          {likely.length > 0 ? (
            <ul className="flex flex-col gap-1.5">
              {likely.map(s => (
                <li key={s.id} className="flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] p-2.5">
                  <span className="flex-1 min-w-0 text-sm text-[var(--text-primary)] break-words">{s.title} <span className="text-xs text-[var(--text-secondary)]">· {s.voteCount || 0} votes</span></span>
                  <Button onClick={() => merge(s.id)} disabled={Boolean(busy)}>Merge into</Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-[var(--text-secondary)]">No likely duplicates found.</p>
          )}
          <div className="flex items-end gap-2">
            <SelectField
              className="flex-1 min-w-0"
              label="Or pick any idea"
              placeholder="Choose an idea"
              value={mergeTarget}
              onChange={setMergeTarget}
              options={others.map(s => ({ value: s.id, label: `${s.title.slice(0, 60)} (${s.voteCount || 0})` }))}
            />
            <Button onClick={() => merge(mergeTarget)} disabled={!mergeTarget || Boolean(busy)} loading={busy === 'merge'}>Merge</Button>
          </div>
        </section>
      </div>
    </Sheet>
  );
}

export default function SuggestionsAdmin() {
  const [ideas, setIdeas] = useState(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('active');
  const [openId, setOpenId] = useState(null);

  useEffect(() => {
    const q = query(collection(db, 'suggestions'), limit(500));
    return onSnapshot(q, (snap) => {
      setIdeas(snap.docs.map(d => ({ id: d.id, ...d.data() })));
      setError('');
    }, (err) => setError(err.message));
  }, []);

  const shown = useMemo(() => {
    const list = (ideas || []).filter(s => {
      if (filter === 'active') return !['merged', 'removed', 'done', 'declined'].includes(s.status);
      if (filter === 'all') return true;
      return s.status === filter;
    });
    return list.sort((a, b) => (b.voteCount || 0) - (a.voteCount || 0));
  }, [ideas, filter]);

  // Ideas that have a likely duplicate among the open ones, so staff can bundle them.
  const dupCount = useMemo(() => {
    const open = (ideas || []).filter(s => !['merged', 'removed'].includes(s.status));
    const out = new Map();
    for (const s of open) out.set(s.id, findSimilar(s, open.filter(o => o.id !== s.id), { min: 0.5, limit: 3 }).length);
    return out;
  }, [ideas]);

  const openIdea = ideas?.find(s => s.id === openId);

  return (
    <div className="flex flex-col gap-4">
      <SelectField
        label="Show"
        className="w-56"
        value={filter}
        onChange={setFilter}
        options={[
          { value: 'active', label: 'Active ideas' },
          ...STATUS_OPTIONS,
          { value: 'merged', label: 'Merged' },
          { value: 'removed', label: 'Removed' },
          { value: 'all', label: 'All' },
        ]}
      />
      {error && <ErrorState title="Couldn't load ideas" />}
      {ideas === null && !error && <SkeletonRows count={4} />}
      {ideas && shown.length === 0 && <EmptyState icon={<Lightbulb className="w-8 h-8" />} title="No ideas" />}
      {shown.length > 0 && (
        <ul className="rounded-xl border border-[var(--border-subtle)] bg-white divide-y divide-[var(--border-subtle)] overflow-hidden">
          {shown.map(s => {
            const st = SUGGESTION_STATUS[s.status] || SUGGESTION_STATUS.open;
            const dups = dupCount.get(s.id) || 0;
            return (
              <li key={s.id}>
                <button type="button" onClick={() => setOpenId(s.id)} disabled={s.status === 'merged'}
                  className="w-full min-h-[56px] flex items-center gap-3 px-4 py-3 text-left hover:bg-[var(--bg-surface-alt)] cursor-pointer disabled:cursor-default">
                  <span className="w-10 shrink-0 text-center text-sm font-bold tabular-nums text-[var(--text-primary)]">{s.voteCount || 0}</span>
                  <span className="flex-1 min-w-0 flex flex-col gap-1">
                    <span className="text-sm font-semibold text-[var(--text-primary)] break-words">{s.title}</span>
                    <span className="flex flex-wrap gap-1.5 items-center">
                      <StatusPill tone={st.tone}>{st.label}</StatusPill>
                      {dups > 0 && <StatusPill tone="warning">{dups} likely {dups === 1 ? 'duplicate' : 'duplicates'}</StatusPill>}
                      {s.mergedFrom?.length > 0 && <span className="text-xs text-[var(--text-secondary)]">+{s.mergedFrom.length} merged</span>}
                      <span className="text-xs text-[var(--text-secondary)]">{formatWhen(s.createdAt)}</span>
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {openIdea && <ManageSheet key={openIdea.id} idea={openIdea} ideas={ideas} onClose={() => setOpenId(null)} />}
    </div>
  );
}
