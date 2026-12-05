import { useMemo, useState } from 'react';
import { Sheet } from '../ui/Sheet';
import { Button } from '../ui/Button';
import { TextArea, TextField } from '../ui/Form';
import { InlineError } from '../ui/States';
import { findSimilar } from '../../services/suggestionMatch';
import { submitSuggestion, TITLE_MIN, TITLE_MAX, DETAILS_MAX } from '../../services/support';
import IdeaRow from './IdeaRow';

// Post an idea (UserVoice pattern). While the manager types, ideas that say the same thing show below the title
// (src/services/suggestionMatch.js), so they can vote instead of posting a copy. The server checks again on Post
// (functions/suggestionMatch.js): a close match comes back as "Is your idea one of these?", with Post mine anyway.

export default function NewIdeaSheet({ open, onClose, initialTitle = '', ideas, myVotes, onVote, onPosted, onOpenIdea }) {
  const [title, setTitle] = useState(initialTitle);
  const [details, setDetails] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [duplicates, setDuplicates] = useState(null); // the server's close matches, or null

  const byId = useMemo(() => new Map((ideas || []).map(s => [s.id, s])), [ideas]);
  const similar = useMemo(() => {
    if (title.trim().length < 4) return [];
    return findSimilar({ title, details }, ideas || [], { limit: 4 }).map(r => byId.get(r.id)).filter(Boolean);
  }, [title, details, ideas, byId]);

  const reset = () => { setTitle(''); setDetails(''); setError(''); setDuplicates(null); };

  const post = async (force = false) => {
    if (title.trim().length < TITLE_MIN) { setError(`Write a title of at least ${TITLE_MIN} characters.`); return; }
    setBusy(true);
    setError('');
    try {
      const res = await submitSuggestion({ title, details, force });
      if (res.duplicates?.length) { setDuplicates(res.duplicates); return; }
      reset();
      onPosted?.(res.id);
    } catch (err) {
      setError(err?.message && err.code !== 'functions/internal' ? err.message : "Couldn't post. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const ideaRows = (list) => (
    <ul className="flex flex-col gap-2">
      {list.map(s => (
        <li key={s.id}>
          <IdeaRow idea={byId.get(s.id) || s} voted={myVotes.has(s.id)} onVote={onVote} onOpen={onOpenIdea} compact />
        </li>
      ))}
    </ul>
  );

  return (
    <Sheet open={open} onClose={() => { onClose(); setDuplicates(null); }} title={duplicates ? 'Is your idea one of these?' : 'Suggest an idea'} size="lg">
      {duplicates ? (
        <div className="flex flex-col gap-4">
          <p className="text-sm text-[var(--text-secondary)]">These look like your idea. Vote for one to add your support.</p>
          {ideaRows(duplicates)}
          <InlineError>{error}</InlineError>
          <div className="flex flex-col sm:flex-row gap-2">
            <Button fullWidth onClick={() => setDuplicates(null)}>Edit my idea</Button>
            <Button fullWidth onClick={() => post(true)} loading={busy}>Post mine anyway</Button>
          </div>
        </div>
      ) : (
        <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); post(false); }} noValidate>
          <TextField
            label="Your idea"
            placeholder="Example: Add a mock draft"
            value={title}
            maxLength={TITLE_MAX}
            onChange={(e) => { setTitle(e.target.value); setError(''); }}
            hint="One idea, in a few words."
          />
          {similar.length > 0 && (
            <section aria-label="Similar ideas" className="flex flex-col gap-2">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">Similar ideas — vote instead?</h3>
              {ideaRows(similar)}
            </section>
          )}
          <TextArea
            label="Details (optional)"
            hint="Why it would help you."
            value={details}
            maxLength={DETAILS_MAX}
            rows={4}
            onChange={(e) => setDetails(e.target.value)}
          />
          <p className="text-xs text-[var(--text-secondary)]">Every signed-in manager can see your idea. Your name is not shown.</p>
          <InlineError>{error}</InlineError>
          <Button type="submit" variant="primary" size="lg" fullWidth loading={busy}>{busy ? 'Posting…' : 'Post idea'}</Button>
        </form>
      )}
    </Sheet>
  );
}
