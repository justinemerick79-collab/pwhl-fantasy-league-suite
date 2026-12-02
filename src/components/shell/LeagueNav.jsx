import { useEffect, useRef } from 'react';
import { CalendarDays, Info, ArrowLeftRight, History, ListOrdered, Trophy, Wrench } from 'lucide-react';
import { leaguePages } from './navigation';

// League pages icon bar (CEO, 2026-12-01): icon + short label, one row. On a phone it scrolls sideways when the
// pages do not fit; the active page is scrolled into view.

const PAGE = {
  league_info: { label: 'Info', Icon: Info },
  schedule: { label: 'Schedule', Icon: CalendarDays },
  standings: { label: 'Standings', Icon: Trophy },
  transactions: { label: 'Moves', Icon: ArrowLeftRight },
  activity: { label: 'Activity', Icon: History },
  draft_recap: { label: 'Draft recap', Icon: ListOrdered },
  manager: { label: 'LM Tools', Icon: Wrench },
};

export default function LeagueNav({ currentTab, onSelect, preDraft, drafting, isCommissioner, className = '' }) {
  const tabs = leaguePages({ preDraft, drafting, isCommissioner });
  const scrollerRef = useRef(null);

  // Bring the active page into view sideways only (never scrolls the page itself).
  useEffect(() => {
    const scroller = scrollerRef.current;
    const active = scroller?.querySelector('[aria-current="page"]');
    if (!scroller || !active) return;
    const a = active.getBoundingClientRect();
    const c = scroller.getBoundingClientRect();
    if (a.left < c.left) scroller.scrollLeft += a.left - c.left - 16;
    else if (a.right > c.right) scroller.scrollLeft += a.right - c.right + 16;
  }, [currentTab]);

  return (
    <nav ref={scrollerRef} aria-label="League pages" className={`-mx-4 px-4 overflow-x-auto [scrollbar-width:none] ${className}`}>
      <ul className="flex gap-1 min-w-max">
        {tabs.map(tab => {
          const { label, Icon } = PAGE[tab];
          const active = currentTab === tab;
          return (
            <li key={tab}>
              <button
                type="button"
                onClick={() => onSelect(tab)}
                aria-current={active ? 'page' : undefined}
                className={`flex flex-col items-center justify-center gap-1 min-w-[64px] min-h-[56px] px-2.5 rounded-xl whitespace-nowrap
                  text-xs font-semibold transition-colors cursor-pointer border ${active
                    ? 'bg-[var(--brand-primary-tint)] border-[var(--brand-primary-border)] text-[var(--brand-primary-hover)]'
                    : 'bg-white border-[var(--border-primary)] text-slate-600 hover:text-[var(--text-primary)]'}`}
              >
                <Icon className="w-5 h-5" aria-hidden="true" />
                {label}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
