import { useState } from 'react';
import { Lock } from 'lucide-react';
import { Button } from '../ui/Button';
import { inputClass } from '../ui/styles';
import { playoffRoundCount, playoffTeamChoices, previewBracket } from '../../services/playoffBracket';
import { CARD, SECTION_TITLE } from './leagueFormat';

// LM Tools → Playoffs: how many teams make the playoffs, with a bracket preview that follows the choice.
// The bracket is by seed; tiles decided by an earlier round are empty. Saved by League#handleSavePlayoffTeams
// (functions/leagueManager.js#setPlayoffTeams). Mount with key={saved value} so a save resets the choice.

const choiceLabel = (n) => (n === 0 ? 'No playoffs' : `${n} teams`);

function byeText(byes) {
  if (byes.length === 0) return '';
  if (byes.length === 1) return 'Seed 1 gets a first-round bye';
  return `Seeds 1–${byes.length} get a first-round bye`;
}

function Slot({ seed, bye = false }) {
  if (seed == null) {
    return <span className="block h-7 rounded-md border border-dashed border-slate-300 bg-white" aria-label="To be decided" />;
  }
  return (
    <span className="flex h-7 items-center justify-between gap-1 rounded-md bg-white border border-[var(--border-subtle)] px-2 text-xs font-semibold tabular-nums text-[var(--text-primary)]">
      <span>#{seed}</span>
      {bye && <span className="font-medium text-slate-500">Bye</span>}
    </span>
  );
}

function BracketPreview({ teams }) {
  const rounds = previewBracket(teams);
  if (rounds.length === 0) {
    return <p className="text-sm text-slate-500">The season ends after the last regular-season week.</p>;
  }
  return (
    <div
      className={`grid gap-2 ${rounds.length === 3 ? 'grid-cols-3' : rounds.length === 2 ? 'grid-cols-2' : 'grid-cols-1 max-w-[10rem]'}`}
      aria-label="Playoff bracket preview"
    >
      {rounds.map(r => (
        <section key={r.round} className="flex flex-col gap-2 min-w-0">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{r.label}</h3>
          <ul className="flex flex-1 flex-col justify-around gap-2">
            {r.byes.map(seed => (
              <li key={`bye-${seed}`} className="rounded-lg bg-[var(--bg-surface-alt)] p-1">
                <Slot seed={seed} bye />
              </li>
            ))}
            {r.games.map(([a, b], i) => (
              <li key={i} className="flex flex-col gap-1 rounded-lg bg-[var(--bg-surface-alt)] p-1">
                <Slot seed={a} />
                <Slot seed={b} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

export default function PlayoffSettingsCard({ maxTeams, savedTeams, locked, saving, onSave }) {
  const choices = playoffTeamChoices(maxTeams);
  const initial = choices.includes(savedTeams) ? savedTeams : Math.min(savedTeams, choices[choices.length - 1]);
  const [teams, setTeams] = useState(initial);
  const rounds = playoffRoundCount(teams);
  const byes = previewBracket(teams)[0]?.byes || [];

  return (
    <section className={`${CARD} p-4 flex flex-col gap-4`}>
      <div className="flex items-center justify-between gap-3">
        <h2 className={SECTION_TITLE}>Playoffs</h2>
        {locked && (
          <span className="inline-flex items-center gap-1 text-sm font-medium text-slate-600">
            <Lock className="w-4 h-4" aria-hidden="true" /> Locked
          </span>
        )}
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="tools-playoff-teams" className="text-sm font-medium text-[var(--text-primary)]">Playoff teams</label>
        <select
          id="tools-playoff-teams"
          value={teams}
          onChange={e => setTeams(Number(e.target.value))}
          disabled={locked}
          className={`${inputClass} cursor-pointer disabled:cursor-default disabled:opacity-70`}
        >
          {choices.map(n => <option key={n} value={n}>{choiceLabel(n)}</option>)}
        </select>
        {teams > 0 && (
          <p className="text-xs text-[var(--text-secondary)]">
            {rounds} {rounds === 1 ? 'round' : 'rounds'}{byes.length ? ` · ${byeText(byes)}` : ''}
          </p>
        )}
      </div>

      <BracketPreview teams={teams} />

      {locked ? (
        <p className="text-xs text-[var(--text-secondary)]">Playoffs lock when the draft is done.</p>
      ) : (
        <Button variant="secondary" fullWidth loading={saving} disabled={teams === savedTeams} onClick={() => onSave(teams)}>
          Save playoffs
        </Button>
      )}
    </section>
  );
}
