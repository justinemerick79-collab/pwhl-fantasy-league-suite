import { Check, Shield } from 'lucide-react';
import { Sheet } from '../ui/Sheet';
import { Button } from '../ui/Button';
import { PlayerRow } from '../ui/PlayerRow';
import { TeamAvatar } from '../ui/TeamAvatar';
import { SECTION_TITLE, playerInfo } from './leagueFormat';

// Build a trade (fantasy-patterns.md → "Trade screen"): With → You give / You get → drops when the trade
// overfills my roster → one sticky "Send trade". State and submit live in League (handleProposeTrade);
// this sheet only shows them. No scroll boxes inside the sheet: the sheet itself scrolls.

const CANT_DROP = (
  <span className="inline-flex items-center gap-1 shrink-0 text-xs font-semibold text-amber-700">
    <Shield className="w-3.5 h-3.5" aria-hidden="true" /> Can't drop
  </span>
);

function toggle(list, id, checked) {
  return checked ? [...list, id] : list.filter(x => x !== id);
}

function PickList({ ids, selected, onToggle, playersMap, undroppable = [], labelledBy }) {
  return (
    <ul aria-labelledby={labelledBy} className="flex flex-col gap-1">
      {ids.map(pId => {
        const p = playerInfo(playersMap, pId);
        const isUndrop = undroppable.includes(String(pId));
        const isChecked = selected.includes(pId);
        return (
          <li key={pId}>
            <PlayerRow
              density="compact"
              pos={p.pos}
              name={p.name}
              team={p.teamCode}
              selectable
              selected={isChecked}
              onOpen={isUndrop ? undefined : () => onToggle(pId, !isChecked)}
              badges={isUndrop ? CANT_DROP : undefined}
              className={`rounded-lg ${isUndrop ? 'opacity-70' : ''}`}
            />
          </li>
        );
      })}
    </ul>
  );
}

export default function TradeBuilder({
  open,
  onClose,
  leagueData,
  teams,
  myTeam,
  playersMap,
  tradePartnerId,
  setTradePartnerId,
  tradeSends,
  setTradeSends,
  tradeReceives,
  setTradeReceives,
  proposerDrops,
  setProposerDrops,
  tradeSubmitting,
  onSubmit,
}) {
  if (!myTeam) return null;

  const partners = teams.filter(t => t.id !== myTeam.id);
  const partner = teams.find(t => t.id === tradePartnerId);

  // Mandatory drop selector when an uneven trade overfills my roster (moved unchanged from League).
  const rosterSettings = leagueData?.rosterSettings || { bench: 4, forwards: { starters: 6 }, defense: { starters: 4 }, goalies: { starters: 1 } };
  const maxRosterSize = (rosterSettings.bench ?? 4) + (rosterSettings.forwards?.starters ?? 6) + (rosterSettings.defense?.starters ?? 4) + (rosterSettings.goalies?.starters ?? 1);
  const netGain = tradeReceives.length - tradeSends.length;
  const currentRoster = (myTeam.players || []).length;
  const dropsNeeded = (currentRoster + netGain) - maxRosterSize;
  const undroppableList = leagueData?.undroppable_players || [];

  const canSend = !(tradeSubmitting || !tradePartnerId || (tradeSends.length === 0 && tradeReceives.length === 0));

  return (
    <Sheet open={open} onClose={onClose} title="Trade" size="lg">
      <div className="flex flex-col gap-5">
        <section className="flex flex-col gap-2">
          <h3 id="trade-with" className={SECTION_TITLE}>With</h3>
          <ul aria-labelledby="trade-with" className="flex flex-col gap-1">
            {partners.map(t => {
              const selected = t.id === tradePartnerId;
              return (
                <li key={t.id}>
                  <button
                    type="button"
                    aria-pressed={selected}
                    onClick={() => {
                      setTradePartnerId(t.id);
                      setTradeReceives([]);
                    }}
                    className={`w-full min-h-[48px] flex items-center gap-3 rounded-lg px-3 text-left cursor-pointer transition-colors
                      ${selected
                        ? 'bg-[var(--brand-primary-tint)] ring-2 ring-inset ring-[var(--brand-primary)]'
                        : 'bg-white hover:bg-[var(--bg-surface-alt)]'}`}
                  >
                    <TeamAvatar name={t.teamName} logo={t.logo} size="sm" />
                    <span className="flex-1 min-w-0 truncate text-sm font-semibold text-[var(--text-primary)]">{t.teamName || 'Team'}</span>
                    {selected && <Check className="w-4 h-4 shrink-0 text-[var(--brand-primary)]" aria-hidden="true" />}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>

        <section className="flex flex-col gap-2">
          <h3 id="trade-give" className={SECTION_TITLE}>You give</h3>
          <PickList
            labelledBy="trade-give"
            ids={myTeam.players || []}
            selected={tradeSends}
            onToggle={(pId, checked) => setTradeSends(toggle(tradeSends, pId, checked))}
            playersMap={playersMap}
          />
        </section>

        {partner && (
          <section className="flex flex-col gap-2">
            <h3 id="trade-get" className={SECTION_TITLE}>You get</h3>
            <PickList
              labelledBy="trade-get"
              ids={partner.players || []}
              selected={tradeReceives}
              onToggle={(pId, checked) => setTradeReceives(toggle(tradeReceives, pId, checked))}
              playersMap={playersMap}
            />
          </section>
        )}

        {dropsNeeded > 0 && (
          <section className="flex flex-col gap-2">
            <h3 id="trade-drops" className={SECTION_TITLE}>Drop {dropsNeeded} to make room</h3>
            <PickList
              labelledBy="trade-drops"
              ids={(myTeam.players || []).filter(id => !tradeSends.includes(id))}
              selected={proposerDrops}
              onToggle={(pId, checked) => setProposerDrops(toggle(proposerDrops, pId, checked))}
              playersMap={playersMap}
              undroppable={undroppableList}
            />
          </section>
        )}
      </div>

      <div className="sticky bottom-0 -mx-4 md:-mx-6 mt-4 px-4 md:px-6 pt-3 bg-white border-t border-[var(--border-subtle)]">
        <Button variant="primary" fullWidth loading={tradeSubmitting} disabled={!canSend} onClick={onSubmit}>
          Send trade
        </Button>
      </div>
    </Sheet>
  );
}
