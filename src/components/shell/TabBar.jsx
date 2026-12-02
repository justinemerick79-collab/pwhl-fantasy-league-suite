import { Swords, ListOrdered, ClipboardList, Search, Trophy, Menu } from 'lucide-react';
import { LEAGUE_TABS, leagueLandingTab } from './navigation';

// Main navigation. Phones: fixed bottom bar (thumb zone, safe area). From 768 px: a row under the header.
// "League" is active for any League screen; "More" opens the account sheet (it is not a screen).
// The first tab keeps the 'matchup' route but reads "Draft" until the league's draft is done (CEO, 2026-12-01).

export default function TabBar({ currentTab, onSelect, onMore, moreOpen, preDraft = false }) {
  const items = [
    preDraft
      ? { key: 'matchup', label: 'Draft', Icon: ListOrdered }
      : { key: 'matchup', label: 'Matchup', Icon: Swords },
    { key: 'roster', label: 'Roster', Icon: ClipboardList },
    { key: 'players', label: 'Players', Icon: Search },
    { key: leagueLandingTab(preDraft), label: 'League', Icon: Trophy, group: LEAGUE_TABS },
  ];

  const itemClass = (active) => `flex-1 md:flex-none flex flex-col md:flex-row items-center justify-center gap-0.5 md:gap-2
    min-h-[56px] md:min-h-[48px] md:px-4 text-xs md:text-sm font-semibold transition-colors cursor-pointer
    md:border-b-2 ${active
      ? 'text-[var(--brand-primary)] md:border-[var(--brand-primary)]'
      : 'text-slate-500 hover:text-[var(--text-primary)] md:border-transparent'}`;

  return (
    <nav
      aria-label="Main"
      className="fixed md:sticky bottom-0 md:bottom-auto md:top-14 inset-x-0 z-30 bg-white border-t md:border-t-0 md:border-b
        border-[var(--border-primary)] pb-[env(safe-area-inset-bottom)] md:pb-0 select-none"
    >
      <div className="max-w-6xl mx-auto flex md:justify-center md:gap-2 px-1 md:px-4">
        {items.map(({ key, label, Icon, group }) => {
          const active = group ? group.includes(currentTab) : currentTab === key;
          return (
            <button
              key={label}
              type="button"
              onClick={() => onSelect(key)}
              aria-current={active ? 'page' : undefined}
              className={itemClass(active)}
            >
              <Icon className="w-5 h-5 md:w-4 md:h-4" aria-hidden="true" />
              <span>{label}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={onMore}
          aria-haspopup="dialog"
          aria-expanded={moreOpen}
          className={`${itemClass(moreOpen)} md:hidden`}
        >
          <Menu className="w-5 h-5" aria-hidden="true" />
          <span>More</span>
        </button>
      </div>
    </nav>
  );
}
