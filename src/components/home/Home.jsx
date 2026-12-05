import { useEffect, useRef, useState } from 'react';
import { track } from '../../services/analytics';
import { Plus } from 'lucide-react';
import { ErrorState, Skeleton } from '../ui/States';
import LeagueCard from './LeagueCard';
import NewsSection from './NewsSection';
import ScheduleSection from './ScheduleSection';
import { Button } from '../ui/Button';

// Home, at the base URL (CEO, 2026-12-02). Every manager lands here after login.
// One card per league, one page at a time (CEO, 2026-12-03): swipe on a phone (scroll-snap), dots under the cards show
// where you are and how many pages there are. Order: a live draft first, then the league opened last, then the rest.
// "Join or start a league" is the last page, reached by a swipe; with no league it is the only card, and no dots. Below: the PWHL schedule (ScheduleSection) and news (NewsSection), both public.

const JOIN_CLASS = `rounded-xl border border-dashed border-slate-300 bg-white text-[var(--brand-primary-hover)] font-semibold
  flex flex-col items-center justify-center gap-2 text-center px-4 hover:bg-[var(--bg-surface-alt)] cursor-pointer`;

function orderLeagues(leagues, activeLeagueId) {
  const rank = (l) => (l.status === 'drafting' ? 0 : l.id === activeLeagueId ? 1 : 2);
  return leagues.map((l, i) => ({ l, i })).sort((a, b) => rank(a.l) - rank(b.l) || a.i - b.i).map(x => x.l);
}

