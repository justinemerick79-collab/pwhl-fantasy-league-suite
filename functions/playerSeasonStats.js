/**
 * Server-made season stats for the player card and the Players screen (mobile speed plan B1, 2026-12-05).
 *
 * Before, the browser downloaded every game and box score of the season to add up stats: about 7 MB at season end,
 * on every player card and every Players screen open. This module does that work on the server and writes:
 *
 *   pwhl_player_seasons/{S}_{playerId}  { season_id, player_id, games: [GameEntry…] }  — one per player, every game
 *   pwhl_season_stats/{S}               { season_id, skaters: {id: totals}, goalies: {id: totals}, gameCount }
 *
 * The player card reads the first (one small doc) and adds up the games up to its date, so simulation leagues work
 * too. The Players screen reads the second (one doc, same shape as the browser's fetchAggregatedStats).
 *
 * The stat rules are a copy of src/services/statsEngine.js#fetchAggregatedStats (skaters from the lineups, assists and
 * power-play / short-handed points from the scoring plays, goalies merged per game) and of
 * src/services/pwhlService.js#fetchPlayerGameHistory (the per-game line). Keep them in step:
 * test-player-season-stats.js runs the browser code and this code over the same box scores and compares.
 *
 * When: onGameSummaryWritten marks the season (`pwhl_seasons/{S}.statsDirtyAt`); seasonStatsScheduled rebuilds marked
 * seasons every 10 minutes. The admin callable rebuildSeasonStats rebuilds one season at once.
 */
const { FieldValue } = require("firebase-admin/firestore");

const int = (v) => parseInt(v || 0, 10) || 0;

function goalieSeconds(g) {
  let s = parseInt(g.seconds || g.secs || 0, 10) || 0;
  if (!s && typeof g.secs_mmss === "string" && g.secs_mmss.includes(":")) {
    const [m, sec] = g.secs_mmss.split(":").map(Number);
    s = m * 60 + sec;
  }
  return s;
}

/**
 * One box score → each player's line for that game.
 * @returns {{ skaters: Map<string,{side,line}>, goalies: Map<string,{side,line}> }}
 */
function gameLines(summary) {
  const assists = {};
  const goalTypes = {};
  for (const goal of Array.isArray(summary.goals) ? summary.goals : []) {
    const isPP = goal.power_play === "1" || goal.power_play === 1;
    const isSH = goal.short_handed === "1" || goal.short_handed === 1;
    const scorer = goal.goal_scorer?.player_id;
    if (scorer) {
      const g = (goalTypes[String(scorer)] ||= { pp: 0, sh: 0 });
      if (isPP) g.pp++;
      if (isSH) g.sh++;
    }
    for (const a of [goal.assist1_player, goal.assist2_player]) {
      if (!a?.player_id) continue;
      const o = (assists[String(a.player_id)] ||= { a: 0, pp: 0, sh: 0 });
      o.a++;
      if (isPP) o.pp++;
      if (isSH) o.sh++;
    }
  }

  const skaters = new Map();
  const addSkaters = (players, side) => {
    if (!Array.isArray(players)) return;
    for (const p of players) {
      if (!p.player_id) continue;
      const id = String(p.player_id);
      const a = assists[id] || { a: 0, pp: 0, sh: 0 };
      const g = goalTypes[id] || { pp: 0, sh: 0 };
      const pm = p.plusminus;
      skaters.set(id, {
        side,
        line: {
          goals: int(p.goals),
          assists: a.a,
          powerPlayGoals: g.pp,
          powerPlayAssists: a.pp,
          shortHandedGoals: g.sh,
          shortHandedAssists: a.sh,
          pim: int(p.pim),
          plusMinus: pm !== undefined && pm !== null && pm !== "" ? (parseInt(pm, 10) || 0) : 0,
          shotsOnGoal: int(p.shots_on || p.shots),
          blockedShots: int(p.shots_blocked_by_player || p.shots_blocked),
          hits: int(p.hits),
        },
      });
    }
  };
  addSkaters(summary.home_team_lineup?.players, "home");
  addSkaters(summary.visitor_team_lineup?.players, "visitor");

  const goalies = new Map();
  const addGoalies = (list, side) => {
    if (!Array.isArray(list)) return;
    const merged = {};
    for (const g of list) {
      if (!g.player_id) continue;
      const id = String(g.player_id);
      const secs = goalieSeconds(g);
      const m = merged[id];
      if (!m) {
        merged[id] = {
          saves: int(g.saves), goalsAgainst: int(g.goals_against), wins: int(g.win), losses: int(g.loss),
          overtimeLosses: int(g.ot_loss), shutouts: int(g.shutout), timeOnIce: secs,
        };
      } else {
        m.saves += int(g.saves);
        m.goalsAgainst += int(g.goals_against);
        m.wins = Math.max(m.wins, int(g.win));
        m.losses = Math.max(m.losses, int(g.loss));
        m.overtimeLosses = Math.max(m.overtimeLosses, int(g.ot_loss));
        m.shutouts = Math.max(m.shutouts, int(g.shutout));
        m.timeOnIce += secs;
      }
    }
    for (const [id, line] of Object.entries(merged)) {
      // Played: at least 1 second, or a save, or a goal against (the browser's rule).
      if (line.timeOnIce > 0 || line.saves > 0 || line.goalsAgainst > 0) goalies.set(id, { side, line });
    }
  };
  addGoalies(summary.goalies?.home, "home");
  addGoalies(summary.goalies?.visitor, "visitor");

  return { skaters, goalies };
}

