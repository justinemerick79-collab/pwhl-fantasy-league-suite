import { useState } from 'react';
import { PlayerRow } from '../ui/PlayerRow';
import { PositionChip } from '../ui/PositionChip';
import { SegmentedControl } from '../ui/Form';
import { formatPoints } from './matchupFormat';

// My lineup against the opponent's, slot by slot (starters, then bench).
// Phones: one side at a time (My team / opponent). From 768 px: both sides, side by side.
// `rows` come from Matchup's buildStartingLineups(): { slotLabel, slotPos, myPlayer, oppPlayer }.

function EmptyRow({ pos }) {
  return (
    <div className="flex items-center gap-3 min-h-[56px] px-3">
      <PositionChip pos={pos} />
      <span className="text-sm text-slate-500">Empty</span>
    </div>
  );
}

function Side({ rows, pick, pointsFor, metaFor, detailFor, onOpenPlayer, mine }) {
  const starters = rows.filter(r => r.slotLabel !== 'BN');
  const bench = rows.filter(r => r.slotLabel === 'BN');
  const row = (r, i) => {
    const p = r[pick];
    return (
      <li key={`${r.slotPos}-${i}`}>
        {p ? (
          <PlayerRow
            pos={p.pos || r.slotLabel}
            name={p.name}
            team={p.teamCode}
            teamLogo={p.teamLogo}
            meta={metaFor(p)}
            detail={detailFor ? detailFor(p) : undefined}
            value={formatPoints(pointsFor(p))}
            valueLabel="Points"
            onOpen={() => onOpenPlayer(p)}
          />
        ) : (
          <EmptyRow pos={r.slotLabel === 'BN' ? '' : r.slotLabel} />
        )}
      </li>
    );
  };
  return (
    <div aria-label={mine ? 'My lineup' : 'Opponent lineup'} role="region">
      <ul className="divide-y divide-[var(--border-subtle)]">{starters.map(row)}</ul>
      {bench.length > 0 && (
        <>
          <h3 className="px-3 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500 bg-[var(--bg-surface-alt)]">Bench</h3>
          <ul className="divide-y divide-[var(--border-subtle)]">{bench.map(row)}</ul>
        </>
      )}
    </div>
  );
}

export default function LineupCompare({ rows, myName, oppName, pointsFor, metaFor, detailFor, onOpenPlayer }) {
  const [side, setSide] = useState('mine');

  if (!rows || rows.length === 0) {
    return (
      <section className="rounded-xl border border-[var(--border-primary)] bg-white py-12 text-center">
        <h2 className="text-base font-semibold text-[var(--text-primary)]">No lineups yet</h2>
      </section>
    );
  }

  const label = (text) => <span className="block truncate max-w-[10rem]">{text}</span>;
  const shared = { rows, pointsFor, metaFor, detailFor, onOpenPlayer };

  return (
    <section aria-label="Lineups" className="rounded-xl border border-[var(--border-primary)] bg-white overflow-hidden">
      <div className="md:hidden p-2 border-b border-[var(--border-subtle)]">
        <SegmentedControl
          label="Lineup"
          fullWidth
          value={side}
          onChange={setSide}
          options={[
            { value: 'mine', label: label('My team') },
            { value: 'opp', label: label(oppName || 'Opponent') },
          ]}
        />
      </div>
      <div className="hidden md:grid grid-cols-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-alt)]">
        <h2 className="px-3 py-2 text-sm font-semibold truncate text-[var(--text-primary)]">{myName}</h2>
        <h2 className="px-3 py-2 text-sm font-semibold truncate text-[var(--text-primary)] border-l border-[var(--border-subtle)]">{oppName}</h2>
      </div>
      <div className="md:grid md:grid-cols-2">
        <div className={side === 'mine' ? '' : 'hidden md:block'}>
          <Side {...shared} pick="myPlayer" mine />
        </div>
        <div className={`md:border-l md:border-[var(--border-subtle)] ${side === 'opp' ? '' : 'hidden md:block'}`}>
          <Side {...shared} pick="oppPlayer" />
        </div>
      </div>
    </section>
  );
}
