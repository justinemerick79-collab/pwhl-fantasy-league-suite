/**
 * PWHL data sync, server side. Used by the nightly syncDailyData job and by the
 * admin "Sync" button (runDataSync callable), so there is one sync, and it works on
 * the deployed site. (The old browser sync could only reach the feed through the Vite
 * dev-server proxy.)
 *
 * Per season: teams → rosters (pwhl_players) → schedule (pwhl_games) → season document
 * and week map → missing game summaries → player stats. Document shapes match the
 * browser sync it replaces (src/services/pwhlService.js).
 */
const { Timestamp } = require("firebase-admin/firestore");
const { fetchFromApi, fetchGameSummary } = require("./hockeytech");
const { buildSeasonWeeks } = require("./seasonWeeks");
const { buildSeasonUniverse, fetchSeasonRosters, isRegularSeason } = require("./playerUniverse");
const { refreshTeamLogos } = require("./pwhlTeamLogos");
const { refreshSeasonSchedules } = require("./schedule");

const SEASON_LOOKBACK_YEARS = 2;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function commitInChunks(db, writes) {
  for (let i = 0; i < writes.length; i += 450) {
    const batch = db.batch();
    for (const [ref, data] of writes.slice(i, i + 450)) batch.set(ref, data, { merge: true });
    await batch.commit();
  }
}

/**
 * Which feed seasons to sync.
 * @param {'recent'|'all'|string} target  'recent' = seasons starting within the last
 *   SEASON_LOOKBACK_YEARS (from 1 January), 'all', or one season id.
 */
function selectSeasons(seasons, target, nowMs = Date.now()) {
  if (target === "all") return seasons.filter(s => s.season_id);
  if (target && target !== "recent") return seasons.filter(s => String(s.season_id) === String(target));
  const now = new Date(nowMs);
  const windowStart = new Date(now.getFullYear() - SEASON_LOOKBACK_YEARS, 0, 1);
  const recentYears = [];
  for (let i = SEASON_LOOKBACK_YEARS + 1; i >= -1; i--) recentYears.push(String(now.getFullYear() - i));
  return seasons.filter(s => {
    if (!s.season_id) return false;
    const start = s.start_date ? new Date(s.start_date) : null;
    if (start && !Number.isNaN(start.getTime())) return start >= windowStart;
    return recentYears.some(y => (s.season_name || "").includes(y));
  });
}

/**
 * Sync one season.
 * @param {{log: Function, maxSummaries: number}} opts
 * @returns {Promise<{summariesLeft: number}>}
 */
async function syncSeason(db, season, { log, maxSummaries, api = fetchFromApi, feedSeasons = [], sleepMs = 150, drafts = null, logoMaker = undefined }) {
  const sId = String(season.season_id);
  log(`Season ${season.season_name || sId}:`);

  // Teams and rosters
  const { teams, rosters } = await fetchSeasonRosters(api, sId, sleepMs);
  await commitInChunks(db, teams.filter(t => t.id).map(t => [db.collection("pwhl_teams").doc(`${sId}_${t.id}`), { ...t, season_id: sId }]));
  log(`  ${teams.length} teams, ${rosters.size} rostered players`);
  // Small logo copies for the screens (functions/pwhlTeamLogos.js). Never fails the sync.
  await refreshTeamLogos(db, sId, teams, { log, ...(logoMaker ? { maker: logoMaker } : {}) });

  // Schedule
  const games = (await api({ feed: "modulekit", view: "schedule", season_id: sId }))?.SiteKit?.Schedule || [];
  await commitInChunks(db, games.filter(g => g.game_id).map(g => [db.collection("pwhl_games").doc(String(g.game_id)), g]));

  // Players. A regular season gets its full universe (functions/playerUniverse.js):
  // its rosters + the paired preseason + box-score, retained and fantasy-rostered
  // players. Other seasons store their rosters as they come.
  if (isRegularSeason(season)) {
    await buildSeasonUniverse(db, season, feedSeasons, { api, log, regular: rosters, games, sleepMs, drafts });
  } else {
    await commitInChunks(db, [...rosters].map(([pid, r]) => [db.collection("pwhl_players").doc(`${sId}_${pid}`), { ...r.row, player_id: pid, current_team_id: r.teamId, season_id: sId }]));
  }
  // Changes the season file's URL (functions/seasonBundle.js), so the CDN serves this sync's data at once.
  const seasonUpdate = { ...season, dataVersion: Date.now() };
  if (games.length > 0 && season.start_date && season.end_date) {
    seasonUpdate.weeks = buildSeasonWeeks(season.start_date, season.end_date, games);
    seasonUpdate.weeksUpdatedAt = Timestamp.now();
    const placed = seasonUpdate.weeks.reduce((n, w) => n + w.gameCount, 0);
    log(`  ${games.length} games; week map ${seasonUpdate.weeks.length} weeks, ${placed}/${games.length} games placed`);
  } else {
    log(`  ${games.length} games; week map not rebuilt (an empty schedule never replaces an existing one)`);
  }
  await db.collection("pwhl_seasons").doc(sId).set(seasonUpdate, { merge: true });

  // Leagues of this season that have not played yet follow the new week map (schedule.js#refreshSeasonSchedules).
  let rebuiltLeagues = [];
  if (seasonUpdate.weeks && isRegularSeason(season)) {
    try {
      const r = await refreshSeasonSchedules(db, sId, { log: (m) => log(`  ${m}`) });
      rebuiltLeagues = r.rebuilt;
      if (r.rebuilt.length || r.frozen.length) log(`  league schedules: ${r.rebuilt.length} rebuilt, ${r.frozen.length} kept (already settled), ${r.unchanged} unchanged`);
    } catch (err) {
      log(`  league schedule refresh failed: ${err.message || err}`);
    }
  }

  // Game summaries: completed games with no usable stored summary. Each write
  // fires the season-totals rebuild (onGameSummaryWritten), so cap per run.
  const finished = games.filter(g => String(g.status) === "4" && g.game_id).map(g => String(g.game_id));
  const missing = [];
  for (let i = 0; i < finished.length; i += 100) {
    const snaps = await db.getAll(...finished.slice(i, i + 100).map(id => db.collection("pwhl_game_summaries").doc(id)));
    snaps.forEach((s, j) => { if (!s.exists || !s.data().home_team_lineup) missing.push(finished[i + j]); });
  }
  let fetched = 0;
  for (const id of missing.slice(0, maxSummaries)) {
    try {
      if (sleepMs) await sleep(sleepMs);
      const summary = api === fetchFromApi ? await fetchGameSummary(id) : (await api({ feed: "gc", tab: "gamesummary", game_id: id, site_id: "0", lang: "en" }))?.GC?.Gamesummary;
      if (!summary) continue;
      await db.collection("pwhl_game_summaries").doc(id).set({ ...summary, season_id: sId, game_id: id }, { merge: true });
      fetched++;
    } catch (err) {
      log(`  summary ${id} failed: ${err.message || err}`);
    }
  }
  const summariesLeft = Math.max(0, missing.length - fetched);
  log(`  game summaries: ${fetched} downloaded${summariesLeft ? `, ${summariesLeft} still missing (run the sync again)` : ", all complete"}`);

  // Player stats
  const skaters = (await api({ feed: "modulekit", view: "statviewtype", type: "topscorers", season_id: sId, first: 0, limit: 500 }))?.SiteKit?.Statviewtype || [];
  const goalies = (await api({ feed: "modulekit", view: "statviewtype", type: "topgoalies", season_id: sId, first: 0, limit: 100 }))?.SiteKit?.Statviewtype || [];
  const stats = [...skaters, ...goalies].filter(s => s.player_id);
  await commitInChunks(db, stats.map(s => [db.collection("pwhl_player_stats").doc(`${sId}_${s.player_id}`), { ...s, season_id: sId }]));
  log(`  ${stats.length} player stat lines`);
  return { summariesLeft, rebuiltLeagues };
}

