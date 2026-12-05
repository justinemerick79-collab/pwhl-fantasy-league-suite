import { useCallback, useEffect, useState } from 'react';
import { collection, doc, limit, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../../firebase';
import { BOARD_STATUSES, voteSuggestion } from '../../services/support';

/**
 * The idea board, live: every idea on the board (merged and removed ones are not), the manager's own votes, and a
 * vote toggle that shows at once and settles when the server answers. Returns { ideas, myVotes, loading, error, vote }.
 */
export function useSuggestions(uid) {
  const [ideas, setIdeas] = useState(null);
  const [mine, setMine] = useState([]);
  const [error, setError] = useState('');
  // Votes sent but not yet answered: id → { voted, delta }. Shown over the live data until the server answers.
  const [pending, setPending] = useState({});

  useEffect(() => {
    const q = query(collection(db, 'suggestions'), where('status', 'in', BOARD_STATUSES), limit(300));
    return onSnapshot(q, (snap) => {
      setIdeas(snap.docs.map(d => ({ id: d.id, ...d.data() })));
      setError('');
    }, (err) => setError(err.message || 'load failed'));
  }, []);

  useEffect(() => {
    if (!uid) return undefined;
    return onSnapshot(doc(db, 'suggestion_votes', uid), (snap) => setMine(snap.exists() ? snap.data().ids || [] : []), () => setMine([]));
  }, [uid]);

  const vote = useCallback(async (id, want) => {
    setPending(p => ({ ...p, [id]: { voted: want, delta: want ? 1 : -1 } }));
    try {
      await voteSuggestion(id, want);
      return true;
    } catch (err) {
      return err?.message || "Couldn't save your vote.";
    } finally {
      setPending(p => { const next = { ...p }; delete next[id]; return next; });
    }
  }, []);

  const myVotes = new Set(mine);
  const shown = (ideas || []).map(s => {
    const p = pending[s.id];
    if (!p) return s;
    const had = myVotes.has(s.id);
    return p.voted === had ? s : { ...s, voteCount: Math.max(0, (s.voteCount || 0) + p.delta) };
  });
  for (const [id, p] of Object.entries(pending)) {
    if (p.voted) myVotes.add(id); else myVotes.delete(id);
  }

  return { ideas: ideas ? shown : null, myVotes, loading: ideas === null && !error, error, vote };
}
