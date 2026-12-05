import { useSyncExternalStore } from 'react';

// Display helpers for the draft room. Pure functions only: nothing here picks a player or writes data.
// The eligibility maths is the same rule the Draft buttons used before the rebuild (and the server
// checks again in submitDraftPick), moved here so the row and the player card share one copy.

export const DEFAULT_ROSTER_SETTINGS = {
  bench: 4,
  forwards: { starters: 6, max: 10 },
  defense: { starters: 4, max: 8 },
  goalies: { starters: 1, max: 3 },
};

/** F/D/G counts for a roster of bare player ids, matched against the loaded player list. */
export function rosterPositionCounts(rosterIds, allPlayers) {
  const posCounts = { F: 0, D: 0, G: 0 };
  rosterIds.forEach(pId => {
    const p = allPlayers.find(pl => pl.id === pId);
    if (p) {
      const pos = p.pos;
      if (pos === 'F' || pos === 'D' || pos === 'G') posCounts[pos]++;
    }
  });
  return posCounts;
}

/**
 * Can this roster take a player at `pos`?
 * isLimitReached: the position maximum is already met.
 * isEligible: after this pick, enough picks remain to fill every starter minimum.
 * neededPos: the first position still short after this pick (for "Need G").
 */
export function draftEligibility(pos, rosterIds, allPlayers, rosterSettingsIn) {
  const rosterSettings = rosterSettingsIn || DEFAULT_ROSTER_SETTINGS;
  const posCounts = rosterPositionCounts(rosterIds, allPlayers);
  const maxLimit = pos === 'F' ? (rosterSettings.forwards?.max ?? 10) :
                   pos === 'D' ? (rosterSettings.defense?.max ?? 8) :
                   (rosterSettings.goalies?.max ?? 3);
  const isLimitReached = posCounts[pos] >= maxLimit;

  const fStarters = rosterSettings.forwards?.starters ?? 6;
  const dStarters = rosterSettings.defense?.starters ?? 4;
  const gStarters = rosterSettings.goalies?.starters ?? 1;
  const benchSlots = rosterSettings.bench ?? 4;
  const totalRosterSize = fStarters + dStarters + gStarters + benchSlots;

  const picksRemaining = totalRosterSize - rosterIds.length;
  const nextPicksRemaining = picksRemaining - 1;

  let nextFCount = posCounts.F;
  let nextDCount = posCounts.D;
  let nextGCount = posCounts.G;
  if (pos === 'F') nextFCount++;
  else if (pos === 'D') nextDCount++;
  else if (pos === 'G') nextGCount++;

  const fNeeded = Math.max(0, fStarters - nextFCount);
  const dNeeded = Math.max(0, dStarters - nextDCount);
  const gNeeded = Math.max(0, gStarters - nextGCount);
  const totalNeeded = fNeeded + dNeeded + gNeeded;
  const isEligible = nextPicksRemaining >= totalNeeded;

  const neededPos = fNeeded > 0 ? 'F' : dNeeded > 0 ? 'D' : gNeeded > 0 ? 'G' : null;
  return { isLimitReached, isEligible, neededPos };
}

/** Short reason a player can't be drafted, or null when she can. `long` adds "first" (player card). */
export function draftBlockReason(pos, eligibility, long = false) {
  if (eligibility.isLimitReached) return `${pos} full`;
  if (!eligibility.isEligible) {
    const need = eligibility.neededPos || 'other';
    return long ? `Need ${need} first` : `Need ${need}`;
  }
  return null;
}

/** Counts against starter minimums for the RosterNeeds strip. */
export function rosterNeeds(rosterIds, allPlayers, rosterSettingsIn) {
  const rosterSettings = rosterSettingsIn || DEFAULT_ROSTER_SETTINGS;
  const counts = rosterPositionCounts(rosterIds, allPlayers);
  return [
    { pos: 'F', have: counts.F, min: rosterSettings.forwards?.starters ?? 6 },
    { pos: 'D', have: counts.D, min: rosterSettings.defense?.starters ?? 4 },
    { pos: 'G', have: counts.G, min: rosterSettings.goalies?.starters ?? 1 },
  ];
}

/**
 * Picks until `uid` is on the clock again (snake order, the same rule the server uses to move the
 * clock). 0 = on the clock now; null = not in the order, or no pick left in the draft.
 */
export function picksUntilTurn(draftState, uid, rosterSettingsIn) {
  const order = draftState?.draftOrder || [];
  const n = order.length;
  if (!uid || n === 0 || !order.includes(uid)) return null;
  const rs = rosterSettingsIn || DEFAULT_ROSTER_SETTINGS;
  const rosterSize = (rs.forwards?.starters ?? 6) + (rs.defense?.starters ?? 4) + (rs.goalies?.starters ?? 1) + (rs.bench ?? 4);
  const totalPicks = rosterSize * n;
  const start = draftState.currentPickIndex || 0;
  for (let i = start; i < totalPicks; i++) {
    const round = Math.floor(i / n) + 1;
    const pos = i % n;
    const team = round % 2 !== 0 ? order[pos] : order[(n - 1) - pos];
    if (team === uid) return i - start;
  }
  return null;
}

/** The team (uid) holding pick `index` (0-based) in a snake draft: odd rounds in order, even rounds reversed. */
export function snakePickOwner(order, index) {
  const n = order.length;
  if (!n) return null;
  const pos = index % n;
  return Math.floor(index / n) % 2 === 0 ? order[pos] : order[n - 1 - pos];
}

/** "Sat, Dec 6 · 7:00 PM" in the viewer's time zone. */
export function formatDraftTime(value) {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const day = d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return `${day} · ${time}`;
}

const WIDE_QUERY = '(min-width: 768px)';

function subscribeWide(callback) {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {};
  const mql = window.matchMedia(WIDE_QUERY);
  mql.addEventListener('change', callback);
  return () => mql.removeEventListener('change', callback);
}

function getWide() {
  return typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia(WIDE_QUERY).matches;
}

/** True at ≥ 768 px (Tailwind `md`). For props that CSS can't switch, such as PlayerRow density. */
export function useIsWide() {
  return useSyncExternalStore(subscribeWide, getWide, () => false);
}
