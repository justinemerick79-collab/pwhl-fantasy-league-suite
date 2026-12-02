import { useEffect, useRef, useState } from 'react';
import { track } from '../../services/analytics';
import { Plus } from 'lucide-react';
import { ErrorState, Skeleton } from '../ui/States';
import LeagueCard from './LeagueCard';
import NewsSection from './NewsSection';

// Home, at the base URL (CEO, 2026-12-02). Every manager lands here after login.
// One card per league, side by side: swipe on a phone (scroll-snap, the next card peeks in), dots show where you
// are. Order: a live draft first, then the league opened last, then the rest. A small "Join or start a league"
// card comes last; with no league it is the only card, full width. PWHL news below (NewsSection).

const JOIN_CLASS = `rounded-xl border border-dashed border-slate-300 bg-white text-[var(--brand-primary-hover)] font-semibold
  flex flex-col items-center justify-center gap-2 text-center px-4 hover:bg-[var(--bg-surface-alt)] cursor-pointer`;

function orderLeagues(leagues, activeLeagueId) {
  const rank = (l) => (l.status === 'drafting' ? 0 : l.id === activeLeagueId ? 1 : 2);
  return leagues.map((l, i) => ({ l, i })).sort((a, b) => rank(a.l) - rank(b.l) || a.i - b.i).map(x => x.l);
}

function LeagueCards({ leagues, loading, error, onRetry, activeLeagueId, uid, now, onOpenLeague, onJoinOrCreate }) {
  const [index, setIndex] = useState(0);
  // Order fixed at first render of a list (by id), so the cards don't jump when the active league changes.
  const [orderFor, setOrderFor] = useState({ ids: '', order: [] });
  const ids = leagues.map(l => l.id).sort().join(',');
  let order = orderFor.order;
  if (orderFor.ids !== ids) {
    order = orderLeagues(leagues, activeLeagueId).map(l => l.id);
    setOrderFor({ ids, order });
  }
  const byId = new Map(leagues.map(l => [l.id, l]));
  const ordered = order.map(id => byId.get(id)).filter(Boolean);

  if (loading && leagues.length === 0) {
    return (
      <div className="flex flex-col gap-3" role="status" aria-label="Loading">
        <Skeleton className="h-56 w-full" />
      </div>
    );
  }
  if (error && leagues.length === 0) return <ErrorState title="Couldn't load your leagues" onRetry={onRetry} />;

  if (ordered.length === 0) {
    return (
      <button type="button" onClick={onJoinOrCreate} className={`${JOIN_CLASS} w-full min-h-[160px] text-base`}>
        <Plus className="w-6 h-6" aria-hidden="true" />
        Join or start a league
      </button>
    );
  }

  const onScroll = (e) => {
    const el = e.currentTarget;
    const first = el.firstElementChild;
    if (!first) return;
    const step = first.getBoundingClientRect().width + 12; // card + gap-3
    setIndex(Math.min(ordered.length - 1, Math.round(el.scrollLeft / step)));
  };

  return (
    <section aria-label="Your leagues" className="flex flex-col gap-2">
      <div
        onScroll={onScroll}
        className="relative -mx-4 px-4 flex gap-3 overflow-x-auto snap-x snap-mandatory scroll-px-4 pb-1
          [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {ordered.map(l => (
          <div key={l.id} className={`snap-start shrink-0 ${ordered.length > 1 ? 'w-[calc(100%-2.5rem)] md:w-[22rem]' : 'w-[calc(100%-7rem)] md:w-[22rem]'}`}>
            <LeagueCard league={l} uid={uid} now={now} onOpen={onOpenLeague} />
          </div>
        ))}
        <button type="button" onClick={onJoinOrCreate} className={`${JOIN_CLASS} snap-start shrink-0 w-28 text-sm`}>
          <Plus className="w-5 h-5" aria-hidden="true" />
          Join or start a league
        </button>
      </div>
      {ordered.length > 1 && (
        <div className="flex justify-center gap-1.5" aria-hidden="true">
          {ordered.map((l, i) => (
            <span key={l.id} className={`w-1.5 h-1.5 rounded-full ${i === index ? 'bg-[var(--text-primary)]' : 'bg-slate-300'}`} />
          ))}
        </div>
      )}
    </section>
  );
}

export default function Home(props) {
  const { loading, error, leagues, onJoinOrCreate } = props;
  // One home_view per visit to Home, once the league list has loaded (ids and counts only).
  const viewed = useRef(false);
  const ready = !loading && !error;
  useEffect(() => {
    if (!ready || viewed.current) return;
    viewed.current = true;
    track('home_view', { league_count: leagues.length });
  }, [ready, leagues.length]);
  const joinOrCreate = () => {
    track('home_card_tap', { target: 'join_or_create' });
    onJoinOrCreate();
  };

  return (
    <div className="flex flex-col gap-6">
      <LeagueCards {...props} onJoinOrCreate={joinOrCreate} />
      <NewsSection />
    </div>
  );
}