const emptySkater = () => ({
  gamesPlayed: 0, goals: 0, assists: 0,
  powerPlayGoals: 0, powerPlayAssists: 0, powerPlayPoints: 0,
  shortHandedGoals: 0, shortHandedAssists: 0, shortHandedPoints: 0,
  pim: 0, plusMinus: 0, shotsOnGoal: 0, blockedShots: 0, hits: 0,
  timeOnIce: 0, averageTimeOnIce: 0,
});
const emptyGoalie = () => ({
  gamesPlayed: 0, wins: 0, losses: 0, overtimeLosses: 0,
  shotsSaved: 0, goalsAgainst: 0, shutouts: 0,
  timeOnIce: 0, averageTimeOnIce: 0,
});

/** Adds one game's skater line to season totals (statsEngine's field names). */
function addSkaterLine(t, l) {
  t.gamesPlayed += 1;
  t.goals += l.goals;
  t.assists += l.assists;
  t.powerPlayGoals += l.powerPlayGoals;
  t.powerPlayAssists += l.powerPlayAssists;
  t.shortHandedGoals += l.shortHandedGoals;
  t.shortHandedAssists += l.shortHandedAssists;
  t.pim += l.pim;
  t.plusMinus += l.plusMinus;
  t.shotsOnGoal += l.shotsOnGoal;
  t.blockedShots += l.blockedShots;
  t.hits += l.hits;
  t.powerPlayPoints = t.powerPlayGoals + t.powerPlayAssists;
  t.shortHandedPoints = t.shortHandedGoals + t.shortHandedAssists;
}
function addGoalieLine(t, l) {
  t.gamesPlayed += 1;
  t.shotsSaved += l.saves;
  t.goalsAgainst += l.goalsAgainst;
  t.wins += l.wins;
  t.losses += l.losses;
  t.overtimeLosses += l.overtimeLosses;
  t.shutouts += l.shutouts;
  t.timeOnIce += l.timeOnIce;
}
function finishAverages(t) {
  t.averageTimeOnIce = t.gamesPlayed > 0 ? Math.round(t.timeOnIce / t.gamesPlayed) : 0;
}

/**
 * Pure: games + box scores → { players: Map<id, GameEntry[]>, skaters, goalies, gameCount }.
 * A box score counts when its game is in `games` with a date and the box score lists players (an unplayed game's has none).
 * GameEntry: { gameId, date, dateWithDay, home, own, opp, ownGoals, oppGoals, otOrSo, skater?, goalie? }
 */
