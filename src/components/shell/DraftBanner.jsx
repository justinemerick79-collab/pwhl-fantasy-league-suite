import { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '../../firebase.js';
import { Button } from '../ui/Button';

// Ink band under the header while the active league's draft is live, on every screen but the draft room.
// Listens to draft/state only while it shows, to tell "you're up" from "draft is live".
export default function DraftBanner({ leagueId, show, userId, onGoToDraft }) {
  // Stamped with the league it came from, so a switch never shows the previous league's clock.
  const [draft, setDraft] = useState({ leagueId: null, data: null });

  useEffect(() => {
    if (!show || !leagueId) return undefined;
    const unsub = onSnapshot(
      doc(db, 'fantasy_leagues', leagueId, 'draft', 'state'),
      (snap) => setDraft({ leagueId, data: snap.exists() ? snap.data() : null }),
      (err) => console.error('Draft state listener failed:', err),
    );
    return unsub;
  }, [show, leagueId]);

  if (!show || !leagueId) return null;

  const state = draft.leagueId === leagueId ? draft.data : null;
  const myTurn = Boolean(userId && state?.currentTeamOnClock === userId);

  return (
    <div
      role="status"
      className="sticky top-14 md:top-[104px] z-20 bg-[var(--brand-ink)] text-white shadow-sm"
    >
      <div className="max-w-6xl mx-auto px-4 py-2 flex items-center gap-3">
        <span
          className={`w-2 h-2 shrink-0 rounded-full ${myTurn ? 'bg-[var(--brand-highlight)]' : 'bg-white/70'}`}
          aria-hidden="true"
        />
        <p className={`flex-1 min-w-0 truncate text-sm font-semibold ${myTurn ? 'text-[var(--brand-highlight)]' : 'text-white'}`}>
          {myTurn ? "You're up in the draft" : 'Draft is live'}
        </p>
        <Button variant="primary" onClick={onGoToDraft} className="shrink-0">
          Go to draft
        </Button>
      </div>
    </div>
  );
}
