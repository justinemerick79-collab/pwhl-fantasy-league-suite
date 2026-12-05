import { memo, useEffect, useMemo, useRef } from 'react';
import { PositionChip } from '../ui/PositionChip';
import { ownerFullName } from '../../services/ownerName';
import { snakePickOwner } from './draftRules';

// The pick strip (CEO, 2026-12-04; the ESPN-style board): one square per pick of the whole snake draft, left to right.
// Each square shows the round and pick, the team and its owner, and the player once she is drafted. It scrolls itself
// to the pick on the clock when the room opens and each time the clock moves on; swipe left for earlier picks. While
// the manager is scrolling it by hand it does not jump back for a few seconds.
//
// Memoised on purpose: the room re-renders for search, filters, the queue and other changes that do not touch these props.

const FOLLOW_PAUSE_MS = 8000; // after the manager scrolls the strip, wait this long before following the clock again

function PickSquare({ index, n, uid, team, fallbackName, player, pick, state, mine }) {
  const round = Math.floor(index / n) + 1;
  const inRound = (index % n) + 1;
  const owner = ownerFullName(team);
  const teamName = team?.teamName || fallbackName;
  const onClock = state === 'clock';

  const tone = onClock
    ? 'bg-[var(--brand-ink)] text-white border-[var(--brand-ink)]'
    : mine
      ? 'bg-[var(--brand-primary-tint)] border-[var(--brand-primary-border)]'
      : 'bg-white border-[var(--border-primary)]';
  const sub = onClock ? 'text-white/70' : 'text-[var(--text-secondary)]';

  const label = [
    `Round ${round}, pick ${inRound}`,
    teamName + (owner ? `, ${owner}` : ''),
    player ? `drafted ${player.name}` : onClock ? 'on the clock' : '',
  ].filter(Boolean).join('. ');

  return (
    <li
      data-pick-index={index}
      aria-current={onClock ? 'step' : undefined}
      aria-label={label}
      className={`shrink-0 w-32 h-28 rounded-xl border p-2 flex flex-col gap-0.5 snap-center ${tone}`}
    >
      <span className={`flex items-center justify-between text-xs font-semibold tabular-nums ${sub}`} aria-hidden="true">
        <span>R{round} · P{inRound}</span>
        <span>#{index + 1}</span>
      </span>
      <span className="truncate text-sm font-semibold leading-tight" aria-hidden="true">{teamName}</span>
      <span className={`truncate text-xs leading-tight ${sub}`} aria-hidden="true">{owner || ' '}</span>
      <span className="mt-auto flex items-center gap-1.5 min-w-0" aria-hidden="true">
        {player ? (
          <>
            <PositionChip pos={player.pos || pick?.position} size="sm" />
            <span className="truncate text-xs font-semibold">{player.name}</span>
          </>
        ) : pick ? (
          <>
            <PositionChip pos={pick.position} size="sm" />
            <span className="truncate text-xs font-semibold">Player {pick.playerId}</span>
          </>
        ) : onClock ? (
          <span className="text-xs font-bold text-[var(--brand-highlight)]">On the clock</span>
        ) : (
          <span className={`text-xs ${sub}`}>{uid ? ' ' : 'Open slot'}</span>
        )}
      </span>
    </li>
  );
}

/**
 * @param {string[]} order        draft order (uids)
 * @param {object[]} picks        draftState.picks, in pick order ({ userId, playerId, position })
 * @param {number}   totalPicks   roster size × teams
 * @param {number}   currentIndex the pick on the clock (0-based); -1 before the draft starts
 * @param {object[]} teams        the league's teams as this member sees them (useMaskedTeams)
 * @param {object[]} players      the room's player list ({ id, name, pos })
 * @param {string}   currentUid
 */
function PickStrip({ order, picks, totalPicks, currentIndex, teams, players, currentUid }) {
  const scrollerRef = useRef(null);
  const userScrolledAt = useRef(0);
  const firstScroll = useRef(true);

  const playersById = useMemo(() => new Map(players.map(p => [String(p.id), p])), [players]);
  const teamsByOwner = useMemo(() => new Map(teams.map(t => [t.ownerId, t])), [teams]);
  const n = order.length;
  const count = n ? totalPicks : 0;

  // Follow the clock: centre the pick on the clock (or pick 1 before the draft). Instant on open, smooth after.
  const target = currentIndex >= 0 ? Math.min(currentIndex, count - 1) : 0;
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller || count === 0) return;
    if (!firstScroll.current && Date.now() - userScrolledAt.current < FOLLOW_PAUSE_MS) return;
    const el = scroller.querySelector(`[data-pick-index="${target}"]`);
    if (!el) return;
    const left = el.offsetLeft - (scroller.clientWidth - el.clientWidth) / 2; // the list is `relative`
    scroller.scrollTo({ left: Math.max(0, left), behavior: firstScroll.current ? 'auto' : 'smooth' });
    firstScroll.current = false;
  }, [target, count]);

  if (count === 0) return null;
  const markUserScroll = () => { userScrolledAt.current = Date.now(); };

  return (
    <section aria-label="Draft board" className="-mx-4 md:mx-0">
      <ol
        ref={scrollerRef}
        onPointerDown={markUserScroll}
        onTouchStart={markUserScroll}
        onWheel={markUserScroll}
        className="relative flex gap-2 overflow-x-auto overscroll-x-contain snap-x px-4 md:px-0 pb-1"
      >
        {Array.from({ length: count }, (_, i) => {
          const pick = picks[i] || null;
          const uid = pick?.userId || snakePickOwner(order, i);
          const team = teamsByOwner.get(uid);
          const idx = order.indexOf(uid);
          return (
            <PickSquare
              key={i}
              index={i}
              n={n}
              uid={uid}
              team={team}
              fallbackName={idx >= 0 ? `Team ${idx + 1}` : 'Team'}
              pick={pick}
              player={pick ? playersById.get(String(pick.playerId)) : null}
              state={pick ? 'done' : i === currentIndex ? 'clock' : 'later'}
              mine={uid === currentUid}
            />
          );
        })}
      </ol>
    </section>
  );
}

export default memo(PickStrip);
