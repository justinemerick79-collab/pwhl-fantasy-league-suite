/**
 * Which player an automatic pick takes (bots, auto-draft, a run-out clock, the commissioner's force pick).
 *
 * One rule, two copies: functions/draftChoice.js (the server, used by the bot engine and by submitDraftPick's auto-picks)
 * and this file (the browser, for the "Next auto-pick" line in the Queue). Keep the two
 * in step; test-draft-queue.js runs both over the same cases.
 *
 * Tiers, strictest first (CLAUDE.md → "Auto-draft must never stall"):
 *   1. position maximums respected and every starter minimum still reachable
 *   2. position maximums only
 *   3. anything undrafted — a stalled draft is worse than an imperfect roster
 * Within the first tier that has players: when picks left <= starters still needed there is no slack, so only
 * positions still short of their minimum count. Then the manager's queue: the first queued player among the
 * candidates wins. With none queued (or none of them allowed), the best value wins.
 *
 * So a queue of forwards cannot push a team past its forward maximum or leave its defence slots empty:
 * those forwards are not candidates, and the best needed player is taken instead.
 */
import { projectedPoints } from './scoring.js';

export const DEFAULT_ROSTER = { bench: 4, forwards: { starters: 6, max: 10 }, defense: { starters: 4, max: 8 }, goalies: { starters: 1, max: 3 } };

export function rosterRules(rosterSettings) {
  const rs = rosterSettings || DEFAULT_ROSTER;
  const starters = { F: rs.forwards?.starters ?? 6, D: rs.defense?.starters ?? 4, G: rs.goalies?.starters ?? 1 };
  const max = { F: rs.forwards?.max ?? 10, D: rs.defense?.max ?? 8, G: rs.goalies?.max ?? 3 };
  const size = starters.F + starters.D + starters.G + (rs.bench ?? 4);
  return { starters, max, size };
}

export const TIER_NAMES = ["limits + minimums reachable", "position limits only", "unrestricted"];

/**
 * @param {object} p
 * @param {Array<{id:string,pos:'F'|'D'|'G',value:number,tiebreak?:number}>} p.players  undrafted players
 * @param {{F:number,D:number,G:number}} p.counts   the picker's roster by position
 * @param {number} p.rosterLength                    players on the picker's roster (counts may miss unknown ids)
 * @param {object} [p.rosterSettings]                league.rosterSettings
 * @param {string[]} [p.queue]                       the picker's queue, best first (bare player ids)
 * @returns {null | { player, tier: string, forced: boolean, fromQueue: boolean, need: object, picksRemaining: number }}
 */
export function chooseDraftPick({ players, counts, rosterLength, rosterSettings, queue = [] }) {
  if (!players || players.length === 0) return null;
  const { starters, max, size } = rosterRules(rosterSettings);
  const c = { F: counts?.F || 0, D: counts?.D || 0, G: counts?.G || 0 };
  const picksRemaining = size - rosterLength;
  const nextPicksRemaining = picksRemaining - 1;
  const posOf = (pl) => (pl.pos === "D" || pl.pos === "G" ? pl.pos : "F");
  const underMax = (pos) => c[pos] + 1 <= max[pos];
  const need = { F: Math.max(0, starters.F - c.F), D: Math.max(0, starters.D - c.D), G: Math.max(0, starters.G - c.G) };
  const totalNeeded = need.F + need.D + need.G;
  const needAfter = (pos) =>
    Math.max(0, starters.F - (c.F + (pos === "F" ? 1 : 0))) +
    Math.max(0, starters.D - (c.D + (pos === "D" ? 1 : 0))) +
    Math.max(0, starters.G - (c.G + (pos === "G" ? 1 : 0)));

  const byValue = (a, b) => {
    const d = (Number(b.value) || 0) - (Number(a.value) || 0);
    if (d !== 0) return d;
    const t = (Number(b.tiebreak) || 0) - (Number(a.tiebreak) || 0);
    if (t !== 0) return t;
    return String(a.id).localeCompare(String(b.id));
  };
  const queueRank = new Map();
  (queue || []).forEach((id, i) => { if (!queueRank.has(String(id))) queueRank.set(String(id), i); });

  const tiers = [
    players.filter(pl => underMax(posOf(pl)) && nextPicksRemaining >= needAfter(posOf(pl))),
    players.filter(pl => underMax(posOf(pl))),
    players,
  ];
  for (let t = 0; t < tiers.length; t++) {
    const pool = tiers[t];
    if (pool.length === 0) continue;
    let candidates = pool;
    let forced = false;
    if (totalNeeded > 0 && picksRemaining <= totalNeeded) {
      const needful = pool.filter(pl => need[posOf(pl)] > 0);
      if (needful.length > 0) { candidates = needful; forced = true; }
    }
    const queued = candidates.filter(pl => queueRank.has(String(pl.id)));
    if (queued.length > 0) {
      queued.sort((a, b) => queueRank.get(String(a.id)) - queueRank.get(String(b.id)));
      return { player: queued[0], tier: TIER_NAMES[t], forced, fromQueue: true, need, picksRemaining };
    }
    const best = [...candidates].sort(byValue)[0];
    return { player: best, tier: TIER_NAMES[t], forced, fromQueue: false, need, picksRemaining };
  }
  return null;
}

// What an automatic pick would take for `pickerUid` now: chooseDraftPick above over the room's data
// (DraftRoom's players carry `pos`, `rankLine`, `overallRank`). The server makes every auto-pick itself (it can read the picker's private
// queue); this copy only shows "Next auto-pick" in the Queue. Keep the two in step (test-draft-queue.js).
export function getTopAvailablePlayer({ draftState, allPlayers, leagueData, pickerUid, queue = [] }) {
  if (!pickerUid || !allPlayers?.length) return null;
  const rosterIds = (draftState?.activeRosters || {})[pickerUid] || [];
  const counts = { F: 0, D: 0, G: 0 };
  rosterIds.forEach(pId => {
    const p = allPlayers.find(pl => pl.id === pId);
    if (p && (p.pos === 'F' || p.pos === 'D' || p.pos === 'G')) counts[p.pos]++;
  });
  const drafted = new Set((draftState?.picks || []).map(p => String(p.playerId)).filter(Boolean));
  // Draft value = projected points under this league's scoring, from the rank line
  // fetchDraftEligiblePlayers attached for the draft season (functions/draftRanking.js; keep in step).
  const scoring = leagueData?.scoringSettings;
  const players = allPlayers
    .filter(pl => !drafted.has(String(pl.id)))
    .map(pl => ({ ...pl, id: String(pl.id), value: projectedPoints(pl.rankLine, scoring, pl.pos), tiebreak: -(pl.overallRank || 999) }));
  const choice = chooseDraftPick({ players, counts, rosterLength: rosterIds.length, rosterSettings: leagueData?.rosterSettings, queue });
  return choice ? { ...choice.player, fromQueue: choice.fromQueue } : null;
}
