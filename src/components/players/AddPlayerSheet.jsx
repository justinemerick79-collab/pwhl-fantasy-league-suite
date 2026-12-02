import { useState } from 'react';
import { Shield } from 'lucide-react';
import { Sheet } from '../ui/Sheet';
import { Button } from '../ui/Button';
import { PlayerRow } from '../ui/PlayerRow';
import { pts } from './playersFormat';

// Add a free agent or claim a player on waivers. The caller owns the submit (`onSubmit`) and the chosen
// drop (`dropId` / `onDropChange`, '' = no one). When the roster is full a drop is required; otherwise it
// is optional and hidden behind "Drop a player too". Key this sheet by the player so its local state resets.
//   player: { name, pos, teamCode, teamLogo, points, isOnWaivers }
//   myPlayers: [{ id, name, pos, teamCode, teamLogo, isUndroppable }]

export default function AddPlayerSheet({
  open,
  onClose,
  player,
  myPlayers = [],
  isRosterFull,
  dropId,
  onDropChange,
  submitting,
  onSubmit,
}) {
  const [showDrops, setShowDrops] = useState(false);
  if (!player) return null;

  const verb = player.isOnWaivers ? 'Claim' : 'Add';
  const dropsVisible = isRosterFull || showDrops || !!dropId;

  let note = null;
  if (player.isOnWaivers) note = 'Processes when the waiver period ends.';
  else if (dropId) note = 'Dropped players go on waivers for 48 h.';

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={`${verb} ${player.name}`}
      footer={(
        <div className="flex flex-col gap-2">
          {note && <p className="text-xs text-[var(--text-secondary)]">{note}</p>}
          <Button
            variant="primary"
            fullWidth
            loading={submitting}
            disabled={isRosterFull && !dropId}
            onClick={onSubmit}
          >
            {verb} {player.name}
          </Button>
        </div>
      )}
    >
      <PlayerRow
        density="compact"
        pos={player.pos}
        name={player.name}
        team={player.teamCode}
        teamLogo={player.teamLogo || undefined}
        value={pts(player.points)}
        valueLabel="Points"
        className="rounded-lg border border-[var(--border-primary)]"
      />

      {dropsVisible ? (
        <section className="mt-4 flex flex-col gap-2">
          <h3 id="players-drop-list" className="text-sm font-semibold text-[var(--text-primary)]">
            {isRosterFull ? 'Choose a player to drop' : 'Drop'}
          </h3>
          <ul aria-labelledby="players-drop-list" className="flex flex-col gap-1">
            {!isRosterFull && (
              <li>
                <PlayerRow
                  density="compact"
                  name="No one"
                  selectable
                  selected={!dropId}
                  onOpen={() => onDropChange('')}
                  className="rounded-lg"
                />
              </li>
            )}
            {myPlayers.map(p => (
              <li key={p.id}>
                <PlayerRow
                  density="compact"
                  pos={p.pos}
                  name={p.name}
                  team={p.teamCode}
                  teamLogo={p.teamLogo || undefined}
                  selectable
                  selected={dropId === p.id}
                  onOpen={p.isUndroppable ? undefined : () => onDropChange(dropId === p.id && !isRosterFull ? '' : p.id)}
                  badges={p.isUndroppable && (
                    <span className="inline-flex items-center gap-1 shrink-0 text-xs font-semibold text-amber-700">
                      <Shield className="w-3.5 h-3.5" aria-hidden="true" /> Can't drop
                    </span>
                  )}
                  className={`rounded-lg ${p.isUndroppable ? 'opacity-70' : ''}`}
                />
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <Button variant="ghost" onClick={() => setShowDrops(true)} className="mt-2 -ml-2">
          Drop a player too
        </Button>
      )}
    </Sheet>
  );
}
