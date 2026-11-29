/**
 * Everything the projection model reads, in plain arrays, so the learning and the engine are pure
 * functions (tested without Firestore, and the backtest can replay any past season).
 */
const fs = require("fs");
const path = require("path");
const { loadSeasonPlayerPool } = require("../universeSeason");
const { posFamily } = require("../external/names");

const DATA_DIR = path.join(__dirname, "..", "data");

/** Hockey season label of a PWHL season from its start date ("2024 Regular Season" → "2023-24"). */
function labelOf(startDate) {
  const d = new Date(startDate);
  if (Number.isNaN(d.getTime())) return null;
  const y = d.getUTCFullYear(), m = d.getUTCMonth() + 1;
  const start = m >= 8 ? y : y - 1;
  return `${start}-${String(start + 1).slice(2)}`;
}
const labelYear = (label) => Number(String(label).slice(0, 4));
const nextLabel = (label) => { const y = labelYear(label) + 1; return `${y}-${String(y + 1).slice(2)}`; };

function seasonType(s) {
  if (String(s.playoff) === "1") return "playoff";
  if (String(s.career) === "1") return "regular";
  return "preseason";
}

const n = (v) => Number(v) || 0;

/** A pwhl_player_stats doc (feed statviewtype row) → one normalized line. */
function lineFromStats(d, season) {
  const isGoalie = d.goals_against !== undefined || d.saves !== undefined || posFamily(d.position) === "G";
  return {
    playerId: String(d.player_id), seasonId: String(season.id), label: season.label, type: season.type,
    name: d.name || `${d.first_name || ""} ${d.last_name || ""}`.trim(), birthdate: d.birthdate || null,
    position: isGoalie ? "G" : posFamily(d.position), teamId: d.team_id ? String(d.team_id) : null,
    gp: n(d.games_played),
    g: n(d.goals), a: n(d.assists), plusMinus: n(d.plus_minus),
    ppg: n(d.power_play_goals), ppa: n(d.power_play_assists), ppp: n(d.power_play_points) || n(d.power_play_goals) + n(d.power_play_assists),
    shg: n(d.short_handed_goals), sha: n(d.short_handed_assists), shp: n(d.short_handed_points) || n(d.short_handed_goals) + n(d.short_handed_assists),
    pim: n(d.penalty_minutes), sog: n(d.shots), blocks: n(d.shots_blocked_by_player), hits: n(d.hits), toi: n(d.ice_time),
    wins: n(d.wins), losses: n(d.losses), otl: n(d.ot_losses), ga: n(d.goals_against), saves: n(d.saves), shutouts: n(d.shutouts),
  };
}

function loadDrafts(dir = path.join(DATA_DIR, "drafts")) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(f => /^\d{4}\.json$/.test(f)).sort()
    .map(f => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")));
}

/**
 * Hand-entered tournament files (IIHF blocks automated access): functions/data/worlds/*.json
 *   { "season": "2024-25", "games": "2025 Women's Worlds", "credit": "IIHF", "rows": [
 *       { "name", "team", "position", "gp", "g", "a", "pim", "sog", "plusMinus", "saves", "shotsAgainst" } ] }
 */
function loadWorlds(dir = path.join(DATA_DIR, "worlds")) {
  if (!fs.existsSync(dir)) return [];
  const { normName } = require("../external/names");
  const out = [];
  for (const f of fs.readdirSync(dir).filter(x => x.endsWith(".json"))) {
    const file = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
    for (const r of file.rows || []) {
      const fam = posFamily(r.position);
      out.push({
        source: "worlds", league: "Worlds", season: file.season, games: file.games, team: r.team || "", name: r.name,
        normName: normName(r.name), position: fam, rawPosition: r.position || "", class: "", sourcePlayerId: null,
        gp: n(r.gp), g: n(r.g), a: n(r.a), pim: n(r.pim), sog: n(r.sog), plusMinus: n(r.plusMinus), ppg: 0, shg: 0, blocks: 0,
        ...(fam === "G" ? { saves: n(r.saves), shotsAgainst: n(r.shotsAgainst), ga: n(r.shotsAgainst) - n(r.saves) } : {}),
      });
    }
  }
  return out;
}

