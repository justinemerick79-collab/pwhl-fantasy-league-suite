/**
 * The players an automatic pick chooses from, with their draft values. Shared by the bot engine
 * (index.js#handleDraftStateChange) and auto-picks sent through submitDraftPick (rosterActions.js),
 * so both read one season's pool and rank it the same way (functions/draftRanking.js).
 */
const { normalizePosition } = require("./dailyGameStats");
const { loadSeasonPlayerPool } = require("./universeSeason");
const { loadRankLines, projectedPoints } = require("./draftRanking");
const { chooseDraftPick } = require("./draftChoice");

// The engine's built-in scouting pool, used only when the season has no players at all (old dev data).
const SCOUTING_POOL = [
  { id: "pwhl_1", name: "Marie-Philip Poulin", pos: "F", rating: 94, points: 28.5 },
  { id: "pwhl_2", name: "Natalie Spooner", pos: "F", rating: 92, points: 34.0 },
  { id: "pwhl_3", name: "Sarah Nurse", pos: "F", rating: 89, points: 19.0 },
  { id: "pwhl_4", name: "Hilary Knight", pos: "F", rating: 90, points: 14.5 },
  { id: "pwhl_5", name: "Alex Carpenter", pos: "F", rating: 88, points: 21.0 },
  { id: "pwhl_6", name: "Brianne Jenner", pos: "F", rating: 87, points: 12.0 },
  { id: "pwhl_7", name: "Kendall Coyne Schofield", pos: "F", rating: 89, points: 15.5 },
  { id: "pwhl_8", name: "Erin Ambrose", pos: "D", rating: 91, points: 22.0 },
  { id: "pwhl_9", name: "Renata Fast", pos: "D", rating: 90, points: 18.5 },
  { id: "pwhl_10", name: "Megan Keller", pos: "D", rating: 89, points: 15.0 },
  { id: "pwhl_11", name: "Jocelyne Larocque", pos: "D", rating: 86, points: 11.5 },
  { id: "pwhl_12", name: "Aerin Frankel", pos: "G", rating: 93, points: 42.0 },
  { id: "pwhl_13", name: "Ann-Renée Desbiens", pos: "G", rating: 91, points: 32.0 },
  { id: "pwhl_14", name: "Nicole Hensley", pos: "G", rating: 88, points: 27.5 },
];

/**
 * @returns {Promise<{ players: Array<{id, pos, name, rating, points}>, rankLines: Map, poolSeasonId: string|null }>}
 *   `id` is always the bare player id (what picks and rosters store).
 */
async function loadDraftPool(db, poolSeasonId, rankSeasonId = poolSeasonId) {
  const players = [];
  let resolved = null;
  if (poolSeasonId !== undefined && poolSeasonId !== null && poolSeasonId !== "") {
    const pool = await loadSeasonPlayerPool(db, poolSeasonId);
    resolved = pool.seasonId;
    if (pool.isFallback) console.log(`[Draft pool] Season ${poolSeasonId} has no players; using season ${pool.seasonId} pool.`);
    const seen = new Set();
    pool.docs.forEach(d => {
      const data = d.data();
      const bareId = String(data.player_id ?? data.id ?? d.id.split("_").pop());
      if (seen.has(bareId)) return;
      seen.add(bareId);
      players.push({
        id: bareId,
        pos: normalizePosition(data.position || data.pos || "F"),
        name: data.name || `${data.first_name || ""} ${data.last_name || ""}`.trim() || bareId,
        rating: data.rating !== undefined ? Number(data.rating) || 0 : 0,
        points: data.points,
      });
    });
  }
  if (players.length === 0) {
    console.warn(`[Draft pool] No players for season ${poolSeasonId}; using the built-in scouting pool.`);
    SCOUTING_POOL.forEach(p => players.push({ ...p }));
  }
  const rankLines = rankSeasonId ? await loadRankLines(db, String(rankSeasonId)) : new Map();
  return { players, rankLines, poolSeasonId: resolved };
}

/** Draft value: projected points under the league's scoring; an inline `points` only for dev/test pools. */
function draftValue(player, rankLines, scoring) {
  const ranked = rankLines.get(String(player.id));
  if (ranked) return projectedPoints(ranked.line, scoring, player.pos);
  return player.points !== undefined ? Number(player.points) || 0 : 0;
}

/**
 * Chooses the automatic pick for `pickerUid` from a loaded pool and the live draft state.
 * @returns {null | { player, tier, forced, fromQueue, need, picksRemaining, counts, unresolved: string[] }}
 */
function chooseFromPool({ pool, draftData, pickerUid, league, queue }) {
  const drafted = new Set();
  (draftData.picks || []).forEach(p => {
    if (p.playerId) drafted.add(String(p.playerId));
    if (p.player_id) drafted.add(String(p.player_id));
  });
  const rosters = draftData.activeRosters || draftData.active_rosters || {};
  Object.values(rosters).forEach(r => Array.isArray(r) && r.forEach(id => drafted.add(String(id))));

  const byId = new Map(pool.players.map(p => [p.id, p]));
  const roster = (rosters[pickerUid] || []).map(String);
  const counts = { F: 0, D: 0, G: 0 };
  const unresolved = [];
  roster.forEach(id => {
    const p = byId.get(id);
    if (p) counts[p.pos]++;
    else unresolved.push(id);
  });

  const scoring = league?.scoringSettings;
  const players = pool.players
    .filter(p => !drafted.has(p.id))
    .map(p => ({ ...p, value: draftValue(p, pool.rankLines, scoring), tiebreak: p.rating }));
  const choice = chooseDraftPick({
    players, counts, rosterLength: roster.length, rosterSettings: league?.rosterSettings, queue: queue || [],
  });
  return choice ? { ...choice, counts, unresolved } : null;
}

module.exports = { loadDraftPool, draftValue, chooseFromPool, SCOUTING_POOL };
