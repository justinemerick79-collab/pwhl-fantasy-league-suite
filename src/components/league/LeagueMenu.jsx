import { ChevronRight } from 'lucide-react';
import { leagueMenuLinks } from '../shell/navigation';
import { CARD } from './leagueFormat';

// League → Menu: links to the league's pages. LM Tools shows for the commissioner only.
export default function LeagueMenu({ preDraft, drafting, isCommissioner, onNavigate }) {
  const links = leagueMenuLinks({ preDraft, drafting, isCommissioner });
  return (
    <nav aria-label="League pages" className="max-w-xl w-full mx-auto">
      <ul className={`${CARD} divide-y divide-[var(--border-subtle)]`}>
        {links.map(link => (
          <li key={link.tab}>
            <button
              type="button"
              onClick={() => onNavigate?.(link.tab)}
              className="w-full flex items-center gap-3 min-h-[56px] px-4 text-left text-base font-semibold
                text-[var(--text-primary)] hover:bg-slate-50 active:bg-slate-100 cursor-pointer
                first:rounded-t-xl last:rounded-b-xl"
            >
              <span className="flex-1">{link.label}</span>
              <ChevronRight className="w-5 h-5 text-slate-400" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