function LeagueCards({ leagues, loading, error, onRetry, activeLeagueId, uid, now, onOpenLeague, onJoinOrCreate }) {
  const [index, setIndex] = useState(0);
  const trackRef = useRef(null);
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

  const pageCount = ordered.length + 1; // each league, then "Join or start a league"

  // The page in view: the child whose left edge is nearest the scroll position.
  const onScroll = (e) => {
    const el = e.currentTarget;
    const pages = Array.from(el.children);
    if (pages.length === 0) return;
    const pad = pages[0].offsetLeft;
    let best = 0;
    pages.forEach((page, i) => {
      if (Math.abs(page.offsetLeft - pad - el.scrollLeft) < Math.abs(pages[best].offsetLeft - pad - el.scrollLeft)) best = i;
    });
    if (best !== index) setIndex(best);
  };

  const goTo = (i) => {
    const el = trackRef.current;
    const page = el?.children[i];
    if (!page) return;
    const smooth = !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    el.scrollTo({ left: page.offsetLeft - el.children[0].offsetLeft, behavior: smooth ? 'smooth' : 'auto' });
  };

  const pageLabel = (i) => (i < ordered.length ? ordered[i].name || 'League' : 'Join or start a league');

  return (
    <section aria-label="Your leagues" aria-roledescription="carousel" className="flex flex-col gap-1">
      <div
        ref={trackRef}
        onScroll={onScroll}
        className="relative -mx-4 px-4 flex gap-4 overflow-x-auto snap-x snap-mandatory scroll-px-4
          [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {ordered.map((l, i) => (
          <div
            key={l.id}
            role="group"
            aria-roledescription="slide"
            aria-label={`${i + 1} of ${pageCount}`}
            className="snap-start shrink-0 w-full"
          >
            <LeagueCard league={l} uid={uid} now={now} onOpen={onOpenLeague} />
          </div>
        ))}
        <div role="group" aria-roledescription="slide" aria-label={`${pageCount} of ${pageCount}`} className="snap-start shrink-0 w-full flex">
          <button type="button" onClick={onJoinOrCreate} className={`${JOIN_CLASS} w-full min-h-[160px] text-base`}>
            <Plus className="w-6 h-6" aria-hidden="true" />
            Join or start a league
          </button>
        </div>
      </div>
      <PageDots count={pageCount} index={index} onSelect={goTo} labelFor={pageLabel} />
    </section>
  );
}

/**
 * Page dots under the league cards (the ESPN-style circles). The page in view is a wider pill, so the place is
 * not shown by colour alone; the last dot is a small "+" for "Join or start a league". Each dot is a 44 px target.
 */
function PageDots({ count, index, onSelect, labelFor }) {
  return (
    <div className="flex justify-center">
      {Array.from({ length: count }, (_, i) => {
        const active = i === index;
        const isJoin = i === count - 1;
        return (
          <button
            key={i}
            type="button"
            onClick={() => onSelect(i)}
            aria-label={labelFor(i)}
            aria-current={active || undefined}
            className="w-7 h-11 flex items-center justify-center cursor-pointer"
          >
            {isJoin ? (
              <Plus
                className={`w-3.5 h-3.5 ${active ? 'text-[var(--text-primary)]' : 'text-slate-400'}`}
                strokeWidth={active ? 3 : 2.5}
                aria-hidden="true"
              />
            ) : (
              <span
                aria-hidden="true"
                className={`h-2 rounded-full transition-all ${active ? 'w-5 bg-[var(--text-primary)]' : 'w-2 bg-slate-300'}`}
              />
            )}
          </button>
        );
      })}
    </div>
  );
}

/** Signed out (CEO, 2026-12-02): what this is, and the way in. Schedule and news below are public. */
function SignedOutCard({ onAuth }) {
  return (
    <section aria-label="Get started" className="rounded-xl border border-[var(--border-primary)] bg-white p-5 flex flex-col items-center gap-4 text-center">
      <img src="/brand/jailbreak-logo-360.webp" alt="" width="119" height="80" className="h-20 w-auto" />
      <div className="flex flex-col gap-1">
        <h1 className="font-sports text-2xl font-bold tracking-tight text-[var(--text-primary)]">Jailbreak Fantasy Hockey</h1>
        <p className="text-sm text-[var(--text-secondary)]">Fantasy hockey for the PWHL.</p>
      </div>
      <div className="w-full flex flex-col gap-2">
        <Button variant="primary" size="lg" fullWidth onClick={() => onAuth('signup')}>Create account</Button>
        <Button variant="secondary" size="lg" fullWidth onClick={() => onAuth('login')}>Sign in</Button>
      </div>
    </section>
  );
}

/** Footer links (CEO, 2026-12-04): Help for everyone; Suggestions and Contact support only when signed in. */
function HomeFooter({ signedIn, onHelp, onSuggestions, onContact }) {
  const link = 'min-h-[44px] inline-flex items-center px-2 text-sm font-medium text-[var(--brand-primary-hover)] hover:underline cursor-pointer';
  return (
    <nav aria-label="Help and feedback" className="flex flex-wrap items-center justify-center gap-x-2 border-t border-[var(--border-subtle)] pt-3">
      <a href="/help" onClick={(e) => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); onHelp?.(); }} className={link}>Help</a>
      {signedIn && (
        <>
          <a href="/suggestions" onClick={(e) => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); onSuggestions?.(); }} className={link}>Suggestions</a>
          <button type="button" onClick={onContact} className={link}>Contact support</button>
        </>
      )}
    </nav>
  );
}

export default function Home(props) {
  const { loading, error, leagues, uid, onJoinOrCreate, onAuth, onHelp, onSuggestions, onContact } = props;
  // One home_view per visit to Home, once the league list has loaded (ids and counts only).
  const viewed = useRef(false);
  const ready = !loading && !error;
  useEffect(() => {
    if (!ready || viewed.current) return;
    viewed.current = true;
    track('home_view', { league_count: leagues.length, signed_in: Boolean(uid) });
  }, [ready, leagues.length, uid]);
  const joinOrCreate = () => {
    track('home_card_tap', { target: 'join_or_create' });
    onJoinOrCreate();
  };
  const auth = (mode) => {
    track('home_card_tap', { target: mode === 'signup' ? 'create_account' : 'sign_in' });
    onAuth(mode);
  };

  return (
    <div className="flex flex-col gap-6">
      {uid ? <LeagueCards {...props} onJoinOrCreate={joinOrCreate} /> : <SignedOutCard onAuth={auth} />}
      <ScheduleSection />
      <NewsSection />
      <HomeFooter signedIn={Boolean(uid)} onHelp={onHelp} onSuggestions={onSuggestions} onContact={onContact} />
    </div>
  );
}
