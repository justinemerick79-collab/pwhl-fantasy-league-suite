import { useCallback, useEffect, useRef, useState } from 'react';
import { doc, getDoc, onSnapshot, runTransaction, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from '../firebase.js';
import { PRESENCE_HEARTBEAT_MS, presenceConflict, tabSessionId } from '../services/draftPresence';

// One device per manager in the draft room. See src/services/draftPresence.js for the rules.
//
// status: 'checking' → 'active' (this tab holds the room) or 'conflict' (another live session: ask
// "Switch devices?"). `switchHere()` takes the room; the other tab's listener then sees a session id that is
// not its own and calls its `onKicked` (DraftRoom goes Home). A read or write failure never blocks the room.
//
// Writes: claim and release in transactions (release only if the doc is still ours). The heartbeat updates
// only `heartbeatAt`, so a tab that lost the room can never take it back by accident.

export function useDraftPresence({ leagueId, uid, enabled, onKicked }) {
  const key = enabled && leagueId && uid ? `${leagueId}/${uid}` : null;
  // Stamped with the key it belongs to; a result for another league/user reads as 'checking'.
  const [result, setResult] = useState({ key: null, status: 'checking' });
  const [attempt, setAttempt] = useState(0);
  const onKickedRef = useRef(onKicked);
  useEffect(() => { onKickedRef.current = onKicked; }, [onKicked]);

  // `force` is set by switchHere(): take the room even if another session holds it.
  const forceRef = useRef(false);

  useEffect(() => {
    if (!key) return undefined;
    const ref = doc(db, `fantasy_leagues/${leagueId}/draft_presence/${uid}`);
    let cancelled = false;
    let mine = false; // true while the last snapshot shows this tab's session
    let sessionId = null;
    let unsub = null;
    let beat = null;

    const release = () => {
      if (!mine || !sessionId) return;
      mine = false;
      // Best effort: a page being closed may not finish this write; the stale-heartbeat rule covers that.
      runTransaction(db, async (tx) => {
        const snap = await tx.get(ref);
        if (snap.exists() && snap.data().sessionId === sessionId) tx.update(ref, { active: false });
      }).catch(() => {});
    };
    const onPageHide = () => release();

    (async () => {
      sessionId = await tabSessionId();
      if (cancelled) return;
      try {
        const snap = await getDoc(ref);
        if (cancelled) return;
        if (!forceRef.current && presenceConflict(snap.exists() ? snap.data() : null, sessionId)) {
          setResult({ key, status: 'conflict' });
          return;
        }
        forceRef.current = false;
        await runTransaction(db, async (tx) => {
          await tx.get(ref);
          tx.set(ref, { sessionId, active: true, heartbeatAt: serverTimestamp(), claimedAt: serverTimestamp() });
        });
        if (cancelled) return;
        mine = true;
        setResult({ key, status: 'active' });
      } catch (err) {
        console.warn('[Draft presence] could not claim the draft room; continuing without it:', err);
        if (!cancelled) setResult({ key, status: 'active' });
        return;
      }

      unsub = onSnapshot(ref, (snap) => {
        // Only the server's view counts: the cache can still hold the doc read before this tab claimed it.
        if (snap.metadata.hasPendingWrites || snap.metadata.fromCache) return;
        const data = snap.data();
        if (data && data.sessionId && data.sessionId !== sessionId) {
          mine = false;
          clearInterval(beat);
          onKickedRef.current?.();
        }
      }, (err) => console.warn('[Draft presence] listener failed:', err));
      beat = setInterval(() => {
        // Also while hidden: a tab in the background is still in the room (browsers slow this timer to about
        // once a minute, which is why PRESENCE_STALE_MS is longer than that).
        if (!mine) return;
        updateDoc(ref, { heartbeatAt: serverTimestamp() }).catch(() => {});
      }, PRESENCE_HEARTBEAT_MS);
      window.addEventListener('pagehide', onPageHide);
    })();

    return () => {
      cancelled = true;
      if (unsub) unsub();
      clearInterval(beat);
      window.removeEventListener('pagehide', onPageHide);
      release();
    };
  }, [key, leagueId, uid, attempt]);

  const switchHere = useCallback(() => {
    forceRef.current = true;
    setAttempt(n => n + 1);
  }, []);

  const status = !key ? 'active' : result.key === key ? result.status : 'checking';
  return { status, switchHere };
}
