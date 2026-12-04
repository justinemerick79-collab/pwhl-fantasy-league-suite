import { useCallback, useEffect, useMemo, useState } from 'react';
import { doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '../firebase.js';

// A manager's draft queue: fantasy_leagues/{id}/draft_queues/{uid} { playerIds: [best first], updatedAt }.
// Private (firestore.rules). The server removes a player from every queue when she is drafted
// (functions/draftRoom.js); this hook also hides drafted players at once, before that write lands.
// Writes go through the local cache, so the listener shows a change at once (no extra local state).

export const QUEUE_MAX = 100;

export function useDraftQueue({ leagueId, uid, draftedSet }) {
  const key = leagueId && uid ? `${leagueId}/${uid}` : null;
  const [stored, setStored] = useState({ key: null, ids: [], loaded: false });

  useEffect(() => {
    if (!key) return undefined;
    const ref = doc(db, `fantasy_leagues/${leagueId}/draft_queues/${uid}`);
    return onSnapshot(ref, (snap) => {
      setStored({ key, ids: (snap.data()?.playerIds || []).map(String), loaded: true });
    }, (err) => {
      console.warn('[Draft queue] listener failed:', err);
      setStored({ key, ids: [], loaded: true });
    });
  }, [key, leagueId, uid]);

  const queue = useMemo(
    () => (stored.key === key ? stored.ids : []).filter(id => !draftedSet?.has(id)),
    [stored, key, draftedSet]
  );
  const queuedSet = useMemo(() => new Set(queue), [queue]);

  const save = useCallback(async (ids) => {
    if (!key) return;
    const clean = [...new Set(ids.map(String))].filter(id => !draftedSet?.has(id)).slice(0, QUEUE_MAX);
    await setDoc(doc(db, `fantasy_leagues/${leagueId}/draft_queues/${uid}`), { playerIds: clean, updatedAt: serverTimestamp() });
  }, [key, leagueId, uid, draftedSet]);

  /** Adds to the end, or removes when already queued. Returns 'added' | 'removed' | 'full'. */
  const toggle = useCallback(async (id) => {
    const pid = String(id);
    if (queue.includes(pid)) {
      await save(queue.filter(x => x !== pid));
      return 'removed';
    }
    if (queue.length >= QUEUE_MAX) return 'full';
    await save([...queue, pid]);
    return 'added';
  }, [queue, save]);

  const remove = useCallback((id) => save(queue.filter(x => x !== String(id))), [queue, save]);

  /** Moves the player at `from` to `to` (indexes in the shown queue). */
  const move = useCallback((from, to) => {
    if (from === to || from < 0 || to < 0 || from >= queue.length || to >= queue.length) return Promise.resolve();
    const next = [...queue];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    return save(next);
  }, [queue, save]);

  return { queue, queuedSet, loaded: stored.key === key && stored.loaded, toggle, remove, move };
}
