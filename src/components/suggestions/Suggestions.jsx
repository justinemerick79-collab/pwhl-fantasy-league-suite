import { useMemo, useState } from 'react';
import { Lightbulb, Plus } from 'lucide-react';
import { useToast } from '../../contexts/FeedbackContext';
import { Button } from '../ui/Button';
import { SearchField, SegmentedControl, SelectField } from '../ui/Form';
import { EmptyState, ErrorState, SkeletonRows } from '../ui/States';
import { findSimilar } from '../../services/suggestionMatch';
import { track } from '../../services/analytics';
import { useSuggestions } from './useSuggestions';
import IdeaRow from './IdeaRow';
import IdeaSheet from './IdeaSheet';
import NewIdeaSheet from './NewIdeaSheet';

// Suggestions (/suggestions, CEO 2026-12-04), modelled on UserVoice: every signed-in manager sees the board, votes for
// ideas (one vote per idea, can be taken back) and posts new ones. The search box finds ideas that exist before a
// new one is posted. Signed out, the shell sends /suggestions to Home.

const FILTERS = [
  { value: 'active', label: 'Open ideas', statuses: ['open', 'under_review', 'planned', 'in_progress'] },
  { value: 'planned', label: 'Planned', statuses: ['planned'] },
  { value: 'in_progress', label: 'In progress', statuses: ['in_progress'] },
  { value: 'done', label: 'Done', statuses: ['done'] },
  { value: 'declined', label: 'Not planned', statuses: ['declined'] },
];

const ms = (ts) => ts?.toMillis?.() ?? 0;

export default function Suggestions({ uid }) {
  const toast = useToast();
  const { ideas, myVotes, loading, error, vote } = useSuggestions(uid);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('top');
  const [filter, setFilter] = useState('active');
  const [newOpen, setNewOpen] = useState(false);
  const [newKey, setNewKey] = useState(0);
  const [openId, setOpenId] = useState(null);

  const onVote = async (id, want) => {
    const res = await vote(id, want);
    if (res !== true) toast(res, { tone: 'error' });
  };

  const shown = useMemo(() => {
    const statuses = FILTERS.find(f => f.value === filter).statuses;
    const list = (ideas || []).filter(s => statuses.includes(s.status));
    if (search.trim().length >= 2) {
      const byId = new Map(list.map(s => [s.id, s]));
      const words = search.toLowerCase().split(/\s+/).filter(Boolean);
      const scored = findSimilar({ title: search }, list, { min: 0.15, limit: 50 }).map(r => byId.get(r.id));
      // Plain text matches too, so a single word ("goalie") always finds its ideas.
      const plain = list.filter(s => words.every(w => `${s.title} ${s.details || ''}`.toLowerCase().includes(w)));
      return [...new Set([...scored, ...plain])];
    }
    return [...list].sort(sort === 'top'
      ? (a, b) => (b.voteCount || 0) - (a.voteCount || 0) || ms(b.createdAt) - ms(a.createdAt)
      : (a, b) => ms(b.createdAt) - ms(a.createdAt));
  }, [ideas, filter, search, sort]);

  const openNew = () => {
    setNewKey(k => k + 1);
    setNewOpen(true);
    track('suggestion_new_open', { from_search: Boolean(search.trim()) });
  };
  const openIdea = ideas?.find(s => s.id === openId) || null;

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-1">
          <h1 className="font-sports text-2xl font-bold tracking-tight text-[var(--text-primary)]">Suggestions</h1>
          <p className="text-sm text-[var(--text-secondary)]">Vote for the ideas you want most, or post your own.</p>
        </div>
        <Button variant="primary" onClick={openNew} className="self-start sm:self-auto">
          <Plus className="w-4 h-4" aria-hidden="true" /> Suggest an idea
        </Button>
      </header>

      <div className="flex flex-col gap-3">
        <SearchField value={search} onChange={setSearch} label="Search ideas" placeholder="Search ideas" />
        <div className="flex flex-wrap items-end justify-between gap-3">
          <SegmentedControl
            label="Sort ideas"
            options={[{ value: 'top', label: 'Top' }, { value: 'new', label: 'New' }]}
            value={sort}
            onChange={setSort}
          />
          <SelectField label="Show" options={FILTERS} value={filter} onChange={setFilter} className="w-44" />
        </div>
      </div>

      {error && <ErrorState title="Couldn't load ideas" onRetry={() => window.location.reload()} />}
      {loading && <SkeletonRows count={5} />}

      {!loading && !error && shown.length === 0 && (
        <EmptyState
          icon={<Lightbulb className="w-8 h-8" />}
          title={search.trim() ? 'No ideas match' : 'No ideas here yet'}
          action={<Button onClick={openNew}>Suggest an idea</Button>}
        />
      )}

      {shown.length > 0 && (
        <ul className="flex flex-col gap-2" aria-label="Ideas">
          {shown.map(s => (
            <li key={s.id}>
              <IdeaRow idea={s} voted={myVotes.has(s.id)} mine={s.authorUid === uid} onVote={onVote} onOpen={setOpenId} />
            </li>
          ))}
        </ul>
      )}

      {search.trim() && shown.length > 0 && (
        <div className="flex flex-col items-center gap-2 text-center rounded-xl border border-dashed border-slate-300 p-4">
          <p className="text-sm text-[var(--text-secondary)]">Not what you had in mind?</p>
          <Button onClick={openNew}>Post “{search.trim().slice(0, 40)}” as a new idea</Button>
        </div>
      )}

      <NewIdeaSheet
        key={newKey}
        open={newOpen}
        onClose={() => setNewOpen(false)}
        initialTitle={search.trim()}
        ideas={ideas}
        myVotes={myVotes}
        onVote={onVote}
        onOpenIdea={(id) => { setNewOpen(false); setOpenId(id); }}
        onPosted={() => { setNewOpen(false); setSearch(''); setSort('new'); setFilter('active'); toast('Idea posted'); }}
      />
      <IdeaSheet
        idea={openIdea}
        open={Boolean(openIdea)}
        onClose={() => setOpenId(null)}
        voted={openIdea ? myVotes.has(openIdea.id) : false}
        mine={openIdea?.authorUid === uid}
        onVote={onVote}
      />
    </div>
  );
}
