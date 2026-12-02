import { Shield } from 'lucide-react';
import { Sheet } from '../ui/Sheet';
import { Button } from '../ui/Button';
import { PlayerRow } from '../ui/PlayerRow';
import { playerInfo } from './leagueFormat';

// Accepting this trade overfills my roster: choose who to drop. Lists my players except the ones I am
// trading away. `required` comes from League's requiredDropsFor; the submit is League's handler.
export default function AcceptDropsSheet({
  trade,
  myTeam,
  leagueData,
  playersMap,
  required,
  receiverDrops,
  setReceiverDrops,
  submitting,
  onAccept,
  onClose,
}) {
  if (!trade) return null;
  const giving = (trade.receiverSends || []).map(String);
  const ids = (myTeam?.players || []).filter(pId => !giving.includes(String(pId)));
  const undroppable = leagueData?.undroppable_players || [];
  const chosen = receiverDrops.length;

  return (
    <Sheet open onClose={onClose} title={`Drop ${required} to accept`}>
      <p className="text-sm tabular-nums text-[var(--text-secondary)] -mt-1 mb-3" aria-live="polite">
        {chosen} of {required} chosen
      </p>
      <ul aria-label="Players to drop" className="flex flex-col gap-1">
        {ids.map(pId => {
          const p = playerInfo(playersMap, pId);
          const isUndrop = undroppable.includes(String(pId));
          const isChecked = receiverDrops.includes(pId);
          return (
            <li key={pId}>
              <PlayerRow
                density="compact"
                pos={p.pos}
                name={p.name}
                team={p.teamCode}
                selectable
                selected={isChecked}
                onOpen={isUndrop ? undefined : () => {
                  if (!isChecked) setReceiverDrops([...receiverDrops, pId]);
                  else setReceiverDrops(receiverDrops.filter(id => id !== pId));
                }}
                badges={isUndrop ? (
                  <span className="inline-flex items-center gap-1 shrink-0 text-xs font-semibold text-amber-700">
                    <Shield className="w-3.5 h-3.5" aria-hidden="true" /> Can't drop
                  </span>
                ) : undefined}
                className={`rounded-lg ${isUndrop ? 'opacity-70' : ''}`}
              />
            </li>
          );
        })}
      </ul>

      <div className="sticky bottom-0 -mx-4 md:-mx-6 mt-4 px-4 md:px-6 pt-3 bg-white border-t border-[var(--border-subtle)]">
        <Button
          variant="primary"
          fullWidth
          loading={submitting}
          disabled={submitting || chosen < required}
          onClick={onAccept}
        >
          Accept
        </Button>
      </div>
    </Sheet>
  );
}
