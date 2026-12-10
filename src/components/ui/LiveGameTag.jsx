import { STATUS_TONES } from './statusTones';

// A player's game is live, on the second line of a Roster or Matchup row: "LIVE · P2 12:34" (dot and word, not
// colour alone). Plain text weight to fit the 12 px meta line; the stat line follows it. `tag` from
// services/pwhlSchedule.js#liveGameTag. `compact` (Matchup's side-by-side table on a phone): the dot and the period
// and clock, which only a live game has; the word LIVE stays for screen readers and returns from 640 px.
export function LiveGameTag({ tag, compact = false }) {
  if (!tag) return null;
  const t = STATUS_TONES.live;
  return (
    <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 whitespace-nowrap align-middle">
      <span className="relative inline-flex w-1.5 h-1.5" aria-hidden="true">
        <span className={`absolute inline-flex w-full h-full rounded-full opacity-75 motion-safe:animate-ping ${t.dot}`} />
        <span className={`relative inline-flex w-1.5 h-1.5 rounded-full ${t.dot}`} />
      </span>
      <span className={compact ? 'sr-only sm:not-sr-only' : undefined}>LIVE · </span>{tag.period}{tag.clock ? ` ${tag.clock}` : ''}
    </span>
  );
}

/**
 * Row meta for a live game: the tag, then `fallback` (the opponent, e.g. "vs BOS"). The stat line goes on the row's
 * own `detail` line, so a phone does not cut it off.
 */
export function LiveMeta({ tag, fallback = '', compact = false }) {
  return (
    <>
      <LiveGameTag tag={tag} compact={compact} />
      {fallback && <span> · {fallback}</span>}
    </>
  );
}
