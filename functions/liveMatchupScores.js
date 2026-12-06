/**
 * Live matchup scores for Home's league cards (CEO, 2026-12-02, Home plan step 3).
 *
 * When daily_game_stats/{date} changes (live poll, official switch, nightly rebuild), every in-season league's
 * matchups that the day belongs to get
 *
 *     liveScore: { home, away, through: "YYYY-MM-DD", updatedAt }
 *
 * Scores come from dailyGameStats.calculateTeamWeekScore — the same function finalizeLeagueWeek settles with — so
 * the live number becomes the final number when the week settles (homeScore/awayScore, status 'completed').
 * A card then listens to one matchup document instead of recomputing a week of lineups in the browser.
 *
 * Rules:
 *  - Days counted: the matchup's week start (`roundStart` for a two-week matchup period or a multi-week playoff
 *    round) through the later of the league's "today" (getSystemDate, Pacific day) and the day that changed, never
 *    past the end of the week the matchup is stored under (its last week).
 *  - Points per day are read once per run and shared by every league (league override `leaguePoints[id]`, else
 *    `playerPoints`, as readDailyPoints and the browser do). A day without a daily_game_stats doc counts 0 here;
 *    readDailyPoints' "calculate on the fly" fallback reads every pwhl_games doc and must not run every 5 minutes.
 *    Settlement still uses the fallback, so a day whose snapshot is missing can differ until the week settles.
 *  - Completed matchups are never touched. A score that has not changed is not rewritten.
 */
const { Timestamp } = require("firebase-admin/firestore");
const { pacificDateStr, pacificMidnightMs, addDays } = require("./dates");

const IN_SEASON = ["active", "active_full"];

/** "YYYY-MM-DD" Pacific day of an ISO / ms week boundary. */
const dayOf = (value) => pacificDateStr(typeof value === "number" ? value : Date.parse(value));

/** The season week whose Pacific days contain `dateStr`, or null. */
function weekContaining(weeks, dateStr) {
  return (weeks || []).find(w => dayOf(w.start) <= dateStr && dateStr <= dayOf(w.end)) || null;
}

/** { playerId: points } for one league from a daily_game_stats doc (same rule as readDailyPoints). */
function pointsForLeague(dayDoc, leagueId) {
  if (!dayDoc) return {};
  if (dayDoc.leaguePoints && dayDoc.leaguePoints[leagueId]) return dayDoc.leaguePoints[leagueId];
  const out = {};
  for (const [pid, entry] of Object.entries(dayDoc.playerPoints || {})) {
    out[pid] = typeof entry === "object" ? entry.fantasyPoints || 0 : Number(entry) || 0;
  }
  return out;
}

/**
 * @param {FirebaseFirestore.Firestore} db
 * @param {string} dateStr                   the daily_game_stats doc that changed
 * @param {object} deps
 * @param {Function} deps.calculateTeamWeekScore
 * @param {Function} deps.getSystemDate      (leagueId) → ms
 * @param {string[]} [deps.leagueIds]        limit to these leagues (tests)
 * @returns {Promise<{leagues: number, written: number}>}
 */
async function updateLiveScoresForDate(db, dateStr, { calculateTeamWeekScore, getSystemDate, leagueIds = null }) {
  let leagueDocs;
  if (leagueIds) {
    leagueDocs = (await Promise.all(leagueIds.map(id => db.collection("fantasy_leagues").doc(id).get()))).filter(s => s.exists);
  } else {
    leagueDocs = (await db.collection("fantasy_leagues").where("status", "in", IN_SEASON).get()).docs;
  }

  const seasonWeeks = new Map(); // seasonId → weeks
  const positionCache = {};      // shared by every league in the run (lineup position check)
  const seasonCache = {};
  const dayDocs = new Map();     // dateStr → daily_game_stats data | null
  const readDay = async (d) => {
    if (!dayDocs.has(d)) {
      const snap = await db.collection("daily_game_stats").doc(d).get();
      dayDocs.set(d, snap.exists ? snap.data() : null);
    }
    return dayDocs.get(d);
  };

  let written = 0;
  let leagues = 0;
  for (const leagueSnap of leagueDocs) {
    const league = leagueSnap.data();
    const leagueId = leagueSnap.id;
    if (!IN_SEASON.includes(league.status) || league.season_id == null) continue;
    const seasonId = String(league.season_id);
    if (!seasonWeeks.has(seasonId)) {
      const s = await db.collection("pwhl_seasons").doc(seasonId).get();
      seasonWeeks.set(seasonId, s.exists ? s.data().weeks || [] : []);
    }
    const wk = weekContaining(seasonWeeks.get(seasonId), dateStr);
    if (!wk) continue;

    const matchupsRef = leagueSnap.ref.collection("matchups");
    const [byWeek, byRound] = await Promise.all([
      matchupsRef.where("week", "==", wk.week).get(),
      matchupsRef.where("roundWeeks", "array-contains", wk.week).get(),
    ]);
    const seen = new Set();
    const matchups = [...byWeek.docs, ...byRound.docs].filter(d => !seen.has(d.id) && seen.add(d.id))
      .filter(d => d.data().status !== "completed");
    if (matchups.length === 0) continue;
    leagues++;

    const today = pacificDateStr(await getSystemDate(leagueId));
    const weeks = seasonWeeks.get(seasonId);

    for (const mDoc of matchups) {
      const m = mDoc.data();
      // Last day to count: the later of the league's today and the changed day, capped at the end of the
      // matchup — the end of the week it is stored under, which for a two-week period (matchupPeriods.js) or a
      // multi-week playoff round is later than the changed day's week. Capping at the changed day's week made a
      // re-written early day (the 1 am official switch) shrink a running score.
      const ownWeek = weeks.find(w => Number(w.week) === Number(m.week)) || wk;
      const matchupEndDay = dayOf(ownWeek.end);
      let through = today > dateStr ? today : dateStr;
      if (through > matchupEndDay) through = matchupEndDay;
      const endDate = new Date(pacificMidnightMs(addDays(through, 1)) - 1);
      const startDay = m.roundStart ? dayOf(m.roundStart) : dayOf(wk.start);
      const startDate = new Date(pacificMidnightMs(startDay));
      // Points for each day in range, from the shared day docs (no per-league fallback reads).
      const dailyPointsCache = {};
      for (let d = startDay; d <= through; d = addDays(d, 1)) {
        dailyPointsCache[d] = pointsForLeague(await readDay(d), leagueId);
      }
      const lineupCache = {};
      const opts = { dailyPointsCache, lineupCache, positionCache, seasonCache };
      const [home, away] = await Promise.all([
        calculateTeamWeekScore(leagueId, m.homeTeamId, startDate, endDate, opts),
        calculateTeamWeekScore(leagueId, m.awayTeamId, startDate, endDate, opts),
      ]);
      const next = { home: home.totalScore, away: away.totalScore, through };
      const prev = m.liveScore || {};
      if (prev.home === next.home && prev.away === next.away && prev.through === next.through) continue;
      await mDoc.ref.update({ liveScore: { ...next, updatedAt: Timestamp.now() } });
      written++;
    }
  }
  return { leagues, written };
}

module.exports = { updateLiveScoresForDate, weekContaining, pointsForLeague };