/**
 * Season documents the feed no longer lists (e.g. "2027 Playoffs", written by the old browser sync
 * from a hard-coded list) are removed, with their projections — but only when nothing uses them:
 * no games, no players and no fantasy league. A season with data is kept and logged.
 */
async function removeSeasonsNotInFeed(db, feedSeasons, log) {
  const feedIds = new Set(feedSeasons.map(s => String(s.season_id)).filter(Boolean));
  if (!feedIds.size) return []; // feed down or empty: never delete on no information
  const removed = [];
  for (const doc of (await db.collection("pwhl_seasons").get()).docs) {
    if (feedIds.has(doc.id)) continue;
    const ids = [doc.id, Number(doc.id)].filter(v => v === v); // NaN-safe
    const used = async (col) => !(await db.collection(col).where("season_id", "in", ids).limit(1).get()).empty;
    if (await used("pwhl_games") || await used("pwhl_players") || await used("fantasy_leagues")) {
      log(`Season ${doc.id} (${doc.data().season_name || "?"}) is not in the feed but has data — kept`);
      continue;
    }
    await db.recursiveDelete(db.collection("pwhl_projections").doc(doc.id));
    await db.collection("pwhl_projection_models").doc(doc.id).delete();
    await doc.ref.delete();
    removed.push(doc.id);
    log(`Season ${doc.id} (${doc.data().season_name || "?"}) is not in the feed and unused — removed`);
  }
  return removed;
}

/**
 * @param {{target?: 'recent'|'all'|string, maxSummaries?: number, log?: Function}} [opts]
 * @returns {Promise<{seasons: string[], summariesLeft: number, removedSeasons: string[],
 *   rebuiltLeagues: Array<{leagueId: string, firstStart: string}>}>}  rebuiltLeagues: schedules rebuilt for a new week map
 */
async function runSync(db, { target = "recent", maxSummaries = 40, log = console.log, api = fetchFromApi, sleepMs = 150, drafts = null, logoMaker = undefined } = {}) {
  const feedSeasons = (await api({ feed: "modulekit", view: "seasons" }))?.SiteKit?.Seasons || [];
  const seasons = selectSeasons(feedSeasons, target);
  log(`Syncing ${seasons.length} season(s): ${seasons.map(s => s.season_name || s.season_id).join(", ") || "none"}`);
  let summariesLeft = 0;
  const rebuiltLeagues = [];
  for (const season of seasons) {
    try {
      const r = await syncSeason(db, season, { log, maxSummaries, api, feedSeasons, sleepMs, drafts, logoMaker }); // the cap applies per season
      summariesLeft += r.summariesLeft;
      rebuiltLeagues.push(...(r.rebuiltLeagues || []));
    } catch (err) {
      log(`  Season ${season.season_id} failed: ${err.message || err}`);
    }
  }
  let removedSeasons = [];
  try { removedSeasons = await removeSeasonsNotInFeed(db, feedSeasons, log); } catch (err) { log(`Season clean-up failed: ${err.message || err}`); }
  return { seasons: seasons.map(s => String(s.season_id)), summariesLeft, removedSeasons, rebuiltLeagues };
}

module.exports = { runSync, selectSeasons, syncSeason, removeSeasonsNotInFeed };
