import { formatPoints, shortName } from './matchupFormat';
import { BENCH_LABEL } from '../roster/SlotPill';

// My lineup against the opponent's, slot by slot, in one table at every width (CEO, 2026-12-09, ESPN style): my
// player · my points · slot · their points · their player, so each slot's two players sit on one row. Starters, a
// "Daily total" row (starters only, as the score counts), then the bench. No tabs on a phone.
// Phones show short names ("B. Beaulieu"); from 640 px the full name.
// `rows` come from Matchup's buildStartingLineups(): { slotLabel, slotPos, myPlayer, oppPlayer }.
// `metaFor` / `detailFor` give a player's second and third lines (game or LIVE tag; a live game's stats).

function PlayerCell({ player, align, metaFor, detailFor, onOpenPlayer }) {
  const right = align === 'right';
  if (!player) {
    return <span className={`block px-1.5 sm:px-3 text-sm text-slate-500 ${right ? 'text-right' : ''}`}>Empty</span>;
  }
  const meta = metaFor(player);
  const detail = detailFor ? detailFor(player) : undefined;
  return (
    <button
      type="button"
      onClick={() => onOpenPlayer(player)}
      className={`w-full min-h-[56px] px-1.5 sm:px-3 py-2 flex flex-col justify-center gap-0.5 cursor-pointer hover:bg-slate-900/[0.03]
        ${right ? 'items-end text-right' : 'items-start text-left'}`}
    >
      {/* Phones: the name has the first line to itself and the team code starts the second line. */}
      <span className={`w-full flex items-baseline gap-1 min-w-0 ${right ? 'justify-end' : ''}`}>
        <span className="truncate text-[13px] sm:text-sm font-semibold text-[var(--text-primary)]">
          <span className="sm:hidden" aria-hidden="true">{shortName(player.name)}</span>
          <span className="sr-only sm:not-sr-only">{player.name}</span>
        </span>
        {player.teamCode && <span className="hidden sm:inline shrink-0 text-xs text-[var(--text-secondary)]">{player.teamCode}</span>}
      </span>
      {(meta || player.teamCode) && (
        <span className="w-full text-xs text-[var(--text-secondary)] break-words">
          {player.teamCode && <span className="sm:hidden">{player.teamCode}{meta ? ' · ' : ''}</span>}
          {meta}
        </span>
      )}
      {detail && <span className="w-full text-xs text-[var(--text-secondary)] break-words">{detail}</span>}
    </button>
  );
}

function Points({ player, pointsFor, label }) {
  return (
    <td className="px-0.5 sm:px-2 text-right align-middle tabular-nums text-sm font-semibold text-[var(--text-primary)]">
      {player ? <><span className="sr-only">{label}: </span>{formatPoints(pointsFor(player))}</> : <span aria-hidden="true">–</span>}
    </td>
  );
}

function SlotCell({ label }) {
  return (
    <th scope="row" className="px-0 text-center align-middle text-xs font-semibold text-[var(--text-secondary)] bg-[var(--bg-surface-alt)]">
      {label}
    </th>
  );
}

export default function LineupCompare({ rows, myName, oppName, pointsFor, metaFor, detailFor, onOpenPlayer }) {
  if (!rows || rows.length === 0) {
    return (
      <section className="rounded-xl border border-[var(--border-primary)] bg-white py-12 text-center">
        <h2 className="text-base font-semibold text-[var(--text-primary)]">No lineups yet</h2>
      </section>
    );
  }

  const starters = rows.filter(r => r.slotLabel !== 'BN');
  const bench = rows.filter(r => r.slotLabel === 'BN');
  const total = (pick) => starters.reduce((sum, r) => sum + (r[pick] ? Number(pointsFor(r[pick])) || 0 : 0), 0);
  const cell = { metaFor, detailFor, onOpenPlayer };

  const row = (r, i, isBench) => (
    <tr key={`${r.slotLabel}-${r.slotPos}-${i}`} className={`border-t border-[var(--border-subtle)] ${isBench ? 'bg-[var(--bg-surface-alt)]/40' : ''}`}>
      <td className="p-0 align-middle"><PlayerCell player={r.myPlayer} align="left" {...cell} /></td>
      <Points player={r.myPlayer} pointsFor={pointsFor} label={`${myName} points`} />
      <SlotCell label={isBench ? BENCH_LABEL : r.slotLabel} />
      <Points player={r.oppPlayer} pointsFor={pointsFor} label={`${oppName} points`} />
      <td className="p-0 align-middle"><PlayerCell player={r.oppPlayer} align="right" {...cell} /></td>
    </tr>
  );

  return (
    <section aria-label="Lineups" className="rounded-xl border border-[var(--border-primary)] bg-white overflow-hidden">
      <table className="w-full table-fixed border-collapse">
        <caption className="sr-only">{`${myName} against ${oppName}, slot by slot`}</caption>
        <colgroup>
          <col />
          <col className="w-10 sm:w-14" />
          <col className="w-8 sm:w-12" />
          <col className="w-10 sm:w-14" />
          <col />
        </colgroup>
        <thead>
          <tr className="bg-[var(--bg-surface-alt)]">
            <th scope="col" className="px-1.5 sm:px-3 py-2 text-left text-xs font-semibold text-[var(--text-primary)] truncate">{myName}</th>
            <th scope="col" className="px-0.5 sm:px-2 py-2 text-right text-xs font-semibold text-[var(--text-secondary)]">Pts</th>
            <th scope="col" className="py-2"><span className="sr-only">Slot</span></th>
            <th scope="col" className="px-0.5 sm:px-2 py-2 text-right text-xs font-semibold text-[var(--text-secondary)]">Pts</th>
            <th scope="col" className="px-1.5 sm:px-3 py-2 text-right text-xs font-semibold text-[var(--text-primary)] truncate">{oppName}</th>
          </tr>
        </thead>
        <tbody>
          {starters.map((r, i) => row(r, i, false))}
          <tr className="border-t-2 border-[var(--border-primary)]">
            <th scope="row" className="px-2 py-3 text-left text-sm font-semibold text-[var(--text-primary)]">Daily total</th>
            <td className="px-1 py-3 text-right tabular-nums text-sm font-bold text-[var(--text-primary)]">{formatPoints(total('myPlayer'))}</td>
            <td className="bg-[var(--bg-surface-alt)]" />
            <td className="px-1 py-3 text-right tabular-nums text-sm font-bold text-[var(--text-primary)]">{formatPoints(total('oppPlayer'))}</td>
            <td className="px-2 py-3 text-right text-sm font-semibold text-[var(--text-primary)]" aria-hidden="true">Daily total</td>
          </tr>
        </tbody>
        {bench.length > 0 && (
          <tbody>
            <tr className="border-t-2 border-[var(--border-primary)] bg-[var(--bg-surface-alt)]">
              <th scope="colgroup" colSpan={5} className="px-2 py-1.5 text-left text-xs font-semibold text-[var(--text-secondary)]">Bench</th>
            </tr>
            {bench.map((r, i) => row(r, i, true))}
          </tbody>
        )}
      </table>
    </section>
  );
}
