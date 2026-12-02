import { PlayerRow } from '../ui/PlayerRow';
import { StatusPill } from '../ui/StatusPill';
import { CARD, playerInfo } from './leagueFormat';

// One trade (fantasy-patterns.md → "Transactions"). Two sides with compact player rows; stacked on phones,
// side by side from 640 px. `children` holds the card's footer (review end, veto meter, actions).
//   sides: [{ label: 'You give', ids: [...] }, { label: 'You get', ids: [...] }]

function Side({ label, ids, playersMap }) {
  return (
    <div className="min-w-0">
      <h4 className="text-xs font-semibold text-slate-500 px-3 mb-1">{label}</h4>
      {ids.length === 0 ? (
        <p className="px-3 min-h-[44px] flex items-center text-sm text-slate-500">Nobody</p>
      ) : (
        <ul className="flex flex-col">
          {ids.map(id => {
            const p = playerInfo(playersMap, id);
            return (
              <li key={id}>
                <PlayerRow density="compact" pos={p.pos} name={p.name} team={p.teamCode} className="rounded-lg" />
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export default function TradeCard({ title, pill, sides, playersMap, children }) {
  return (
    <article className={`${CARD} p-3`}>
      <header className="flex items-start justify-between gap-2 px-1 mb-2">
        <h3 className="min-w-0 truncate text-sm font-semibold text-[var(--text-primary)]">{title}</h3>
        {pill && <StatusPill tone={pill.tone}>{pill.label}</StatusPill>}
      </header>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-2">
        {sides.map(side => (
          <Side key={side.label} label={side.label} ids={side.ids || []} playersMap={playersMap} />
        ))}
      </div>
      {children && <div className="mt-3 px-1">{children}</div>}
    </article>
  );
}