function buildFromSummaries(games, summaries) {
  const gameById = new Map(games.map(g => [String(g.game_id ?? g.id), g]));
  const players = new Map();
  const skaters = {};
  const goalies = {};
  let gameCount = 0;

  const entryFor = (id, game, side) => {
    const list = players.get(id) || [];
    if (!players.has(id)) players.set(id, list);
    let e = list.find(x => x.gameId === String(game.game_id ?? game.id));
    if (!e) {
      const home = side === "home";
      e = {
        gameId: String(game.game_id ?? game.id),
        date: String(game.date_played || game.date).slice(0, 10),
        dateWithDay: game.date_with_day || game.date_played || null,
        home,
        own: (home ? game.home_team_code : game.visiting_team_code) || null,
        opp: (home ? game.visiting_team_code : game.home_team_code) || null,
        ownGoals: parseInt(home ? game.home_goal_count : game.visiting_goal_count, 10),
        oppGoals: parseInt(home ? game.visiting_goal_count : game.home_goal_count, 10),
        otOrSo: game.overtime === "1" || game.shootout === "1",
      };
      if (Number.isNaN(e.ownGoals)) e.ownGoals = null;
      if (Number.isNaN(e.oppGoals)) e.oppGoals = null;
      list.push(e);
    }
    return e;
  };

  for (const summary of summaries) {
    const game = gameById.get(String(summary.id ?? summary.game_id));
    if (!game || !(game.date_played || game.date)) continue;
    const { skaters: sk, goalies: gk } = gameLines(summary);
    // An unplayed game's box score has no players (production holds one for every scheduled game, left by the old
    // browser sync): it adds nothing, and must not count as a game.
    if (sk.size === 0 && gk.size === 0) continue;
    gameCount++;
    for (const [id, { side, line }] of sk) {
      entryFor(id, game, side).skater = line;
      addSkaterLine((skaters[id] ||= emptySkater()), line);
    }
    for (const [id, { side, line }] of gk) {
      entryFor(id, game, side).goalie = line;
      addGoalieLine((goalies[id] ||= emptyGoalie()), line);
    }
  }
  Object.values(skaters).forEach(finishAverages);
  Object.values(goalies).forEach(finishAverages);
  for (const list of players.values()) list.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return { players, skaters, goalies, gameCount };
}

/** Reads the season's games and box scores, writes both collections, removes players with no game left. */
async function rebuildSeasonStats(db, seasonId, { log = console.log } = {}) {
  const S = String(seasonId);
  const seasonValues = [S, Number(S)];
  const [gamesSnap, summariesSnap] = await Promise.all([
    db.collection("pwhl_games").where("season_id", "in", seasonValues).get(),
    db.collection("pwhl_game_summaries").where("season_id", "in", seasonValues).get(),
  ]);
  const games = gamesSnap.docs.map(d => ({ id: d.id, ...d.data() }));
  const summaries = summariesSnap.docs.map(d => ({ id: d.id, ...d.data() }));
  const built = buildFromSummaries(games, summaries);

  const writer = db.bulkWriter();
  const coll = db.collection("pwhl_player_seasons");
  for (const [id, list] of built.players) {
    writer.set(coll.doc(`${S}_${id}`), { season_id: S, player_id: id, games: list, updatedAt: FieldValue.serverTimestamp() });
  }
  const existing = await coll.where("season_id", "==", S).select().get();
  let removed = 0;
  for (const d of existing.docs) {
    if (!built.players.has(d.id.slice(S.length + 1))) { writer.delete(d.ref); removed++; }
  }
  writer.set(db.collection("pwhl_season_stats").doc(S), {
    season_id: S, skaters: built.skaters, goalies: built.goalies, gameCount: built.gameCount,
    updatedAt: FieldValue.serverTimestamp(),
  });
  await writer.close();
  log(`[SeasonStats] season ${S}: ${built.gameCount} games, ${built.players.size} players, ${removed} removed`);
  return { seasonId: S, games: built.gameCount, players: built.players.size, removed };
}

/** Marks a season for the next scheduled rebuild (called by onGameSummaryWritten). */
async function markSeasonStatsDirty(db, seasonId) {
  await db.collection("pwhl_seasons").doc(String(seasonId)).set({ statsDirtyAt: FieldValue.serverTimestamp() }, { merge: true });
}

/** Rebuilds every season marked since its last build. */
async function rebuildDirtySeasons(db, { log = console.log } = {}) {
  const snap = await db.collection("pwhl_seasons").where("statsDirtyAt", "!=", null).get();
  const results = [];
  for (const d of snap.docs) {
    const { statsDirtyAt, statsBuiltAt } = d.data();
    if (statsBuiltAt && statsBuiltAt.toMillis() >= statsDirtyAt.toMillis()) continue;
    // Stamp the start: a box score written during the rebuild marks the season again and is picked up next run.
    const startedAt = new Date();
    results.push(await rebuildSeasonStats(db, d.id, { log }));
    await d.ref.set({ statsBuiltAt: startedAt }, { merge: true });
  }
  return results;
}

module.exports = { gameLines, buildFromSummaries, rebuildSeasonStats, markSeasonStatsDirty, rebuildDirtySeasons };