function loadOverrides(file = path.join(DATA_DIR, "playerLinks.json")) {
  if (!fs.existsSync(file)) return {};
  const all = JSON.parse(fs.readFileSync(file, "utf8"));
  return Object.fromEntries(Object.entries(all).filter(([k]) => !k.startsWith("_")));
}

/**
 * @returns {Promise<{target, seasons, lines, pool, bios, rows, drafts, overrides}>}
 *   target: {id, label, start}; lines: every PWHL season line (all seasons — callers filter by label);
 *   pool: the target season's players; bios: one per player seen in the pool or any line.
 */
async function loadProjectionInputs(db, targetSeasonId) {
  const seasonDocs = (await db.collection("pwhl_seasons").get()).docs.map(d => ({ id: d.id, ...d.data() }));
  const seasons = seasonDocs.filter(s => s.start_date).map(s => ({ id: String(s.id), label: labelOf(s.start_date), type: seasonType(s), start: s.start_date, name: s.season_name || "" }));
  const target = seasons.find(s => s.id === String(targetSeasonId));
  if (!target) throw new Error(`Season ${targetSeasonId} not found or has no start_date.`);
  const byId = new Map(seasons.map(s => [s.id, s]));

  const lines = [];
  for (const d of (await db.collection("pwhl_player_stats").get()).docs) {
    const x = d.data();
    const season = byId.get(String(x.season_id));
    if (season && x.player_id) lines.push(lineFromStats(x, season));
  }

  const poolRes = await loadSeasonPlayerPool(db, target.id);
  const pool = [];
  const seen = new Set();
  for (const doc of poolRes.docs) {
    const p = doc.data();
    const pid = String(p.player_id || p.id || doc.id.split("_")[1] || doc.id);
    if (seen.has(pid)) continue;
    seen.add(pid);
    pool.push({
      playerId: pid,
      name: p.name || `${p.first_name || ""} ${p.last_name || ""}`.trim() || "Unknown Player",
      position: posFamily(p.position || p.pos),
      birthdate: p.birthdate || p.rawbirthdate || null,
      teamId: String(p.team_id || p.current_team_id || p.latest_team_id || "FA"),
      universeSource: p.universe?.source || null,
    });
  }

  const bios = buildBios(pool, lines);
  const rows = [...(await db.collection("external_player_seasons").get()).docs.map(d => d.data()), ...loadWorlds()];
  return { target, seasons, lines, pool, poolSeasonId: poolRes.seasonId, bios, rows, drafts: loadDrafts(), overrides: loadOverrides() };
}

/** One bio per player id: name, birthdate, position, and the label of her first PWHL regular season. */
function buildBios(pool, lines) {
  const bios = new Map();
  for (const p of pool) bios.set(p.playerId, { playerId: p.playerId, name: p.name, birthdate: p.birthdate, position: p.position, firstPwhlLabel: null });
  for (const l of lines) {
    if (!bios.has(l.playerId)) bios.set(l.playerId, { playerId: l.playerId, name: l.name, birthdate: l.birthdate, position: l.position, firstPwhlLabel: null });
    const b = bios.get(l.playerId);
    if (!b.birthdate && l.birthdate) b.birthdate = l.birthdate;
    if (l.type === "regular" && l.gp > 0 && (!b.firstPwhlLabel || l.label < b.firstPwhlLabel)) b.firstPwhlLabel = l.label;
  }
  return [...bios.values()];
}

module.exports = { loadProjectionInputs, buildBios, lineFromStats, labelOf, labelYear, nextLabel, seasonType, loadDrafts, loadOverrides, loadWorlds };
