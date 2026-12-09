const { onSchedule } = require("firebase-functions/v2/scheduler");
const { onCall, onRequest, HttpsError } = require("firebase-functions/v2/https");
const { onDocumentWritten } = require("firebase-functions/v2/firestore");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");
const { Timestamp } = require("firebase-admin/firestore");
const { getSystemDate } = require("./utils");
const { snapshotDailyGameStats, calculateTeamWeekScore, getLocalDateStr: getDateStr } = require("./dailyGameStats");
const { liveGamePoller } = require("./livePoller");
const { generateLeagueSchedule } = require("./schedule");
const { processLeagueTransactions, processLeagueTrades } = require("./transactions");
const { afterWeekSettled, playoffWinner } = require("./playoffs");
const { planGameDay, reconcileRecentGames, ensureWeekOfficial, snapshotLiveDay, SETTLE_VALVE_HOURS } = require("./liveStats");
const { pacificDateStr, addDays } = require("./dates");
const { runSync } = require("./dataSync");
const { resolveLeagueSeasonId } = require("./leagueSeason");
const { loadDraftPool, chooseFromPool } = require("./draftPool");
const { TIER_NAMES } = require("./draftChoice");
const { runProjections } = require("./projections/run");
const { runExternalSync } = require("./external/sync");
const { createLeagueForUser, joinLeagueForUser, deleteLeagueForUser, requireSignedIn } = require("./leagueMembership");
const rosterActions = require("./rosterActions");

// Re-export the live poller
exports.liveGamePoller = liveGamePoller;

initializeApp();
const db = getFirestore();

/**
 * League create / join (functions/leagueMembership.js). Server-side because
 * firestore.rules lets only members read a league, so a non-member cannot find
 * one by invite code from the browser. Any signed-in user may call them.
 */
exports.createLeague = onCall({ region: "us-central1" }, async (request) => {
  const uid = requireSignedIn(request);
  return createLeagueForUser(db, uid, request.data || {});
});
exports.joinLeague = onCall({ region: "us-central1" }, async (request) => {
  const uid = requireSignedIn(request);
  return joinLeagueForUser(db, uid, request.data || {});
});
/** Deletes a league and all its subcollections. Commissioner or admin only (checked inside). */
exports.deleteLeague = onCall({ region: "us-central1", timeoutSeconds: 300 }, async (request) => {
  requireSignedIn(request);
  return deleteLeagueForUser(db, request.auth, request.data || {}, {
    isAdmin: (auth) => rosterActions.isAdminUid(db, auth),
  });
});

/** League manager tools (functions/leagueManager.js): team slots, removing a team, playoff size. */
const leagueManager = require("./leagueManager");
for (const name of ["setLeagueTeamCount", "removeLeagueTeam", "setPlayoffTeams"]) {
  exports[name] = onCall({ region: "us-central1" }, async (request) => {
    requireSignedIn(request);
    return leagueManager[name](db, request.auth, request.data || {}, {
      isAdmin: (auth) => rosterActions.isAdminUid(db, auth),
    });
  });
}

/**
 * Roster-changing actions (functions/rosterActions.js): draft picks, auto-draft,
 * add/drop, waiver claims, trades, active/bench moves. Server-only so that
 * firestore.rules can keep rosters, draft, waiver and trade documents read-only
 * for the browser. Callable names match the leagueService functions.
 */
for (const [name, fn] of Object.entries({
  submitDraftPick: rosterActions.submitDraftPick,
  toggleAutoDraftStatus: rosterActions.toggleAutoDraft,
  submitAddDrop: rosterActions.submitAddDrop,
  submitWaiverClaim: rosterActions.submitWaiverClaim,
  cancelWaiverClaim: rosterActions.cancelWaiverClaim,
  submitTradeProposal: rosterActions.submitTradeProposal,
  respondToTrade: rosterActions.respondToTrade,
  vetoTrade: rosterActions.vetoTrade,
  cancelTradeProposal: rosterActions.cancelTradeProposal,
  moveRosterPlayer: rosterActions.moveRosterPlayer,
})) {
  exports[name] = onCall({ region: "us-central1" }, async (request) => {
    requireSignedIn(request);
    return fn(db, request.auth, request.data || {});
  });
}

/**
 * Draft room (functions/draftRoom.js): any member starts a draft whose time has passed.
 */
// Daily lineup saves (functions/lineups.js). CEO 2026-12-04: one small instance kept warm, so a manager's move never
// waits for a cold start. Estimate: about US$2.70 a month idle (one-sixth vCPU, 256 MiB). A CPU under 1 serves one
// request at a time; extra saves at the same moment start extra instances (those can be cold).
const lineups = require("./lineups");
exports.saveLineup = onCall(
  { region: "us-central1", minInstances: 1, cpu: "gcf_gen1", memory: "256MiB", concurrency: 1, timeoutSeconds: 30 },
  async (request) => {
    requireSignedIn(request);
    return lineups.saveLineup(db, request.auth, request.data || {});
  }
);

// Season reference file for the CDN (functions/seasonBundle.js): /bundles/season/<id> via the Hosting rewrite.
const seasonBundle = require("./seasonBundle");
exports.seasonBundle = onRequest({ region: "us-central1", memory: "512MiB", timeoutSeconds: 60 }, (req, res) =>
  seasonBundle.handleSeasonBundle(db, req, res));

// Browser error reports (issue #19, functions/clientErrors.js): /api/client-error via the Hosting rewrite.
// Open to signed-out visitors; small, capped, and written only to Cloud Logging / Error Reporting.
const clientErrors = require("./clientErrors");
const functionsLogger = require("firebase-functions/logger");
exports.reportClientError = onRequest({ region: "us-central1", memory: "256MiB", maxInstances: 3, timeoutSeconds: 10 },
  (req, res) => { clientErrors.handleClientError(req, res, { logger: functionsLogger }); });

const draftRoom = require("./draftRoom");
exports.startDueDraft = onCall({ region: "us-central1" }, async (request) => {
  requireSignedIn(request);
  return draftRoom.startDueDraft(db, request.auth, request.data || {}, {
    loadLeagueForMember: rosterActions.loadLeagueForMember,
    leagueNow: rosterActions.leagueNow,
  });
});

/**
 * Team logos (functions/teamLogos.js): upload a logo or import one from a web link (both re-encoded and checked by
 * SafeSearch before our own copy is stored; never a hot link), and delete a team's previous logo file when it changes or the team is deleted.
 */
const teamLogos = require("./teamLogos");
exports.importTeamLogo = onCall({ region: "us-central1", memory: "512MiB", timeoutSeconds: 30 }, async (request) => {
  requireSignedIn(request);
  return teamLogos.importTeamLogo(db, request.auth, request.data || {}, { isAdmin: (auth) => rosterActions.isAdminUid(db, auth) });
});
exports.uploadTeamLogo = onCall({ region: "us-central1", memory: "512MiB", timeoutSeconds: 30 }, async (request) => {
  requireSignedIn(request);
  return teamLogos.uploadTeamLogo(db, request.auth, request.data || {}, { isAdmin: (auth) => rosterActions.isAdminUid(db, auth) });
});
/** Admin: one safety check over every stored team logo (Admin console → Team logos; issue #126). */
exports.rescanTeamLogos = onCall({ region: "us-central1", memory: "512MiB", timeoutSeconds: 540 }, async (request) => {
  await requireAdmin(request, "check team logos");
  return teamLogos.rescanTeamLogos(db);
});
/** A league member reports another team's logo; admins review reports (Admin console → Logo reports; issue #127). */
exports.reportTeamLogo = onCall({ region: "us-central1" }, async (request) => {
  requireSignedIn(request);
  return teamLogos.reportTeamLogo(db, request.auth, request.data || {}, { loadLeagueForMember: rosterActions.loadLeagueForMember });
});
exports.resolveLogoReport = onCall({ region: "us-central1" }, async (request) => {
  await requireAdmin(request, "review logo reports");
  return teamLogos.resolveLogoReport(db, request.auth, request.data || {});
});
/** Team and league names (functions/teamNames.js, issue #130): saved only through the name filter. */
const teamNames = require("./teamNames");
const isAdminCheck = (auth) => rosterActions.isAdminUid(db, auth);
exports.setTeamName = onCall({ region: "us-central1" }, async (request) => {
  requireSignedIn(request);
  return teamNames.setTeamName(db, request.auth, request.data || {}, { isAdmin: isAdminCheck });
});
exports.setTeamOwnerName = onCall({ region: "us-central1" }, async (request) => {
  requireSignedIn(request);
  return teamNames.setTeamOwnerName(db, request.auth, request.data || {}, { isAdmin: isAdminCheck });
});
exports.setLeagueName = onCall({ region: "us-central1" }, async (request) => {
  requireSignedIn(request);
  return teamNames.setLeagueName(db, request.auth, request.data || {}, { isAdmin: isAdminCheck });
});
exports.reportName = onCall({ region: "us-central1" }, async (request) => {
  requireSignedIn(request);
  return teamNames.reportName(db, request.auth, request.data || {}, { loadLeagueForMember: rosterActions.loadLeagueForMember });
});
exports.resolveNameReport = onCall({ region: "us-central1" }, async (request) => {
  await requireAdmin(request, "review name reports");
  return teamNames.resolveNameReport(db, request.auth, request.data || {});
});
exports.rescanNames = onCall({ region: "us-central1", timeoutSeconds: 300 }, async (request) => {
  await requireAdmin(request, "check team and league names");
  return teamNames.rescanNames(db, { preview: request.data?.preview === true });
});
/** Customer support and suggestions (functions/support.js, CEO 2026-12-04). Staff = admin or role 'support'. */
const support = require("./support");
exports.submitSupportRequest = onCall({ region: "us-central1" }, async (request) => {
  requireSignedIn(request);
  return support.submitSupportRequest(db, request.auth, request.data || {});
});
exports.resolveSupportRequest = onCall({ region: "us-central1" }, async (request) => {
  await support.requireStaff(db, request, "resolve support requests");
  return support.resolveSupportRequest(db, request.auth, request.data || {});
});
exports.submitSuggestion = onCall({ region: "us-central1" }, async (request) => {
  requireSignedIn(request);
  return support.submitSuggestion(db, request.auth, request.data || {});
});
exports.voteSuggestion = onCall({ region: "us-central1" }, async (request) => {
  requireSignedIn(request);
  return support.voteSuggestion(db, request.auth, request.data || {});
});
exports.updateSuggestion = onCall({ region: "us-central1" }, async (request) => {
  await support.requireStaff(db, request, "update suggestions");
  return support.updateSuggestion(db, request.auth, request.data || {});
});
exports.mergeSuggestion = onCall({ region: "us-central1" }, async (request) => {
  await support.requireStaff(db, request, "merge suggestions");
  return support.mergeSuggestion(db, request.auth, request.data || {});
});
exports.onTeamLogoChanged = onDocumentWritten(
  { document: "fantasy_leagues/{leagueId}/teams/{teamId}", region: "us-central1" },
  async (event) => {
    try {
      await teamLogos.deleteReplacedLogo(event.data?.before?.data(), event.data?.after?.data());
    } catch (err) {
      console.error(`[Team logos] Could not delete the old logo of ${event.params.leagueId}/${event.params.teamId}:`, err);
    }
  }
);

/**
 * Throws unless the callable request comes from a signed-in admin.
 * Admin = the super-admin email, or users/{uid}.role === 'admin'.
 * Call it before any work, and outside any try/catch that rewraps errors,
 * so the caller sees `unauthenticated` / `permission-denied` rather than `internal`.
 */
async function requireAdmin(request, action) {
  const auth = request.auth;
  if (!auth) {
    throw new HttpsError("unauthenticated", "The function must be called by an authenticated user.");
  }
  const email = auth.token ? auth.token.email : null;
  const isSuperAdmin = email === "justinemerick79@gmail.com";
  let isExplicitAdmin = false;
  if (!isSuperAdmin) {
    const userSnap = await db.collection("users").doc(auth.uid).get();
    isExplicitAdmin = userSnap.exists && userSnap.data().role === "admin";
  }
  if (!isSuperAdmin && !isExplicitAdmin) {
    throw new HttpsError("permission-denied", `Only authenticated admin accounts can ${action}.`);
  }
  return { uid: auth.uid, email, isSuperAdmin };
}

// HockeyTech feed access lives in functions/hockeytech.js.

/**
 * Cloud Function running every 24 hours to sync Schedule and Player Stats.
 * Safely aggregates and chunks batch writes into sizes of 490 documents maximum.
 */
/**
 * Admin "Sync" button. Runs the same sync as the nightly job, on the server, so it
 * works from the deployed site. data: { seasonId: 'all' | 'recent' | '<id>' }.
 * Returns the log lines for the Admin Panel.
 */
/**
 * After a league's schedule is rebuilt (schedule.js#refreshSeasonSchedules), give its new matchups their live
 * score at once: every day from the first period's start to today. Without this a matchup that began before the
 * rebuild would show 0 until the next write to a day of its period.
 */
async function scoreRebuiltLeagues(rebuilt, log = console.log) {
  if (!rebuilt || rebuilt.length === 0) return;
  const { updateLiveScoresForDate } = require("./liveMatchupScores");
  const today = pacificDateStr();
  const byFirstDay = {};
  for (const r of rebuilt) {
    const first = pacificDateStr(new Date(r.firstStart).getTime());
    (byFirstDay[first] = byFirstDay[first] || []).push(r.leagueId);
  }
  for (const [first, leagueIds] of Object.entries(byFirstDay)) {
    for (let d = first; d <= today; d = addDays(d, 1)) {
      try {
        await updateLiveScoresForDate(db, d, { calculateTeamWeekScore, getSystemDate, leagueIds });
      } catch (err) {
        log(`Live scores for ${d} after a schedule rebuild failed: ${err.message || err}`);
      }
    }
  }
}

exports.runDataSync = onCall({ region: "us-central1", timeoutSeconds: 1800, memory: "1GiB" }, async (request) => {
  await requireAdmin(request, "run the data sync");
  const target = String(request.data?.seasonId || "recent");
  const lines = [];
  const log = (m) => { lines.push(m); console.log(`[Sync] ${m}`); };
  const result = await runSync(db, { target, maxSummaries: 40, log });
  await scoreRebuiltLeagues(result.rebuiltLeagues, log);
  try { await planGameDay(db, Date.now()); } catch (e) { log(`Game-day plan failed: ${e.message}`); }
  log("Sync complete.");
  return { ...result, log: lines };
});

exports.syncDailyData = onSchedule(
  {
    schedule: "0 3 * * *",
    timeZone: "America/Los_Angeles",
    region: "us-central1",
    memory: "512MiB",
    timeoutSeconds: 540,
  },
  async (_event) => {
    console.log("Daily scheduled ingestion started...");
    try {
      // A/B. Seasons, teams, rosters, schedule, week maps, missing summaries and
      // player stats for recent seasons (functions/dataSync.js — the same code the
      // admin Sync button runs).
      const syncResult = await runSync(db, { target: "recent", maxSummaries: 20, log: (m) => console.log(`[Sync] ${m}`) });
      await scoreRebuiltLeagues(syncResult.rebuiltLeagues);

      // C. Rebuild yesterday's (Pacific) points from the box scores that live
      // polling and the 1:00 am official switch keep. A day with no box scores
      // (before live scoring existed) uses the original summary-based snapshot.
      const yesterdayStr = addDays(pacificDateStr(), -1);
      try {
        const r = await snapshotLiveDay(db, yesterdayStr);
        if (r.status === "no box scores") await snapshotDailyGameStats(yesterdayStr, "final");
        console.log(`[Daily Snapshot] ${yesterdayStr}: ${r.status}`);
      } catch (snapshotErr) {
        console.error(`[Daily Snapshot] Failed to snapshot ${yesterdayStr}:`, snapshotErr);
      }

      // D. Plan today's live polling now that the schedule is fresh.
      try {
        await planGameDay(db, Date.now());
      } catch (planErr) {
        console.error("[GameDay] planning failed:", planErr);
      }

      console.log("Daily scheduled ingestion finished successfully!");
      return null;
    } catch (error) {
      console.error("Fatal error during daily Scheduled Ingestion:", error);
      throw error;
    }
  });

/**
 * Helper to fetch the simulated time travel cutoff date
 */
async function getCutoffDate() {
  return new Date(await getSystemDate());
}

/**
 * Cloud Function triggered on game summary/box score changes.
 * Automatically aggregates seasonal statistics, applies custom league scoring settings,
 * and writes player snapshots into the pwhl_season_player_stats collection.
 */
/**
 * Core dynamic player stats and fantasy points aggregation helper.
 */
async function crunchStatsAndFantasyPoints(seasonIdStr, cutoffDate) {
  // 1. Fetch all games for this season to determine which are Final BEFORE cutoff
  const gamesSnap = await db.collection("pwhl_games")
    .where("season_id", "in", [seasonIdStr, Number(seasonIdStr)])
    .get();

  const pastGameIds = new Set();
  gamesSnap.forEach(docSnap => {
    const game = docSnap.data();
    // status '4' = Final in PWHL schedule feed
    const isFinal = game.status === "4" || game.status === "3";
    if (!isFinal) return;

    const gDateStr = game.date_played || game.date;
    if (!gDateStr) return;
    const gameDate = new Date(gDateStr);
    if (gameDate < cutoffDate) {
      pastGameIds.add(game.game_id.toString());
    }
  });

  console.log(`[Aggregator] Found ${pastGameIds.size} completed games prior to cutoff: ${cutoffDate.toISOString()}`);

  const skaters = {};
  const goalies = {};

  const getSkaterObj = (id) => {
    const key = String(id);
    if (!skaters[key]) {
      skaters[key] = {
        gamesPlayed: 0, goals: 0, assists: 0,
        powerPlayGoals: 0, powerPlayAssists: 0, powerPlayPoints: 0,
        shortHandedGoals: 0, shortHandedAssists: 0, shortHandedPoints: 0,
        pim: 0, plusMinus: 0, shotsOnGoal: 0, blockedShots: 0, hits: 0,
        timeOnIce: 0, averageTimeOnIce: 0
      };
    }
    return skaters[key];
  };

  const getGoalieObj = (id) => {
    const key = String(id);
    if (!goalies[key]) {
      goalies[key] = {
        gamesPlayed: 0, wins: 0, losses: 0, overtimeLosses: 0,
        shotsSaved: 0, goalsAgainst: 0, shutouts: 0,
        timeOnIce: 0, averageTimeOnIce: 0
      };
    }
    return goalies[key];
  };

  // If there are completed games, fetch their summaries and aggregate them
  if (pastGameIds.size > 0) {
    const summariesSnap = await db.collection("pwhl_game_summaries")
      .where("season_id", "in", [seasonIdStr, Number(seasonIdStr)])
      .get();

    summariesSnap.forEach(docSnap => {
      if (!pastGameIds.has(docSnap.id)) return;

      const summary = docSnap.data();

      // Aggregate goals, assists, power play / short handed stats from scoring array
      const scoringPlays = Array.isArray(summary.goals) ? summary.goals : [];
      const assistCounts = {};
      const goalCounts = {};

      const getAssistCounter = (id) => {
        if (!assistCounts[id]) assistCounts[id] = { assists: 0, ppAssists: 0, shAssists: 0 };
        return assistCounts[id];
      };
      const getGoalCounter = (id) => {
        if (!goalCounts[id]) goalCounts[id] = { ppGoals: 0, shGoals: 0 };
        return goalCounts[id];
      };

      scoringPlays.forEach(goal => {
        const isPP = goal.power_play === "1" || goal.power_play === 1;
        const isSH = goal.short_handed === "1" || goal.short_handed === 1;

        if (goal.goal_scorer?.player_id) {
          const gObj = getGoalCounter(goal.goal_scorer.player_id);
          if (isPP) gObj.ppGoals++;
          if (isSH) gObj.shGoals++;
        }

        [goal.assist1_player, goal.assist2_player].forEach(a => {
          if (!a?.player_id) return;
          const aObj = getAssistCounter(a.player_id);
          aObj.assists++;
          if (isPP) aObj.ppAssists++;
          if (isSH) aObj.shAssists++;
        });
      });

      // Skaters
      const processSkatersList = (players) => {
        if (!Array.isArray(players)) return;
        players.forEach(player => {
          const id = player.player_id;
          if (!id) return;
          const s = getSkaterObj(id);
          s.gamesPlayed += 1;

          s.goals += parseInt(player.goals || 0);
          s.pim += parseInt(player.pim || 0);
          s.shotsOnGoal += parseInt(player.shots_on || player.shots || 0);
          s.blockedShots += parseInt(player.shots_blocked_by_player || player.shots_blocked || 0);
          s.hits += parseInt(player.hits || 0);

          const pm = player.plusminus;
          if (pm !== undefined && pm !== null && pm !== "") {
            s.plusMinus += parseInt(pm, 10) || 0;
          }

          const assistObj = assistCounts[id];
          if (assistObj) {
            s.assists += assistObj.assists;
            s.powerPlayAssists += assistObj.ppAssists;
            s.shortHandedAssists += assistObj.shAssists;
          }

          const goalObj = goalCounts[id];
          if (goalObj) {
            s.powerPlayGoals += goalObj.ppGoals;
            s.shortHandedGoals += goalObj.shGoals;
          }

          s.powerPlayPoints = s.powerPlayGoals + s.powerPlayAssists;
          s.shortHandedPoints = s.shortHandedGoals + s.shortHandedAssists;
        });
      };

      processSkatersList(summary.home_team_lineup?.players);
      processSkatersList(summary.visitor_team_lineup?.players);

      // Goalies
      const processGoaliesList = (goalieList) => {
        if (!Array.isArray(goalieList)) return;
        
        const goalieMap = {};
        goalieList.forEach(goalie => {
          const id = goalie.player_id;
          if (!id) return;
          const idStr = String(id);
          
          let secs = parseInt(goalie.seconds || goalie.secs || 0);
          if (!secs && goalie.secs_mmss && goalie.secs_mmss.includes(':')) {
            const [m, s] = goalie.secs_mmss.split(':').map(Number);
            secs = m * 60 + s;
          }

          if (!goalieMap[idStr]) {
            goalieMap[idStr] = {
              saves: parseInt(goalie.saves || 0),
              goalsAgainst: parseInt(goalie.goals_against || 0),
              wins: parseInt(goalie.win || 0),
              losses: parseInt(goalie.loss || 0),
              overtimeLosses: parseInt(goalie.ot_loss || 0),
              shutouts: parseInt(goalie.shutout || 0),
              timeOnIce: secs
            };
          } else {
            const existing = goalieMap[idStr];
            existing.saves += parseInt(goalie.saves || 0);
            existing.goalsAgainst += parseInt(goalie.goals_against || 0);
            existing.wins = Math.max(existing.wins, parseInt(goalie.win || 0));
            existing.losses = Math.max(existing.losses, parseInt(goalie.loss || 0));
            existing.overtimeLosses = Math.max(existing.overtimeLosses, parseInt(goalie.ot_loss || 0));
            existing.shutouts = Math.max(existing.shutouts, parseInt(goalie.shutout || 0));
            existing.timeOnIce += secs;
          }
        });

        for (const [id, stats] of Object.entries(goalieMap)) {
          const g = getGoalieObj(id);
          // A goalie is considered to have played in the game if they played at least 1 second or recorded a save/allowed a goal
          if (stats.timeOnIce > 0 || stats.saves > 0 || stats.goalsAgainst > 0) {
            g.gamesPlayed += 1;
            g.shotsSaved += stats.saves;
            g.goalsAgainst += stats.goalsAgainst;
            g.wins += stats.wins;
            g.losses += stats.losses;
            g.overtimeLosses += stats.overtimeLosses;
            g.shutouts += stats.shutouts;
            g.timeOnIce += stats.timeOnIce;
          }
        }
      };

      if (summary.goalies && typeof summary.goalies === "object") {
        processGoaliesList(summary.goalies.home);
        processGoaliesList(summary.goalies.visitor);
      }
    });

    // Compute averages
    Object.values(skaters).forEach(s => {
      s.averageTimeOnIce = s.gamesPlayed > 0 ? Math.round(s.timeOnIce / s.gamesPlayed) : 0;
    });
    Object.values(goalies).forEach(g => {
      g.averageTimeOnIce = g.gamesPlayed > 0 ? Math.round(g.timeOnIce / g.gamesPlayed) : 0;
    });
  }

  // 3. Fetch players reference to map metadata
  const playersSnap = await db.collection("pwhl_players")
    .where("season_id", "in", [seasonIdStr, Number(seasonIdStr)])
    .get();

  const playersMap = {};
  playersSnap.forEach(docSnap => {
    const p = docSnap.data();
    const id = p.player_id || p.id || docSnap.id.split("_")[1];
    if (id) {
      playersMap[id.toString()] = {
        name: `${p.first_name || ""} ${p.last_name || ""}`.trim() || p.name || "Unknown Player",
        position: p.position || "F",
        teamId: p.current_team_id || p.team_id || ""
      };
    }
  });

  // 4. Fetch all active fantasy leagues to compute custom scoring values
  const leaguesSnap = await db.collection("fantasy_leagues").get();

  const defaultScoring = {
    skaters: {
      goals: 2, assists: 1, plusMinus: 0.5, ppp: 0.5, shp: 0.5, sog: 0.1, hits: 0.1, blocks: 0.5, defensePoints: 0.5
    },
    goalies: {
      wins: 4, otl: 1, ga: -2, saves: 0.2, shutouts: 3
    }
  };

  let count = 0;
  let batch = db.batch();

  const scoringContexts = leaguesSnap.docs.map(docSnap => ({
    id: docSnap.id,
    scoring: docSnap.data().scoringSettings || defaultScoring
  }));
  scoringContexts.push({ id: "global", scoring: defaultScoring });

  const timestampValue = Timestamp.fromDate(cutoffDate);

  for (const context of scoringContexts) {
    const leagueId = context.id;
    const rules = context.scoring;

    // A. Skaters
    for (const [playerId, s] of Object.entries(skaters)) {
      const playerRef = playersMap[playerId] || { name: "Unknown Player", position: "F", teamId: "" };
      
      let points = 0;
      const matrix = rules.skaters || defaultScoring.skaters;
      
      points += (s.goals || 0) * (matrix.goals || 0);
      points += (s.assists || 0) * (matrix.assists || 0);
      points += (s.plusMinus || 0) * (matrix.plusMinus || 0);
      points += (s.powerPlayPoints || 0) * (matrix.ppp || 0);
      points += (s.shortHandedPoints || 0) * (matrix.shp || 0);
      points += (s.shotsOnGoal || 0) * (matrix.sog || 0);
      points += (s.hits || 0) * (matrix.hits || 0);
      points += (s.blockedShots || 0) * (matrix.blocks || 0);

      if (playerRef.position === "D" || playerRef.position === "Defense") {
        points += ((s.goals || 0) + (s.assists || 0)) * (matrix.defensePoints || 0);
      }

      const fantasyPoints = Math.round(points * 100) / 100;
      const docId = `${seasonIdStr}_${leagueId}_${playerId}`;
      const docRef = db.collection("pwhl_season_player_stats").doc(docId);

      batch.set(docRef, {
        seasonId: seasonIdStr,
        leagueId: leagueId,
        playerId: playerId,
        playerName: playerRef.name,
        teamId: playerRef.teamId,
        position: playerRef.position,
        stats: s,
        fantasyPoints: fantasyPoints,
        updatedAt: timestampValue
      }, { merge: true });

      count++;
      if (count === 490) {
        await batch.commit();
        batch = db.batch();
        count = 0;
      }
    }

    // B. Goalies
    for (const [playerId, g] of Object.entries(goalies)) {
      const playerRef = playersMap[playerId] || { name: "Unknown Player", position: "G", teamId: "" };

      let points = 0;
      const matrix = rules.goalies || defaultScoring.goalies;

      points += (g.wins || 0) * (matrix.wins || 0);
      points += (g.overtimeLosses || 0) * (matrix.otl || 0);
      points += (g.goalsAgainst || 0) * (matrix.ga || 0);
      points += (g.shotsSaved || 0) * (matrix.saves || 0);
      points += (g.shutouts || 0) * (matrix.shutouts || 0);

      const fantasyPoints = Math.round(points * 100) / 100;
      const docId = `${seasonIdStr}_${leagueId}_${playerId}`;
      const docRef = db.collection("pwhl_season_player_stats").doc(docId);

      batch.set(docRef, {
        seasonId: seasonIdStr,
        leagueId: leagueId,
        playerId: playerId,
        playerName: playerRef.name,
        teamId: playerRef.teamId,
        position: playerRef.position,
        stats: g,
        fantasyPoints: fantasyPoints,
        updatedAt: timestampValue
      }, { merge: true });

      count++;
      if (count === 490) {
        await batch.commit();
        batch = db.batch();
        count = 0;
      }
    }
  }

  if (count > 0) {
    await batch.commit();
  }
}

/**
 * Cloud Function triggered on game summary/box score changes.
 * Automatically aggregates seasonal statistics, applies custom league scoring settings,
 * and writes player snapshots into the pwhl_season_player_stats collection.
 */
exports.onGameSummaryWritten = onDocumentWritten({
  document: "pwhl_game_summaries/{gameId}",
  memory: "512MiB"
}, async (event) => {
  const snapshot = event.data;
  if (!snapshot) {
    console.log("No event snapshot data.");
    return null;
  }

  const triggerData = snapshot.after.exists ? snapshot.after.data() : snapshot.before.data();
  if (!triggerData) {
    console.log("No data present in trigger snapshot.");
    return null;
  }

  // Identify season ID
  let seasonId = triggerData.season_id;
  if (!seasonId) {
    // Attempt fallback lookup from pwhl_games
    const gameId = event.params.gameId;
    console.log(`Season ID missing in summary, looking up game ${gameId}...`);
    const gameSnap = await db.collection("pwhl_games").doc(gameId.toString()).get();
    if (gameSnap.exists) {
      seasonId = gameSnap.data().season_id;
    }
  }

  if (!seasonId) {
    console.error(`Could not resolve season ID for game ${event.params.gameId}. Aborting statistics calculation.`);
    return null;
  }

  const seasonIdStr = seasonId.toString();
  console.log(`Processing player stats updates for season: ${seasonIdStr}`);

  // Server-made card and Players stats (playerSeasonStats.js): mark the season; seasonStatsScheduled rebuilds it.
  // First, so a failure in the older rebuild below cannot skip it.
  await require("./playerSeasonStats").markSeasonStatsDirty(db, seasonIdStr);

  // 1. Fetch time travel cutoff date
  const cutoffDate = await getCutoffDate();

  await crunchStatsAndFantasyPoints(seasonIdStr, cutoffDate);
  return null;
});

/**
 * HTTPS Callable Cloud Function to initialize the QA Simulation Sandbox.
 * Automatically provisions a test sandbox consisting of 7 bot users,
 * an active 8-team filled league, 8 team sheets, and a 7-week matchup schedule.
 */
exports.initializeTestEnvironment = onCall({ region: "us-central1" }, async (request) => {
  try {
    const { uid: adminUid, email: adminEmail, isSuperAdmin } = await requireAdmin(request, "initialize the simulation mode");
    const userRef = db.collection("users").doc(adminUid);
    const userSnap = await userRef.get();

    console.log(`[Simulation] Admin ${adminUid} started test environment setup...`);

    // Initialize references
    const leagueRef = db.collection("fantasy_leagues").doc();
    const leagueId = leagueRef.id;

    // Generate 7 Bot UIDs & Refs
    const botUids = [];
    const botRefs = [];
    for (let i = 1; i <= 7; i++) {
      const botRef = db.collection("users").doc();
      botUids.push(botRef.id);
      botRefs.push(botRef);
    }

    // Define defaults
    const defaultRosterSettings = {
      forwards: { starters: 6, max: 10 },
      defense: { starters: 4, max: 8 },
      goalies: { starters: 1, max: 3 },
      bench: 4
    };
    const defaultScoringSettings = {
      skaters: {
        goals: 2, assists: 1, plusMinus: 0.5, ppp: 0.5, shp: 0.5, sog: 0.1, hits: 0.1, blocks: 0.5, defensePoints: 0.5
      },
      goalies: {
        wins: 4, otl: 1, ga: -2, saves: 0.2, shutouts: 3
      }
    };
    const defaultScheduleSettings = {
      matchupDuration: 1,
      playoffTeams: 4,
      playoffDuration: 1
    };

    const batch = db.batch();

    // Auto-elevate the super-admin user document in database if it doesn't have the admin role
    if (isSuperAdmin && (!userSnap.exists || userSnap.data().role !== "admin")) {
      batch.set(userRef, {
        email: adminEmail,
        role: "admin",
        isTestNode: true
      }, { merge: true });
    }

    const systemTimeMs = await getSystemDate();
    const systemTimestamp = Timestamp.fromMillis(systemTimeMs);

    // A. Create 7 Bot Users
    for (let i = 0; i < 7; i++) {
      batch.set(botRefs[i], {
        email: `bot_${i + 1}_${leagueId.slice(0, 4)}@fantasy.com`,
        displayName: `Bot Team ${i + 1}`,
        role: "user",
        isBot: true,
        isTestNode: true,
        createdAt: systemTimestamp
      });
    }

    // B. Create Admin Team document
    const adminTeamRef = leagueRef.collection("teams").doc();
    batch.set(adminTeamRef, {
      ownerId: adminUid,
      teamName: "Admin Vipers",
      avatar: "🏒",
      isTestNode: true,
      joinedAt: systemTimestamp
    });

    // C. Create 7 Bot Team documents
    const botTeamRefs = [];
    for (let i = 0; i < 7; i++) {
      const botTeamRef = leagueRef.collection("teams").doc();
      botTeamRefs.push(botTeamRef);
      batch.set(botTeamRef, {
        ownerId: botUids[i],
        teamName: `Bot Team ${i + 1}`,
        avatar: "🤖",
        isBot: true, // read by initializeDraft (league members cannot read other users' docs)
        isTestNode: true,
        joinedAt: systemTimestamp
      });
    }

    // D. Find the 2025-26 Regular Season and set it as the active season
    //    Simulation always starts at Nov 17, 2025 — a few days before the first 2025-26 games.
    const SIMULATION_START_DATE = "2025-11-17";
    let activeSeasonId = "5"; // Fallback to 2024-25 if 2025-26 not found
    let activeSeasonName = "2024-25 Regular Season";

    try {
      const seasonsSnap = await db.collection("pwhl_seasons").get();
      let found = false;
      seasonsSnap.forEach(sDoc => {
        const sData = sDoc.data();
        const name = (sData.season_name || "").toLowerCase();
        if (name.includes("2025-26") && name.includes("regular")) {
          activeSeasonId = String(sData.season_id || sDoc.id);
          activeSeasonName = sData.season_name;
          found = true;
        }
      });

      if (!found) {
        console.warn("[Simulation] Could not find '2025-26 Regular Season' in pwhl_seasons. Falling back to current active season.");
        const activeSeasonSnap = await db.collection("app_settings").doc("active_season").get();
        if (activeSeasonSnap.exists && activeSeasonSnap.data().active_season_id) {
          activeSeasonId = String(activeSeasonSnap.data().active_season_id);
          activeSeasonName = activeSeasonSnap.data().active_season_name || `Season ${activeSeasonId}`;
        }
      }
    } catch (err) {
      console.error("Error finding simulation season:", err);
    }

    console.log(`[Simulation] Using season: ${activeSeasonName} (ID: ${activeSeasonId}), starting at ${SIMULATION_START_DATE}`);

    // Set the active season globally
    const activeSeasonRef = db.collection("app_settings").doc("active_season");
    batch.set(activeSeasonRef, {
      active_season_id: activeSeasonId,
      active_season_name: activeSeasonName
    }, { merge: true });

    let weeks = [];
    try {
      const seasonSnap = await db.collection("pwhl_seasons").doc(activeSeasonId).get();
      if (seasonSnap.exists && seasonSnap.data().weeks) {
        weeks = seasonSnap.data().weeks;
      }
    } catch (err) {
      console.error("Error reading season weeks:", err);
    }

    const activeWeeks = weeks.filter(w => !w.isOffWeek);
    const getActiveWeekNum = (roundIndex) => {
      if (activeWeeks.length === 0) return roundIndex + 1;
      const idx = roundIndex % activeWeeks.length;
      return activeWeeks[idx].week;
    };

    // E. Create filled League document (active_full)
    const allMembers = [adminUid, ...botUids];
    batch.set(leagueRef, {
      name: "Simulation Test League",
      ownerId: adminUid,
      commissionerId: adminUid,
      maxTeams: 8,
      inviteCode: "SIMTEST",
      members: allMembers,
      userIds: allMembers,
      status: "active_full",
      isTestNode: true,
      isSimulation: true,
      simulatedDate: SIMULATION_START_DATE,
      simulationSeasonId: activeSeasonId,
      season_id: activeSeasonId,
      createdAt: systemTimestamp,
      rosterSettings: defaultRosterSettings,
      scoringSettings: defaultScoringSettings,
      scheduleSettings: defaultScheduleSettings,
      waiverOrder: [adminTeamRef.id, ...botTeamRefs.map(r => r.id)],
      // The 14 regular weeks below, plus the next game weeks for a 4-team,
      // 2-round playoff (playoffs.js). Without a long enough week map there are
      // no playoff weeks, and the season simply ends after week 14.
      ...(activeWeeks.length >= 16 ? {
        schedule: {
          regularSeasonWeeks: activeWeeks.slice(0, 14).map(w => w.week),
          playoffWeeks: activeWeeks.slice(14, 16).map(w => w.week)
        }
      } : {})
    });

    // F. Generate mathematically perfect Weekly H2H Matchups (Circle Rotation, Double Round-Robin for 14 weeks)
    const numTeams = 8;
    const teamIds = [adminTeamRef.id, ...botTeamRefs.map(r => r.id)];
    
    const teamNamesMap = {
      [adminTeamRef.id]: "Admin Vipers"
    };
    for (let i = 0; i < 7; i++) {
      teamNamesMap[botTeamRefs[i].id] = `Bot Team ${i + 1}`;
    }

    const list = [...teamIds];

    for (let round = 0; round < 7; round++) {
      const weekNum1 = getActiveWeekNum(round);
      const weekNum2 = getActiveWeekNum(round + 7);
      for (let i = 0; i < numTeams / 2; i++) {
        const home = list[i];
        const away = list[numTeams - 1 - i];
        
        // First round-robin (Weeks 1-7)
        const matchupRef1 = leagueRef.collection("matchups").doc(`week_${weekNum1}_matchup_${i + 1}`);
        batch.set(matchupRef1, {
          week: weekNum1,
          homeTeamId: home,
          awayTeamId: away,
          homeTeamName: teamNamesMap[home],
          awayTeamName: teamNamesMap[away],
          homeScore: 0,
          awayScore: 0,
          status: "pending",
          isTestNode: true,
          createdAt: systemTimestamp
        });

        // Second round-robin (Weeks 8-14, home and away swapped)
        const matchupRef2 = leagueRef.collection("matchups").doc(`week_${weekNum2}_matchup_${i + 1}`);
        batch.set(matchupRef2, {
          week: weekNum2,
          homeTeamId: away,
          awayTeamId: home,
          homeTeamName: teamNamesMap[away],
          awayTeamName: teamNamesMap[home],
          homeScore: 0,
          awayScore: 0,
          status: "pending",
          isTestNode: true,
          createdAt: systemTimestamp
        });
      }
      
      // Circle method rotation (keeping list[0] fixed)
      const last = list[numTeams - 1];
      for (let j = numTeams - 1; j > 1; j--) {
        list[j] = list[j - 1];
      }
      list[1] = last;
    }

    // F. Create Global simulation state
    const simStateRef = db.collection("admin_settings").doc("simulation_state");
    batch.set(simStateRef, {
      testModeActive: true,
      current_simulated_date: SIMULATION_START_DATE,
      active_test_league_id: leagueId,
      isTestNode: true
    });

    // Execute batch transactions
    await batch.commit();

    console.log(`[Simulation] Test environment initialized. League: ${leagueId}`);

    return {
      success: true,
      active_test_league_id: leagueId,
      leagueName: "Simulation Test League"
    };
  } catch (error) {
    console.error("CRITICAL ERROR IN initializeTestEnvironment:", error);
    if (error instanceof HttpsError) {
      throw error;
    }
    let msg = error.message || error.toString();
    if (msg.includes("UNAVAILABLE") || msg.includes("No connection established") || msg.includes("connection")) {
      msg = `Firestore Emulator connection failed. Please ensure the Firestore emulator is running on port 8080 (requires Java JRE). Original error: ${msg}`;
    }
    throw new HttpsError(
      "unknown",
      msg,
      error.stack
    );
  }
});

/**
 * HTTPS Callable Cloud Function to deactivate QA Simulation Sandbox.
 * Automatically cleans up the simulation sandbox by deleting all bot users,
 * the simulation league, all teams, matchups, waivers, claims, and trades under it,
 * and resets simulation state and time travel settings.
 */
exports.deactivateSimulation = onCall({ region: "us-central1" }, async (request) => {
  try {
    const { uid: adminUid } = await requireAdmin(request, "deactivate the simulation mode");

    console.log(`[Simulation] Admin ${adminUid} started deactivating simulation...`);

    // 3. Get the active test league ID from simulation state
    const simStateRef = db.collection("admin_settings").doc("simulation_state");
    const simStateSnap = await simStateRef.get();
    let testLeagueId = "";
    if (simStateSnap.exists) {
      testLeagueId = simStateSnap.data().active_test_league_id || "";
    }

    const batch = db.batch();

    // 4. Also check for any leagues with isSimulation: true (per-league architecture)
    if (!testLeagueId) {
      const simLeaguesSnap = await db.collection("fantasy_leagues")
        .where("isSimulation", "==", true).get();
      if (!simLeaguesSnap.empty) {
        testLeagueId = simLeaguesSnap.docs[0].id;
      }
    }

    // 5. Delete the test league and all its subcollections
    if (testLeagueId) {
      console.log(`[Simulation] Cleaning up test league: ${testLeagueId}`);
      const leagueRef = db.collection("fantasy_leagues").doc(testLeagueId);

      // Fetch and delete teams subcollection (including nested daily_lineups)
      const teamsSnap = await leagueRef.collection("teams").get();
      for (const teamDoc of teamsSnap.docs) {
        // Delete daily_lineups subcollection under each team
        const dailyLineupsSnap = await teamDoc.ref.collection("daily_lineups").get();
        dailyLineupsSnap.forEach((dlDoc) => {
          batch.delete(dlDoc.ref);
        });
        batch.delete(teamDoc.ref);
      }

      // Fetch and delete matchups subcollection
      const matchupsSnap = await leagueRef.collection("matchups").get();
      matchupsSnap.forEach((doc) => {
        batch.delete(doc.ref);
      });

      // Fetch and delete waivers subcollection if any
      const waiversSnap = await leagueRef.collection("waivers").get();
      waiversSnap.forEach((doc) => {
        batch.delete(doc.ref);
      });

      // Fetch and delete waiver_claims subcollection if any
      const claimsSnap = await leagueRef.collection("waiver_claims").get();
      claimsSnap.forEach((doc) => {
        batch.delete(doc.ref);
      });

      // Fetch and delete trades subcollection if any
      const tradesSnap = await leagueRef.collection("trades").get();
      tradesSnap.forEach((doc) => {
        batch.delete(doc.ref);
      });

      // Delete the main league document
      batch.delete(leagueRef);
    }

    // 5. Delete all bot users (isBot == true)
    const botsSnap = await db.collection("users").where("isBot", "==", true).get();
    console.log(`[Simulation] Found ${botsSnap.size} bot users to delete`);
    botsSnap.forEach((doc) => {
      batch.delete(doc.ref);
    });

    // 6. Reset simulation state
    batch.set(simStateRef, {
      testModeActive: false,
      current_simulated_date: null,
      active_test_league_id: "",
      isTestNode: false
    });

    // 7. Delete app_settings/time_travel
    const timeTravelRef = db.collection("app_settings").doc("time_travel");
    batch.delete(timeTravelRef);

    // Commit all deletions
    await batch.commit();

    console.log("[Simulation] Simulation sandbox deactivated successfully.");

    return {
      success: true
    };
  } catch (error) {
    console.error("CRITICAL ERROR IN deactivateSimulation:", error);
    if (error instanceof HttpsError) {
      throw error;
    }
    throw new HttpsError("unknown", error.message || error.toString());
  }
});

/**
 * HTTPS Callable function to retrieve the current simulated system clock time.
 * Used for testing and verification of the central clock.
 */
exports.getSimulatedTime = onCall({ region: "us-central1" }, async () => {
  const timeMs = await getSystemDate();
  return { timeMs };
});

/**
 * HTTPS Callable function to manually trigger the daily stats snapshot for the simulated date.
 */
exports.triggerSimulationDailySync = onCall({ region: "us-central1" }, async (request) => {
  await requireAdmin(request, "trigger the daily stats sync");
  const data = request.data;
  try {
    const leagueId = data?.leagueId || null;
    const timeMs = await getSystemDate(leagueId);
    const simDate = new Date(timeMs);
    const dateStr = getDateStr(simDate);

    console.log(`[triggerSimulationDailySync] Manually triggering snapshotDailyGameStats for ${dateStr} in league ${leagueId}`);

    // Force trigger snapshotDailyGameStats
    await snapshotDailyGameStats(dateStr, "final", { seasonId: data?.seasonId });

    return { success: true, dateStr };
  } catch (err) {
    console.error("Error in triggerSimulationDailySync:", err);
    if (err instanceof HttpsError) {
      throw err;
    }
    throw new HttpsError("internal", err.message || err.toString());
  }
});

/**
 * Background Auto-Draft Simulator.
 * Listens to active snake drafts in the local environment.
 * If the current pick belongs to a bot (isBot: true), it waits 3 seconds,
 * selects the highest-ranked available player, and executes a transaction to
 * draft that player and advance the clock/pick turn.
 */
const processingDrafts = new Set();

async function handleDraftStateChange(docSnap) {
  const docRef = docSnap.ref;
  const draftPath = docRef.path;
  const draftData = docSnap.data();
  console.log(`[DEBUG] handleDraftStateChange triggered for path: ${draftPath}, status: ${draftData?.status}, currentTeamOnClock: ${draftData?.currentTeamOnClock}`);

  // 1. Only process active drafts
  if (!draftData || draftData.status !== "active") return;

  const currentPickerId = draftData.current_pick_owner_id || draftData.currentTeamOnClock;
  if (!currentPickerId) return;

  // Avoid processing the same pick multiple times concurrently
  const currentPickIndex = draftData.currentPickIndex !== undefined ? draftData.currentPickIndex : (draftData.current_pick_index || 0);
  const processKey = `${draftPath}_${currentPickIndex}`;
  if (processingDrafts.has(processKey)) return;
  processingDrafts.add(processKey);

  try {
    // 2. Who picks automatically: a bot (users/{uid}.isBot) or a manager on auto-draft. A manager on auto-draft
    // is picked for here, on the write itself, so auto-draft does not depend on any browser being open.
    const userSnap = await db.collection("users").doc(currentPickerId).get();
    const isBot = userSnap.exists && userSnap.data().isBot === true;
    const onAutoDraft = draftData.autoDraftUsers?.[currentPickerId] === true;
    if (!isBot && !onAutoDraft) {
      // A human on the clock: wait for a pick from the browser.
      processingDrafts.delete(processKey);
      return;
    }

    console.log(`[Draft Engine] ${isBot ? "Bot" : "Auto-draft"} turn for ${currentPickerId} at path: ${draftPath} (Pick index: ${currentPickIndex})`);

    // 3. Wait 3 seconds to simulate thinking (and give a manager a moment to turn auto-draft off)
    await new Promise(resolve => setTimeout(resolve, 3000));

    // Get the latest draft state doc to ensure we have fresh data before committing to pick
    const freshDraftSnap = await docRef.get();
    const freshDraftData = freshDraftSnap.data();
    if (!freshDraftData || freshDraftData.status !== "active") {
      processingDrafts.delete(processKey);
      return;
    }
    const freshPickerId = freshDraftData.current_pick_owner_id || freshDraftData.currentTeamOnClock;
    if (freshPickerId !== currentPickerId || (!isBot && freshDraftData.autoDraftUsers?.[currentPickerId] !== true)) {
      processingDrafts.delete(processKey);
      return;
    }

    // 4. Resolve parent collection and league ID
    const pathSegments = draftPath.split("/");
    const parentCollection = pathSegments[0]; // e.g. "fantasy_leagues" or "leagues"
    const leagueId = pathSegments[1];

    // 5. Load the league's season player pool, draft values and teams outside the transaction (long reads,
    // and the season safety net may write the league doc: either inside the transaction failed the pick with
    // "Transaction is invalid or closed"). Only the league's season: reading every season let the bot draft a
    // player from an old season's doc. Leagues made by createLeague store no season_id; they play the active season.
    const preLeagueSnap = await db.collection(parentCollection).doc(leagueId).get();
    const preLeague = preLeagueSnap.exists ? preLeagueSnap.data() : {};
    let leagueSeasonId = preLeague.season_id;
    if (leagueSeasonId === undefined || leagueSeasonId === null || leagueSeasonId === '') {
      const activeSnap = await db.collection("app_settings").doc("active_season").get();
      leagueSeasonId = activeSnap.exists ? activeSnap.data().active_season_id : undefined;
    }
    if (leagueSeasonId === undefined || leagueSeasonId === null || leagueSeasonId === '') {
      console.warn(`[Draft Engine] League ${leagueId} has no season_id and there is no active season; cannot pick a season player pool.`);
    }
    const seasonIdStr = parentCollection === "fantasy_leagues"
      ? await resolveLeagueSeasonId(db, leagueId, preLeague)
      : String(preLeague.season_id || "");
    const pool = await loadDraftPool(db, leagueSeasonId, seasonIdStr);

    const teamsSnap = await db.collection(parentCollection).doc(leagueId).collection("teams").get();
    const teams = teamsSnap.docs.map(d => ({ id: d.id, ...d.data() }));
    const botTeam = teams.find(t => t.ownerId === currentPickerId);
    const queueRef = db.collection(parentCollection).doc(leagueId).collection("draft_queues").doc(currentPickerId);

    // 6. Run Firestore transaction to execute the pick
    await db.runTransaction(async (transaction) => {
      // Re-read draft state and league within transaction
      const txDraftSnap = await transaction.get(docRef);
      if (!txDraftSnap.exists) return;
      const txDraftData = txDraftSnap.data();

      if (txDraftData.status !== "active") return;
      const txPickerId = txDraftData.current_pick_owner_id || txDraftData.currentTeamOnClock;
      if (txPickerId !== currentPickerId) return;
      if ((txDraftData.currentPickIndex ?? txDraftData.current_pick_index ?? 0) !== currentPickIndex) return;

      const txLeagueRef = db.collection(parentCollection).doc(leagueId);
      const txLeagueSnap = await transaction.get(txLeagueRef);
      if (!txLeagueSnap.exists) return;
      const leagueData = txLeagueSnap.data();

      // Read bot team document (if botTeam exists) at the beginning of the transaction to satisfy write-after-read sequencing rules
      let txBotTeamSnap = null;
      let teamDocRef = null;
      if (botTeam) {
        teamDocRef = db.collection(parentCollection).doc(leagueId).collection("teams").doc(botTeam.id);
        txBotTeamSnap = await transaction.get(teamDocRef);
      }
      const queueSnap = await transaction.get(queueRef);
      const queue = queueSnap.exists ? (queueSnap.data().playerIds || []) : [];

      const picks = txDraftData.picks || [];
      const activeRosters = txDraftData.activeRosters || txDraftData.active_rosters || {};
      const rosterSettings = leagueData.rosterSettings || { bench: 4, forwards: { starters: 6, max: 10 }, defense: { starters: 4, max: 8 }, goalies: { starters: 1, max: 3 } };
      const fStarters = rosterSettings.forwards?.starters ?? 6;
      const dStarters = rosterSettings.defense?.starters ?? 4;
      const gStarters = rosterSettings.goalies?.starters ?? 1;

      // Choose the pick (functions/draftChoice.js: tiers, then the queue, then value). Ranking by points alone
      // is what stalled drafts: the limit rules were only a veto, so a bot could spend its slack on the highest
      // scorer and arrive at its final pick short in two positions.
      const choice = chooseFromPool({ pool, draftData: txDraftData, pickerUid: currentPickerId, league: leagueData, queue });
      if (!choice) {
        console.error(`[Draft Engine] League ${leagueId}: no undrafted players remain; cannot advance the draft.`);
        return;
      }
      const { counts } = choice;
      const fCount = counts.F;
      const dCount = counts.D;
      const gCount = counts.G;
      // Rosters store the bare player id. An unresolved player used to be silently counted as a forward,
      // skewing the very counts the tiers depend on; it is now logged.
      if (choice.unresolved.length > 0) {
        console.warn(
          `[Draft Engine] League ${leagueId}: ${choice.unresolved.length} roster player(s) not found in ` +
          `pwhl_players for ${currentPickerId} (${choice.unresolved.join(', ')}); position counts may be short.`
        );
      }
      if (choice.tier !== TIER_NAMES[0]) {
        console.warn(
          `[Draft Engine] League ${leagueId}: no pick satisfied the strict roster rules for ` +
          `${currentPickerId} (F ${fCount}/${fStarters}, D ${dCount}/${dStarters}, G ${gCount}/${gStarters}, ` +
          `${choice.picksRemaining} pick(s) left). Falling back to "${choice.tier}" rather than stalling the draft.`
        );
      }
      if (choice.forced) {
        console.log(
          `[Draft Engine] ${currentPickerId} forced to a needed position ` +
          `(need F${choice.need.F} D${choice.need.D} G${choice.need.G}, ${choice.picksRemaining} pick(s) left)`
        );
      }
      const chosenPlayer = choice.player;

      // Picks and rosters hold the bare player id, never the "<seasonId>_<playerId>" doc id.
      const chosenPlayerId = String(chosenPlayer.player_id ?? chosenPlayer.id);
      const chosenPlayerName = chosenPlayer.name || `${chosenPlayer.first_name || ""} ${chosenPlayer.last_name || ""}`.trim() || chosenPlayerId;

      console.log(`[Draft Engine] ${currentPickerId} picks${choice.fromQueue ? " from the queue" : ""}: ${chosenPlayerName} (${chosenPlayerId})`);

      // Calculate next pick sequencing details
      const N = txDraftData.draftOrder ? txDraftData.draftOrder.length : (txDraftData.draft_order ? txDraftData.draft_order.length : 8);
      const draftOrder = txDraftData.draftOrder || txDraftData.draft_order || [];
      const txPickIndex = txDraftData.currentPickIndex !== undefined ? txDraftData.currentPickIndex : (txDraftData.current_pick_index || 0);
      const txRound = txDraftData.currentRound !== undefined ? txDraftData.currentRound : (txDraftData.current_round || 1);

      const nextPickIndex = txPickIndex + 1;
      
      const maxRounds = (rosterSettings.bench ?? 4) + 
                        (rosterSettings.forwards?.starters ?? 6) + 
                        (rosterSettings.defense?.starters ?? 4) + 
                        (rosterSettings.goalies?.starters ?? 1);
      const totalPicks = maxRounds * N;

      const systemTimeMs = await getSystemDate();
      const systemTimestamp = Timestamp.fromMillis(systemTimeMs);

      // Create new pick entry
      const newPickEntry = {
        round: txRound,
        pickNumber: nextPickIndex,
        userId: currentPickerId,
        playerId: chosenPlayerId,
        player_id: chosenPlayerId,
        position: chosenPlayer.pos,
        timestamp: systemTimestamp
      };

      const updatedPicks = [...picks, newPickEntry];

      // Update active rosters
      const txActiveRosters = { ...activeRosters };
      txActiveRosters[currentPickerId] = [...(txActiveRosters[currentPickerId] || []), chosenPlayerId];

      // Next picker in snake sequencing
      let nextRound = txRound;
      let nextTeamOnClock = null;
      let nextStatus = 'active';

      if (nextPickIndex >= totalPicks) {
        nextStatus = 'completed';
      } else {
        nextRound = Math.floor(nextPickIndex / N) + 1;
        const pos = nextPickIndex % N;
        if (nextRound % 2 !== 0) {
          nextTeamOnClock = draftOrder[pos];
        } else {
          nextTeamOnClock = draftOrder[(N - 1) - pos];
        }
      }

      const nextDeadline = Timestamp.fromMillis(systemTimeMs + 60000);

      // Prepare schema updates (supports both camelCase and snake_case schemas)
      const draftUpdates = {
        picks: updatedPicks,
        status: nextStatus
      };

      if (txDraftData.currentTeamOnClock !== undefined) {
        draftUpdates.currentTeamOnClock = nextTeamOnClock || currentPickerId;
        draftUpdates.currentPickIndex = nextPickIndex;
        draftUpdates.currentRound = nextRound;
        draftUpdates.pickDeadline = nextDeadline;
        draftUpdates.activeRosters = txActiveRosters;
      }
      if (txDraftData.current_pick_owner_id !== undefined) {
        draftUpdates.current_pick_owner_id = nextTeamOnClock || currentPickerId;
        draftUpdates.current_pick_index = nextPickIndex;
        draftUpdates.current_round = nextRound;
        draftUpdates.pick_deadline = nextDeadline;
        draftUpdates.active_rosters = txActiveRosters;
      }

      transaction.update(docRef, draftUpdates);

      // Assign the player to the team's roster under the subcollection (and sync active/bench rosters)
      if (botTeam && txBotTeamSnap) {
        const txBotTeam = txBotTeamSnap.exists ? txBotTeamSnap.data() : botTeam;

        const currentRoster = txBotTeam.players || [];
        const activePlayersList = txBotTeam.activePlayers || [];
        const benchPlayersList = txBotTeam.benchPlayers || [];

        const chosenPlayerPos = normalizePosition(chosenPlayer.position || chosenPlayer.pos || 'F');
        const posCount = chosenPlayerPos === 'F' ? fCount :
                         chosenPlayerPos === 'D' ? dCount :
                         gCount;

        const startersLimit = chosenPlayerPos === 'F' ? fStarters :
                              chosenPlayerPos === 'D' ? dStarters :
                              gStarters;

        if (posCount >= startersLimit) {
          benchPlayersList.push(chosenPlayerId);
        } else {
          activePlayersList.push(chosenPlayerId);
        }

        transaction.update(teamDocRef, {
          players: [...currentRoster, chosenPlayerId],
          activePlayers: activePlayersList,
          benchPlayers: benchPlayersList
        });
      }

      // If draft is completed, activate league
      if (nextStatus === 'completed') {
        transaction.update(txLeagueRef, { status: 'active' });
      }
    });

  } catch (error) {
    console.error(`[Draft Engine] Error running auto-draft transaction:`, error);
  } finally {
    processingDrafts.delete(processKey);
  }
}

// 7. Draft engine triggers.
//
// These replace two module-scope collectionGroup().onSnapshot() listeners. A
// listener opened at module scope is unreliable here: it attaches to whichever
// instance happens to be warm — production logs showed `deactivateSimulation`,
// a callable unrelated to drafting, holding it and reading every draft document
// — and 2nd Gen throttles CPU between requests and scales to zero, so there may
// be no instance holding it when a pick needs processing. Every warm instance
// also opened its own copy, and the processingDrafts guard is per-instance.
//
// An event trigger runs on the write itself, so delivery no longer depends on
// an instance happening to be alive. Duplicate deliveries are safe: the handler
// re-reads inside a transaction and returns unless status is still "active" and
// the picker is unchanged.
//
// The former draft_state listener is not reproduced. Nothing in the codebase
// reads or writes that collection, and production logs showed it at Doc count: 0.
const draftTriggerOptions = {
  region: "us-central1",
  memory: "512MiB",
  timeoutSeconds: 540,
};

async function onDraftWritten(event) {
  const after = event.data?.after;
  // Deletions are ignored, matching the previous listener, which acted only on
  // "added" and "modified" changes.
  if (!after || !after.exists) return;
  // A pick leaves every team's queue (functions/draftRoom.js). First, before the engine's 3-second wait.
  const queueLeagueRef = after.ref.parent.parent;
  if (queueLeagueRef && queueLeagueRef.parent.id === "fantasy_leagues") {
    try {
      await draftRoom.removeDraftedFromQueues(queueLeagueRef, event.data?.before?.data(), after.data());
    } catch (err) {
      console.error(`[Draft queue] League ${queueLeagueRef.id}: could not remove drafted players from queues:`, err);
    }
  }
  try {
    await handleDraftStateChange(after);
  } catch (err) {
    console.error("[Draft Engine] draft write handler failed:", err);
  }

  // When the draft finishes, build the regular-season schedule. Both the client
  // (human last pick) and the server (bot last pick) mark the draft doc
  // 'completed', so this one transition covers both. Kept separate from the
  // draft engine so a schedule failure can never affect a pick.
  const before = event.data?.before;
  const justCompleted = after.data()?.status === "completed" &&
    (!before || !before.exists || before.data()?.status !== "completed");
  const leagueRef = after.ref.parent.parent;
  if (justCompleted && leagueRef && leagueRef.parent.id === "fantasy_leagues") {
    try {
      const nowMs = await getSystemDate(leagueRef.id);
      const result = await generateLeagueSchedule(db, leagueRef.id, nowMs);
      console.log(`[Schedule] League ${leagueRef.id}: ${result.status}${result.reason ? ` (${result.reason})` : ""}`);
    } catch (err) {
      console.error(`[Schedule] League ${leagueRef.id}: schedule generation failed:`, err);
    }
  }
}

exports.onDraftStateWritten = onDocumentWritten(
  { ...draftTriggerOptions, document: "fantasy_leagues/{leagueId}/draft/{docId}" },
  onDraftWritten
);

// Legacy path. `fantasy_leagues` is current, but the old collectionGroup
// listener matched any parent and handleDraftStateChange still resolves the
// parent collection from the document path, so this preserves that reach.
// Safe to delete once no drafts remain under `leagues/`.
exports.onLegacyDraftStateWritten = onDocumentWritten(
  { ...draftTriggerOptions, document: "leagues/{leagueId}/draft/{docId}" },
  onDraftWritten
);

/**
 * Computes fantasy points for all players from a single game summary and aggregates them into dayMap.
 */
function calculateSummaryFantasyPoints(summary, scoringRules, defaultScoring, playersPosMap, dayMap) {
  const scoringPlays = Array.isArray(summary.goals) ? summary.goals : [];
  const assistCounts = {};
  const goalCounts = {};

  scoringPlays.forEach(goal => {
    const isPP = goal.power_play === "1" || goal.power_play === 1;
    const isSH = goal.short_handed === "1" || goal.short_handed === 1;
    if (goal.goal_scorer?.player_id) {
      const scorerId = String(goal.goal_scorer.player_id);
      if (!goalCounts[scorerId]) goalCounts[scorerId] = { ppGoals: 0, shGoals: 0 };
      const g = goalCounts[scorerId];
      if (isPP) g.ppGoals++;
      if (isSH) g.shGoals++;
    }
    [goal.assist1_player, goal.assist2_player].forEach(a => {
      if (!a?.player_id) return;
      const assistId = String(a.player_id);
      if (!assistCounts[assistId]) assistCounts[assistId] = { assists: 0, ppAssists: 0, shAssists: 0 };
      const obj = assistCounts[assistId];
      obj.assists++;
      if (isPP) obj.ppAssists++;
      if (isSH) obj.shAssists++;
    });
  });

  const homeSkaters = summary.home_team_lineup?.players || [];
  const visitorSkaters = summary.visitor_team_lineup?.players || [];
  [...homeSkaters, ...visitorSkaters].forEach(player => {
    const id = String(player.player_id);
    if (!id) return;

    const goals = parseInt(player.goals || 0);
    const shots = parseInt(player.shots_on || player.shots || 0);
    const blocks = parseInt(player.shots_blocked_by_player || player.shots_blocked || 0);
    const hits = parseInt(player.hits || 0);
    
    let plusMinus = 0;
    const pm = player.plusminus;
    if (pm !== undefined && pm !== null && pm !== "") {
      plusMinus = parseInt(pm, 10) || 0;
    }

    let assists = 0;
    let ppPoints = 0;
    let shPoints = 0;

    const assistObj = assistCounts[id];
    if (assistObj) {
      assists += assistObj.assists;
      ppPoints += assistObj.ppAssists;
      shPoints += assistObj.shAssists;
    }

    const goalObj = goalCounts[id];
    if (goalObj) {
      ppPoints += goalObj.ppGoals;
      shPoints += goalObj.shGoals;
    }

    let pts = 0;
    const matrix = scoringRules.skaters || defaultScoring.skaters;
    pts += goals * (matrix.goals || 0);
    pts += assists * (matrix.assists || 0);
    pts += plusMinus * (matrix.plusMinus || 0);
    pts += ppPoints * (matrix.ppp || 0);
    pts += shPoints * (matrix.shp || 0);
    pts += shots * (matrix.sog || 0);
    pts += hits * (matrix.hits || 0);
    pts += blocks * (matrix.blocks || 0);

    const mockPos = id.startsWith("pwhl_") ? (id.startsWith("pwhl_12") || id.startsWith("pwhl_13") || id.startsWith("pwhl_14") ? "G" : (id.startsWith("pwhl_8") || id.startsWith("pwhl_9") || id.startsWith("pwhl_10") || id.startsWith("pwhl_11") ? "D" : "F")) : null;
    const pos = playersPosMap[id] || mockPos || "F";
    if (pos === "D" || pos === "Defense") {
      pts += (goals + assists) * (matrix.defensePoints || 0);
    }

    dayMap[id] = (dayMap[id] || 0) + pts;
  });

  const homeGoalies = summary.goalies?.home || [];
  const visitorGoalies = summary.goalies?.visitor || [];
  
  const gameGoaliesMap = {};
  [...homeGoalies, ...visitorGoalies].forEach(goalie => {
    const id = String(goalie.player_id);
    if (!id) return;
    
    let secs = parseInt(goalie.seconds || goalie.secs || 0);
    if (!secs && goalie.secs_mmss && goalie.secs_mmss.includes(":")) {
      const [m, s] = goalie.secs_mmss.split(":").map(Number);
      secs = m * 60 + s;
    }

    if (!gameGoaliesMap[id]) {
      gameGoaliesMap[id] = {
        saves: parseInt(goalie.saves || 0),
        goalsAgainst: parseInt(goalie.goals_against || 0),
        wins: parseInt(goalie.win || 0),
        overtimeLosses: parseInt(goalie.ot_loss || 0),
        shutouts: parseInt(goalie.shutout || 0),
        timeOnIce: secs
      };
    } else {
      const existing = gameGoaliesMap[id];
      existing.saves += parseInt(goalie.saves || 0);
      existing.goalsAgainst += parseInt(goalie.goals_against || 0);
      existing.wins = Math.max(existing.wins, parseInt(goalie.win || 0));
      existing.overtimeLosses = Math.max(existing.overtimeLosses, parseInt(goalie.ot_loss || 0));
      existing.shutouts = Math.max(existing.shutouts, parseInt(goalie.shutout || 0));
      existing.timeOnIce += secs;
    }
  });

  for (const [id, stats] of Object.entries(gameGoaliesMap)) {
    if (stats.timeOnIce > 0 || stats.saves > 0 || stats.goalsAgainst > 0) {
      let pts = 0;
      const matrix = scoringRules.goalies || defaultScoring.goalies;
      pts += stats.wins * (matrix.wins || 0);
      pts += stats.overtimeLosses * (matrix.otl || 0);
      pts += stats.goalsAgainst * (matrix.ga || 0);
      pts += stats.saves * (matrix.saves || 0);
      pts += stats.shutouts * (matrix.shutouts || 0);

      dayMap[id] = (dayMap[id] || 0) + pts;
    }
  }
}

/**
 * Searches the daily_lineups subcollection of a team for the most recent document
 * before the given date.
 */
async function findMostRecentPreviousLineup(leagueId, teamId, currentDate) {
  const currentDateStr = getLocalDateStr(currentDate);
  try {
    const prevSnap = await db.collection("fantasy_leagues").doc(leagueId)
      .collection("teams").doc(teamId)
      .collection("daily_lineups")
      .where("date", "<", currentDateStr)
      .orderBy("date", "desc")
      .limit(1)
      .get();

    if (!prevSnap.empty) {
      const data = prevSnap.docs[0].data();
      if (data && data.activeLineup) {
        return data.activeLineup;
      }
    }
  } catch (err) {
    console.error(`[Game Loop] Error finding previous lineup for team ${teamId} before ${currentDateStr}:`, err);
  }
  return {}; // Default to empty active lineup (score 0)
}

/**
 * Generates daily lineups for ALL teams in a league for a given date.
 * For each team, copies the most recent previous daily lineup.
 * If no previous lineup exists, builds a default from the team's players array.
 * 
 * @param {string} leagueId - Fantasy league ID
 * @param {string} dateStr - The date in "YYYY-MM-DD" format
 * @param {Object} [rosterSettings] - League roster settings
 * @param {Object} [playersPosMap] - Player position map { playerId: pos }
 */
async function generateDailyLineupsForAllTeams(leagueId, dateStr, rosterSettings = null, playersPosMap = null) {
  const teamsSnap = await db.collection("fantasy_leagues").doc(leagueId).collection("teams").get();
  if (teamsSnap.empty) return;

  // If no position map provided, build one
  if (!playersPosMap) {
    playersPosMap = {};
    const playersSnap = await db.collection("pwhl_players").get();
    playersSnap.forEach(pDoc => {
      const p = pDoc.data();
      const id = p.player_id || p.id || pDoc.id.split("_")[1];
      if (id) {
        playersPosMap[id.toString()] = normalizePosition(p.position);
      }
    });
  }

  const defaultRosterSettings = {
    forwards: { starters: 6, max: 10 },
    defense: { starters: 4, max: 8 },
    goalies: { starters: 1, max: 3 },
    bench: 4
  };
  const settings = rosterSettings || defaultRosterSettings;
  const fLimit = settings.forwards?.starters ?? 6;
  const dLimit = settings.defense?.starters ?? 4;
  const gLimit = settings.goalies?.starters ?? 1;

  let batch = db.batch();
  let batchCount = 0;

  for (const teamDoc of teamsSnap.docs) {
    const teamId = teamDoc.id;
    const lineupRef = db.collection("fantasy_leagues").doc(leagueId)
      .collection("teams").doc(teamId)
      .collection("daily_lineups").doc(dateStr);

    // Check if this team already has a lineup for this date
    const existingSnap = await lineupRef.get();
    let isAutoEmpty;
    if (existingSnap.exists) {
      const existingData = existingSnap.data();
      const existingLineup = existingData?.activeLineup || {};
      isAutoEmpty = existingData?.source === "auto" && Object.keys(existingLineup).length === 0;
      if (!isAutoEmpty) {
        continue; // Don't overwrite user-set or populated lineups
      }
    }

    // Try to copy from the most recent previous lineup
    let activeLineup = null;
    let bench = null;

    try {
      const prevSnap = await db.collection("fantasy_leagues").doc(leagueId)
        .collection("teams").doc(teamId)
        .collection("daily_lineups")
        .where("date", "<", dateStr)
        .orderBy("date", "desc")
        .limit(1)
        .get();

      if (!prevSnap.empty) {
        const prevData = prevSnap.docs[0].data();
        activeLineup = prevData.activeLineup || null;
        bench = prevData.bench || [];
      }
    } catch (err) {
      console.error(`[DailyLineup] Error reading previous lineup for team ${teamId}:`, err);
    }

    const teamData = teamDoc.data();
    const allPlayerIds = (teamData.players || []).map(p => String(typeof p === 'object' && p !== null ? (p.id || p.player_id || p) : p));

    // If no previous lineup, or if the copied lineup is empty but the team now has players
    if (!activeLineup || Object.keys(activeLineup).length === 0) {
      if (allPlayerIds.length > 0) {
        activeLineup = {};
        bench = [];
        let fc = 0, dc = 0, gc = 0;

        for (const pId of allPlayerIds) {
          const pos = playersPosMap[pId] || 'F';
          if (pos === 'F' && fc < fLimit) { fc++; activeLineup[`F${fc}`] = pId; }
          else if (pos === 'D' && dc < dLimit) { dc++; activeLineup[`D${dc}`] = pId; }
          else if (pos === 'G' && gc < gLimit) { gc++; activeLineup[`G${gc}`] = pId; }
          else { bench.push(pId); }
        }
      }
    }

    if (!activeLineup) {
      activeLineup = {};
    }
    if (!bench) {
      bench = [];
    }

    // Bot lineup game-day optimization: swap bench players who have a game today
    // with active players in the same position who do NOT have a game today.
    const teamData2 = teamDoc.data();
    const ownerId = teamData2.ownerId;
    let isBotTeam = teamData2.isTestNode === true;
    if (!isBotTeam && ownerId) {
      try {
        const ownerSnap = await db.collection("users").doc(ownerId).get();
        if (ownerSnap.exists && ownerSnap.data().isBot === true) {
          isBotTeam = true;
        }
      } catch (_) { /* ignore */ }
    }

    if (isBotTeam && activeLineup && bench && bench.length > 0) {
      try {
        // Fetch today's PWHL games to find which teams play
        const todaysTeamIds = new Set();
        const todayGamesSnap = await db.collection("pwhl_games").get();
        todayGamesSnap.forEach(gDoc => {
          const g = gDoc.data();
          const gd = g.date_played || g.date;
          if (!gd) return;
          // Compare date string directly (YYYY-MM-DD prefix match)
          const gdNorm = String(gd).slice(0, 10);
          if (gdNorm === dateStr) {
            if (g.home_team) todaysTeamIds.add(String(g.home_team));
            if (g.visiting_team) todaysTeamIds.add(String(g.visiting_team));
          }
        });

        if (todaysTeamIds.size > 0) {
          // Build a map of player -> PWHL team
          const playerTeamMap = {};
          const pSnap = await db.collection("pwhl_players").get();
          pSnap.forEach(pd => {
            const p = pd.data();
            const pid = String(p.player_id || p.id || pd.id.split("_")[1]);
            const tid = String(p.current_team_id || p.team_id || "");
            if (pid && tid) playerTeamMap[pid] = tid;
          });

          const hasGameToday = (pId) => todaysTeamIds.has(playerTeamMap[pId] || "");

          // Try to swap bench players (who have a game) with active players (who don't)
          for (let bi = bench.length - 1; bi >= 0; bi--) {
            const benchPId = bench[bi];
            if (!hasGameToday(benchPId)) continue;
            const benchPos = playersPosMap[benchPId] || 'F';

            // Find an active slot with the same position whose player has NO game today
            for (const [slot, activePId] of Object.entries(activeLineup)) {
              if (!activePId) continue;
              const activePos = playersPosMap[activePId] || 'F';
              if (activePos !== benchPos) continue;
              if (hasGameToday(activePId)) continue;

              // Swap
              activeLineup[slot] = benchPId;
              bench[bi] = activePId;
              break;
            }
          }
        }
      } catch (botErr) {
        console.error(`[DailyLineup] Bot optimization error for team ${teamId}:`, botErr);
      }
    }

    batch.set(lineupRef, {
      date: dateStr,
      activeLineup: activeLineup,
      bench: bench || [],
      source: "auto"
    });

    batchCount++;
    if (batchCount >= 490) {
      await batch.commit();
      batch = db.batch();
      batchCount = 0;
    }
  }

  if (batchCount > 0) {
    await batch.commit();
  }

  console.log(`[DailyLineup] Generated daily lineups for ${teamsSnap.size} teams on ${dateStr}`);
}

/**
 * Helper to get active lineup for a team on a specific date, falling back to previous if missing.
 */
async function getTeamLineupForDate(leagueId, teamId, date, teamLineupsCache) {
  const dateStr = getLocalDateStr(date);
  const cacheKey = `${teamId}_${dateStr}`;
  if (teamLineupsCache[cacheKey] !== undefined) {
    return teamLineupsCache[cacheKey];
  }

  try {
    const lineupDoc = await db.collection("fantasy_leagues").doc(leagueId)
      .collection("teams").doc(teamId)
      .collection("daily_lineups").doc(dateStr).get();

    if (lineupDoc.exists) {
      const data = lineupDoc.data();
      if (data && data.activeLineup) {
        teamLineupsCache[cacheKey] = data.activeLineup;
        return data.activeLineup;
      }
    }
  } catch (err) {
    console.error(`[Game Loop] Error loading lineup for team ${teamId} on ${dateStr}:`, err);
  }

  // Fallback to the most recent previous daily lineup
  const prevLineup = await findMostRecentPreviousLineup(leagueId, teamId, date);
  teamLineupsCache[cacheKey] = prevLineup;
  return prevLineup;
}

/**
 * Gets the fantasy points generated by all players on a specific date, using cache.
 */
async function getDailyPointsForDate(date, boundsStart, boundsEnd, scoringRules, defaultScoring, playersPosMap, weeklyDailyPointsCache, allGames, allSummaries) {
  const dateStr = getLocalDateStr(date);
  if (weeklyDailyPointsCache[dateStr]) {
    return weeklyDailyPointsCache[dateStr];
  }

  const dayMap = {};

  // Find games on this specific date
  const dailyGames = allGames.filter(game => {
    const gDateStr = game.date_played || game.date;
    if (!gDateStr) return false;
    const gDate = parseDateSafe(gDateStr);
    return getLocalDateStr(gDate) === dateStr && (game.status === "4" || game.status === "3");
  });

  dailyGames.forEach(game => {
    const summary = allSummaries[game.game_id || game.id];
    if (summary) {
      calculateSummaryFantasyPoints(summary, scoringRules, defaultScoring, playersPosMap, dayMap);
    }
  });

  weeklyDailyPointsCache[dateStr] = dayMap;
  return dayMap;
}

function getLocalDateStr(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getPSTDateStr(date) {
  if (!date) return "";
  const d = typeof date === "string" ? new Date(date) : date;
  try {
    return new Intl.DateTimeFormat("sv-SE", {
      timeZone: "America/Los_Angeles",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).format(d);
  } catch (e) {
    return getLocalDateStr(d);
  }
}

/**
 * Safe date parser: avoids UTC midnight shift when parsing bare "YYYY-MM-DD" strings.
 * Parses them as local noon instead.
 */
function parseDateSafe(dateStr) {
  if (!dateStr) return new Date();
  const s = String(dateStr);
  if (s.includes('T') || s.includes(' ')) return new Date(s);
  const parts = s.split('-').map(Number);
  if (parts.length === 3) return new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0);
  return new Date(s);
}

function normalizePosition(posStr) {
  if (!posStr) return 'F';
  const up = String(posStr).toUpperCase().trim();
  if (['C', 'RW', 'LW', 'F', 'FORWARD', 'FORWARDS'].includes(up)) return 'F';
  if (['D', 'RD', 'LD', 'DEFENSE', 'DEFENSEMAN', 'DEFENSEMEN'].includes(up)) return 'D';
  if (['G', 'GOALIE', 'GOALTENDER', 'GOALIES'].includes(up)) return 'G';
  return 'F';
}

/**
 * Cloud Function triggered when the central Time Travel clock updates.
 * Recalculates player statistics up to the new warp date, culls weekly game stats,
 * and handles weekly H2H matchup finalization and standing records.
 */
exports.onSimulationStateWritten = onDocumentWritten({
  document: "admin_settings/simulation_state",
  memory: "512MiB",
  timeoutSeconds: 300
}, async (event) => {
  const snapshot = event.data;
  if (!snapshot) return null;

  const beforeData = snapshot.before.exists ? snapshot.before.data() : null;
  const afterData = snapshot.after.exists ? snapshot.after.data() : null;
  if (!afterData) return null;

  const oldDateStr = beforeData ? beforeData.current_simulated_date : null;
  const newDateStr = afterData.current_simulated_date;

  // Exit early if simulated date hasn't changed
  if (oldDateStr === newDateStr) return null;
  
  const newDate = newDateStr ? new Date(newDateStr) : new Date();
  const oldDate = oldDateStr 
    ? new Date(oldDateStr) 
    : (() => {
        const d = new Date(newDate);
        d.setDate(d.getDate() - 1);
        return d;
      })();

  console.log(`[Game Loop] Time warp detected: ${oldDate.toISOString()} ➜ ${newDate.toISOString()}`);

  // 2. Fetch all active fantasy leagues first to optimize season crunching
  const leaguesSnap = await db.collection("fantasy_leagues").where("status", "in", ["active", "active_full"]).get();
  if (leaguesSnap.empty) {
    console.log("[Game Loop] No active leagues found to process.");
    return null;
  }

  const weeklyDailyPointsCache = {};
  const teamLineupsCache = {};

  // Pre-fetch all games and summaries for in-memory caching
  const gamesSnap = await db.collection("pwhl_games").get();
  const allGames = [];
  gamesSnap.forEach(doc => {
    allGames.push({ id: doc.id, ...doc.data() });
  });

  // Pre-fetch only game summaries in a 4-week window around the simulation dates to avoid OOM
  const gameIdsNeeded = new Set();
  const minStartDate = new Date(oldDate);
  minStartDate.setDate(minStartDate.getDate() - 14);
  const maxEndDate = new Date(newDate);
  maxEndDate.setDate(maxEndDate.getDate() + 14);

  allGames.forEach(game => {
    const gDateStr = game.date_played || game.date;
    if (!gDateStr) return;
    const gDate = parseDateSafe(gDateStr);
    if (gDate >= minStartDate && gDate <= maxEndDate) {
      gameIdsNeeded.add(String(game.game_id || game.id));
    }
  });

  const allSummaries = {};
  if (gameIdsNeeded.size > 0) {
    const gameIdsArray = Array.from(gameIdsNeeded);
    const chunks = [];
    for (let i = 0; i < gameIdsArray.length; i += 30) {
      chunks.push(gameIdsArray.slice(i, i + 30));
    }
    for (const chunk of chunks) {
      const refs = chunk.map(id => db.collection("pwhl_game_summaries").doc(id));
      const snaps = await db.getAll(...refs);
      snaps.forEach(snap => {
        if (snap.exists) {
          allSummaries[snap.id] = snap.data();
        }
      });
    }
  }

  // Collect unique season IDs from active leagues
  const activeSeasonIds = new Set();
  leaguesSnap.docs.forEach(doc => {
    const data = doc.data();
    if (data.season_id) {
      activeSeasonIds.add(String(data.season_id));
    }
  });
  // Fallback to "1" if empty (for tests or backward compatibility)
  if (activeSeasonIds.size === 0) {
    activeSeasonIds.add("1");
  }

  console.log(`[Game Loop] Crunching stats for active seasons: ${Array.from(activeSeasonIds).join(", ")}`);
  for (const sId of activeSeasonIds) {
    await crunchStatsAndFantasyPoints(sId, newDate);
  }

  const defaultScoring = {
    skaters: {
      goals: 2, assists: 1, plusMinus: 0.5, ppp: 0.5, shp: 0.5, sog: 0.1, hits: 0.1, blocks: 0.5, defensePoints: 0.5
    },
    goalies: {
      wins: 4, otl: 1, ga: -2, saves: 0.2, shutouts: 3
    }
  };

  // Fetch all players for position info
  const playersSnap = await db.collection("pwhl_players").get();
  const playersPosMap = {};
  playersSnap.forEach(pDoc => {
    const p = pDoc.data();
    const id = p.player_id || p.id || pDoc.id.split("_")[1];
    if (id) {
      playersPosMap[id.toString()] = normalizePosition(p.position);
    }
  });

  for (const leagueDoc of leaguesSnap.docs) {
    const leagueId = leagueDoc.id;
    const leagueData = leagueDoc.data();
    const scoringRules = leagueData.scoringSettings || defaultScoring;

    let currentWeek = leagueData.currentWeek || 1;

    const seasonId = leagueData.season_id ? String(leagueData.season_id) : '5';
    let weeks = [];
    try {
      const seasonSnap = await db.collection("pwhl_seasons").doc(seasonId).get();
      if (seasonSnap.exists && seasonSnap.data().weeks) {
        weeks = seasonSnap.data().weeks;
      }
    } catch (err) {
      console.error(`Error loading weeks for season ${seasonId}:`, err);
    }

    // Week boundaries are data, not something to guess at. This previously fell
    // back to a hardcoded 2024-01-01 epoch with fixed 7-day blocks, so a season
    // missing its week map produced confidently wrong dates — matchups settling
    // on the wrong days, or never settling — with nothing logged. Skip the
    // league loudly instead; generateWeeksList() is what populates this.
    if (!Array.isArray(weeks) || weeks.length === 0) {
      console.error(
        `[Game Loop] League ${leagueId} skipped: season ${seasonId} has no \`weeks\` array ` +
        `(pwhl_seasons/${seasonId}). Run the season sync so generateWeeksList() populates it.`
      );
      continue;
    }

    const getWeekBounds = (weekNum) => {
      const wk = weeks.find(w => w.week === weekNum);
      if (wk) {
        return {
          start: new Date(wk.start),
          end: new Date(wk.end),
          isOffWeek: !!wk.isOffWeek
        };
      }
      // Unknown week: report it rather than inventing boundaries.
      console.error(
        `[Game Loop] League ${leagueId}: season ${seasonId} has no entry for week ${weekNum}. ` +
        `Known weeks: ${weeks.map(x => x.week).join(", ") || "none"}.`
      );
      return null;
    };

    let bounds = getWeekBounds(currentWeek);
    if (!bounds) continue;

    // A. Finalize past weeks sequentially
    while (newDate.getTime() >= bounds.end.getTime()) {
      const w = currentWeek;

      if (bounds.isOffWeek) {
        console.log(`[Game Loop] Week ${w} is an Off Week for league ${leagueId}. Skipping H2H finalization.`);
      } else {
        console.log(`[Game Loop] Finalizing Week ${w} (from ${bounds.start.toISOString()} to ${bounds.end.toISOString()}) for league ${leagueId}`);

        // Fetch all teams for this league
        const teamsSnap = await db.collection("fantasy_leagues").doc(leagueId).collection("teams").get();
        const teams = teamsSnap.docs.map(tDoc => ({ id: tDoc.id, ...tDoc.data() }));

        // Generate date objects for Mon-Sun of the week
        const dates = [];
        const current = new Date(bounds.start);
        while (current < bounds.end) {
          dates.push(new Date(current));
          current.setDate(current.getDate() + 1);
        }

        // Initialize score totals
        const teamScores = {};
        for (const team of teams) {
          teamScores[team.id] = 0.0;
        }

        // Aggregate daily scores day-by-day
        for (const d of dates) {
          const dailyPoints = await getDailyPointsForDate(d, bounds.start, bounds.end, scoringRules, defaultScoring, playersPosMap, weeklyDailyPointsCache, allGames, allSummaries);

          for (const team of teams) {
            const activeLineup = await getTeamLineupForDate(leagueId, team.id, d, teamLineupsCache);
            let dayScore = 0.0;
            Object.values(activeLineup).forEach(pId => {
              if (pId) {
                const pts = dailyPoints[pId] || 0.0;
                dayScore += pts;
              }
            });
            teamScores[team.id] += dayScore;
          }
        }

        // Round scores
        for (const team of teams) {
          teamScores[team.id] = Math.round(teamScores[team.id] * 100) / 100;
        }

        const matchupsSnap = await db.collection("fantasy_leagues").doc(leagueId).collection("matchups").where("week", "==", w).get();
        const teamRecordsUpdates = {};

        const getRecordObj = (id) => {
          if (!teamRecordsUpdates[id]) {
            const t = teams.find(team => team.id === id) || {};
            teamRecordsUpdates[id] = {
              wins: t.wins || 0,
              losses: t.losses || 0,
              ties: t.ties || 0,
              points: t.points || 0
            };
          }
          return teamRecordsUpdates[id];
        };

        const txBatch = db.batch();

        for (const mDoc of matchupsSnap.docs) {
          const matchup = mDoc.data();
          const homeScore = teamScores[matchup.homeTeamId] || 0.0;
          const awayScore = teamScores[matchup.awayTeamId] || 0.0;

          // A tie needs no flag: the trailing else below and the winnerId
          // ternary both treat "neither won" as the tie case.
          let homeWin = false, awayWin = false;
          if (homeScore > awayScore) {
            homeWin = true;
          } else if (awayScore > homeScore) {
            awayWin = true;
          }

          const rHome = getRecordObj(matchup.homeTeamId);
          const rAway = getRecordObj(matchup.awayTeamId);

          rHome.points += homeScore;
          rAway.points += awayScore;

          if (homeWin) {
            rHome.wins++;
            rAway.losses++;
          } else if (awayWin) {
            rAway.wins++;
            rHome.losses++;
          } else {
            rHome.ties++;
            rAway.ties++;
          }

          txBatch.update(mDoc.ref, {
            homeScore: homeScore,
            awayScore: awayScore,
            status: "completed",
            winnerId: homeWin ? matchup.homeTeamId : (awayWin ? matchup.awayTeamId : "TIE"),
            updatedAt: Timestamp.fromMillis(Date.now())
          });
        }

        for (const [tId, rec] of Object.entries(teamRecordsUpdates)) {
          const teamRef = db.collection("fantasy_leagues").doc(leagueId).collection("teams").doc(tId);
          txBatch.update(teamRef, {
            wins: rec.wins,
            losses: rec.losses,
            ties: rec.ties,
            points: Math.round(rec.points * 100) / 100
          });
        }

        await txBatch.commit();
      }

      currentWeek++;
      await db.collection("fantasy_leagues").doc(leagueId).update({
        currentWeek: currentWeek
      });

      bounds = getWeekBounds(currentWeek);
      // Past the last defined week — stop settling rather than guessing further.
      if (!bounds) break;
    }

    // B. Calculate active week score up to cutoff
    const w = currentWeek;
    const liveBounds = getWeekBounds(w);
    if (!liveBounds) continue;

    if (liveBounds.isOffWeek) {
      console.log(`[Game Loop] Current Week ${w} is an Off Week for league ${leagueId}. No live scores to update.`);
    } else {
      console.log(`[Game Loop] Calculating live scores for Week ${w} up to cutoff ${newDate.toISOString()}`);

      // Fetch all teams for this league
      const teamsSnap = await db.collection("fantasy_leagues").doc(leagueId).collection("teams").get();
      const teams = teamsSnap.docs.map(tDoc => ({ id: tDoc.id, ...tDoc.data() }));

      // Generate date objects for Mon-Sun of the week, up to newDate
      const dates = [];
      const current = new Date(liveBounds.start);
      while (current < liveBounds.end && current <= newDate) {
        dates.push(new Date(current));
        current.setDate(current.getDate() + 1);
      }

      // Initialize score totals
      const teamScores = {};
      for (const team of teams) {
        teamScores[team.id] = 0.0;
      }

      // Aggregate daily scores day-by-day
      for (const d of dates) {
        const dailyPoints = await getDailyPointsForDate(d, liveBounds.start, liveBounds.end, scoringRules, defaultScoring, playersPosMap, weeklyDailyPointsCache, allGames, allSummaries);

        for (const team of teams) {
          const activeLineup = await getTeamLineupForDate(leagueId, team.id, d, teamLineupsCache);
          let dayScore = 0.0;
          Object.values(activeLineup).forEach(pId => {
            if (pId) {
              const pts = dailyPoints[pId] || 0.0;
              dayScore += pts;
            }
          });
          teamScores[team.id] += dayScore;
        }
      }

      // Round scores
      for (const team of teams) {
        teamScores[team.id] = Math.round(teamScores[team.id] * 100) / 100;
      }

      const matchupsSnap = await db.collection("fantasy_leagues").doc(leagueId).collection("matchups").where("week", "==", w).get();
      const liveBatch = db.batch();

      for (const mDoc of matchupsSnap.docs) {
        const matchup = mDoc.data();
        const homeScore = teamScores[matchup.homeTeamId] || 0.0;
        const awayScore = teamScores[matchup.awayTeamId] || 0.0;

        liveBatch.update(mDoc.ref, {
          homeScore: homeScore,
          awayScore: awayScore
        });
      }
      await liveBatch.commit();
    }
  }

  return null;
});

/**
 * Finalizes matchup scores, team standings/records, and increments currentWeek for a league.
 * Called by both simulated date advancement and scheduled production crons.
 */
async function finalizeLeagueWeek(leagueId, weekInfo) {
  console.log(`[Finalizer] Finalizing Week ${weekInfo.week} for league ${leagueId}`);

  // Fetch teams
  const teamsSnap = await db.collection("fantasy_leagues").doc(leagueId).collection("teams").get();
  const teams = teamsSnap.docs.map(tDoc => ({ id: tDoc.id, ...tDoc.data() }));

  // Calculate scores for each team using daily_game_stats
  const dailyPointsCache = {};
  const lineupCache = {};
  const positionCache = {}; // "season|player" → position, for the lineup position check
  const seasonCache = {};
  const teamScores = {};

  for (const team of teams) {
    const result = await calculateTeamWeekScore(
      leagueId, team.id,
      new Date(weekInfo.start), new Date(weekInfo.end),
      { dailyPointsCache, lineupCache, positionCache, seasonCache }
    );
    teamScores[team.id] = result.totalScore;
  }

  // Update matchups
  const matchupsSnap = await db.collection("fantasy_leagues").doc(leagueId)
    .collection("matchups").where("week", "==", weekInfo.week).get();

  const teamRecordsUpdates = {};
  const getRecordObj = (id) => {
    if (!teamRecordsUpdates[id]) {
      const t = teams.find(team => team.id === id) || {};
      teamRecordsUpdates[id] = {
        wins: t.wins || 0, losses: t.losses || 0,
        ties: t.ties || 0, points: t.points || 0
      };
    }
    return teamRecordsUpdates[id];
  };

  const txBatch = db.batch();

  for (const mDoc of matchupsSnap.docs) {
    const matchup = mDoc.data();

    // Playoff matchup: scored over its whole round (a round can span several
    // weeks), decided by seed on a tie, and never counted in the standings.
    if (matchup.isPlayoff) {
      let homeScore = teamScores[matchup.homeTeamId] || 0.0;
      let awayScore = teamScores[matchup.awayTeamId] || 0.0;
      if (matchup.roundStart && new Date(matchup.roundStart) < new Date(weekInfo.start)) {
        const range = [new Date(matchup.roundStart), new Date(weekInfo.end)];
        homeScore = (await calculateTeamWeekScore(leagueId, matchup.homeTeamId, ...range, { dailyPointsCache, lineupCache, positionCache, seasonCache })).totalScore;
        awayScore = (await calculateTeamWeekScore(leagueId, matchup.awayTeamId, ...range, { dailyPointsCache, lineupCache, positionCache, seasonCache })).totalScore;
      }
      txBatch.update(mDoc.ref, {
        homeScore, awayScore,
        status: "completed",
        winnerId: playoffWinner(matchup, homeScore, awayScore),
        updatedAt: Timestamp.fromMillis(Date.now())
      });
      continue;
    }

    // A matchup period that began in an earlier calendar week (a short week joined to this one,
    // functions/matchupPeriods.js) is scored over the whole period, like a multi-week playoff round.
    let homeScore = teamScores[matchup.homeTeamId] || 0.0;
    let awayScore = teamScores[matchup.awayTeamId] || 0.0;
    if (matchup.roundStart && new Date(matchup.roundStart) < new Date(weekInfo.start)) {
      const range = [new Date(matchup.roundStart), new Date(weekInfo.end)];
      homeScore = (await calculateTeamWeekScore(leagueId, matchup.homeTeamId, ...range, { dailyPointsCache, lineupCache, positionCache, seasonCache })).totalScore;
      awayScore = (await calculateTeamWeekScore(leagueId, matchup.awayTeamId, ...range, { dailyPointsCache, lineupCache, positionCache, seasonCache })).totalScore;
    }

    let homeWin = false, awayWin = false;
    if (homeScore > awayScore) homeWin = true;
    else if (awayScore > homeScore) awayWin = true;

    const rHome = getRecordObj(matchup.homeTeamId);
    const rAway = getRecordObj(matchup.awayTeamId);

    rHome.points += homeScore;
    rAway.points += awayScore;

    if (homeWin) { rHome.wins++; rAway.losses++; }
    else if (awayWin) { rAway.wins++; rHome.losses++; }
    else { rHome.ties++; rAway.ties++; }

    txBatch.update(mDoc.ref, {
      homeScore, awayScore,
      status: "completed",
      winnerId: homeWin ? matchup.homeTeamId : (awayWin ? matchup.awayTeamId : "TIE"),
      updatedAt: Timestamp.fromMillis(Date.now())
    });
  }

  for (const [tId, rec] of Object.entries(teamRecordsUpdates)) {
    const teamRef = db.collection("fantasy_leagues").doc(leagueId).collection("teams").doc(tId);
    txBatch.update(teamRef, {
      wins: rec.wins, losses: rec.losses,
      ties: rec.ties, points: Math.round(rec.points * 100) / 100
    });
  }

  // Update currentWeek on the league doc inside the same batch
  const leagueRef = db.collection("fantasy_leagues").doc(leagueId);
  txBatch.update(leagueRef, {
    currentWeek: weekInfo.week + 1
  });

  await txBatch.commit();
  console.log(`[Finalizer] Successfully finalized Week ${weekInfo.week} for league ${leagueId}.`);

  // Start or advance the playoffs. A failure here must not undo the settled week.
  try {
    const playoffStep = await afterWeekSettled(db, leagueId, weekInfo.week);
    console.log(`[Playoffs] League ${leagueId}, week ${weekInfo.week}: ${playoffStep}`);
  } catch (err) {
    console.error(`[Playoffs] League ${leagueId}, week ${weekInfo.week}: failed:`, err);
  }
}

/**
 * Scheduled function to settle matchup weeks for all active production leagues.
 * Runs every Monday at 6:00 AM EST (America/New_York).
 */
exports.settleMatchupWeeksScheduled = onSchedule(
  {
    // Hourly: a week settles at the first run after (a) it has ended and (b) every
    // game in it is official. See liveStats.js#ensureWeekOfficial.
    schedule: "0 * * * *",
    timeZone: "America/Los_Angeles",
    region: "us-central1",
    memory: "512MiB",
    timeoutSeconds: 540,
  },
  async (_event) => {
    console.log("[Scheduler] Weekly matchup settlement started...");

    const leaguesSnap = await db.collection("fantasy_leagues")
      .where("status", "in", ["active", "active_full"])
      .get();

    if (leaguesSnap.empty) {
      console.log("[Scheduler] No active leagues to settle.");
      return null;
    }

    console.log(`[Scheduler] Found ${leaguesSnap.size} leagues to inspect.`);
    const now = new Date();
    const weekGates = {};

    for (const leagueDoc of leaguesSnap.docs) {
      const leagueId = leagueDoc.id;
      const leagueData = leagueDoc.data();

      // Skip simulation leagues in the scheduled cron (settled via simulatedDate triggers)
      if (leagueData.isSimulation) {
        console.log(`[Scheduler] Skipping simulation league ${leagueId}.`);
        continue;
      }

      const currentWeek = leagueData.currentWeek || 1;
      const seasonId = await resolveLeagueSeasonId(db, leagueId, leagueData);
      if (!seasonId) continue;

      let weeks = [];
      try {
        const seasonSnap = await db.collection("pwhl_seasons").doc(seasonId).get();
        if (seasonSnap.exists && seasonSnap.data().weeks) {
          weeks = seasonSnap.data().weeks;
        }
      } catch (err) {
        console.error(`[Scheduler] Error loading weeks for season ${seasonId}:`, err);
        continue;
      }

      const weekInfo = weeks.find(w => w.week === currentWeek);
      if (!weekInfo) {
        console.log(`[Scheduler] No week info found for Week ${currentWeek} in league ${leagueId}.`);
        continue;
      }

      const weekEnd = new Date(weekInfo.end);
      if (now.getTime() > weekEnd.getTime()) {
        try {
          if (weekInfo.isOffWeek) {
            console.log(`[Scheduler] Week ${currentWeek} is an Off Week for league ${leagueId}. Advancing currentWeek.`);
            await db.collection("fantasy_leagues").doc(leagueId).update({
              currentWeek: currentWeek + 1
            });
          } else {
            // Gate: never settle on provisional stats. Cached per season-week for this run.
            const gateKey = `${seasonId}:${currentWeek}`;
            if (!weekGates[gateKey]) weekGates[gateKey] = await ensureWeekOfficial(db, weekInfo, now.getTime());
            const gate = weekGates[gateKey];
            if (!gate.ok) {
              const overdue = now.getTime() > weekEnd.getTime() + SETTLE_VALVE_HOURS * 3600 * 1000;
              if (!overdue) {
                console.log(`[Scheduler] Week ${currentWeek} for league ${leagueId} waits: game(s) ${gate.pending.join(", ")} not official yet.`);
                continue;
              }
              // Safety valve: a stuck feed must not freeze every league.
              await db.collection("stat_corrections").doc(`unconfirmed_${seasonId}_${currentWeek}`).set({
                type: "unconfirmed_settlement", seasonId, week: currentWeek, gameIds: gate.pending,
                detectedAt: Timestamp.now(),
                note: `Week ${currentWeek} settled on unconfirmed data: LeagueStat had not confirmed game(s) ${gate.pending.join(", ")} ${SETTLE_VALVE_HOURS} h after the week ended.`
              }, { merge: true });
              console.warn(`[Scheduler] Week ${currentWeek} for league ${leagueId}: settling on unconfirmed data (games ${gate.pending.join(", ")}).`);
            }
            await finalizeLeagueWeek(leagueId, weekInfo);
          }
        } catch (err) {
          console.error(`[Scheduler] Failed to settle Week ${currentWeek} for league ${leagueId}:`, err);
        }
      } else {
        console.log(`[Scheduler] Week ${currentWeek} for league ${leagueId} has not ended yet. Week end: ${weekEnd.toISOString()}`);
      }
    }

    console.log("[Scheduler] Weekly matchup settlement complete.");
    return null;
  });
/**
 * 4:00 am Pacific: decide whether today has PWHL games. On a day without games the
 * live poller reads one document and stops. (syncDailyData also re-plans at 3:00 am.)
 */
exports.planGameDayScheduled = onSchedule(
  { schedule: "0 4 * * *", timeZone: "America/Los_Angeles", region: "us-central1" },
  async () => { await planGameDay(db, Date.now()); return null; });

/**
 * 1:00 am Pacific: the official switch. Re-checks every game of the last 3 days
 * against LeagueStat, marks stable finals official, logs stat corrections, and
 * rebuilds those days' points — before any week can settle.
 */
exports.reconcileFinalStatsScheduled = onSchedule(
  { schedule: "0 1 * * *", timeZone: "America/Los_Angeles", region: "us-central1", timeoutSeconds: 540, memory: "512MiB" },
  async () => { await reconcileRecentGames(db, Date.now()); return null; });

/**
 * Clears expired waivers and accepted trades for every active league.
 * Before this, they were processed only in a manager's browser, so a league
 * where nobody opened the app never cleared its claims.
 * Leagues run one after another; fan out per league before thousands of leagues.
 */
exports.processTransactionsScheduled = onSchedule(
  {
    schedule: "every 15 minutes",
    region: "us-central1",
    memory: "512MiB",
    timeoutSeconds: 540,
  },
  async (_event) => {
    const leaguesSnap = await db.collection("fantasy_leagues")
      .where("status", "in", ["active", "active_full"])
      .get();
    let awarded = 0, freeAgents = 0, trades = 0, failed = 0;
    for (const leagueDoc of leaguesSnap.docs) {
      const nowMs = await getSystemDate(leagueDoc.id);
      const out = await processLeagueTransactions(db, leagueDoc.id, nowMs);
      awarded += out.waivers?.awarded?.length || 0;
      freeAgents += out.waivers?.freeAgents?.length || 0;
      trades += Object.values(out.trades || {}).filter(s => s !== "waiting" && s !== "skipped").length;
      if (out.waiversError || out.tradesError) failed++;
    }
    console.log(`[Transactions] ${leaguesSnap.size} leagues: ${awarded} waiver awards, ${freeAgents} to free agency, ${trades} trades settled, ${failed} leagues with errors.`);
    return null;
  });

/**
 * A trade accepted with no review window ('accepted_immediate') goes through
 * at once, as it did when the browser processed it.
 */
exports.onTradeWritten = onDocumentWritten(
  { document: "fantasy_leagues/{leagueId}/trades/{tradeId}", region: "us-central1" },
  async (event) => {
    const after = event.data?.after;
    if (!after || !after.exists || after.data().status !== "accepted_immediate") return null;
    const before = event.data.before;
    if (before && before.exists && before.data().status === "accepted_immediate") return null;
    const leagueId = event.params.leagueId;
    await processLeagueTrades(db, leagueId, await getSystemDate(leagueId));
    return null;
  });

/**
 * Per-league simulation trigger.
 * Fires when a fantasy_leagues document changes, and processes simulation
 * date advancement if the league is a simulation league.
 * 
 * When simulatedDate advances, this function processes each day individually:
 *   1. Generates daily lineups for all teams
 *   2. Snapshots daily game stats from historical data
 *   3. If end-of-week reached, finalizes matchup scores
 *   4. Updates live matchup scores for current week
 */
exports.onLeagueSimulatedDateWritten = onDocumentWritten({
  document: "fantasy_leagues/{leagueId}",
  memory: "512MiB",
  timeoutSeconds: 300
}, async (event) => {
  const snapshot = event.data;
  if (!snapshot) return null;

  const beforeData = snapshot.before.exists ? snapshot.before.data() : null;
  const afterData = snapshot.after.exists ? snapshot.after.data() : null;
  if (!afterData) return null;

  // Only process simulation leagues
  if (!afterData.isSimulation) return null;

  const oldDateStr = beforeData ? beforeData.simulatedDate : null;
  const newDateStr = afterData.simulatedDate;
  const statusChanged = beforeData && beforeData.status === "drafting" && afterData.status === "active";

  // Exit if simulatedDate hasn't changed and status hasn't transitioned to active
  if (oldDateStr === newDateStr && !statusChanged) return null;
  if (!newDateStr) return null;

  const leagueId = event.params.leagueId;

  // Clear waivers and accepted trades as of the new simulated date, so a
  // simulation sees results at once instead of at the next scheduled run.
  if (oldDateStr !== newDateStr) {
    await processLeagueTransactions(db, leagueId, await getSystemDate(leagueId));
  }
  const newDate = new Date(newDateStr.includes('T') ? newDateStr : `${newDateStr}T23:59:59`);
  const oldDate = oldDateStr 
    ? new Date(oldDateStr.includes('T') ? oldDateStr : `${oldDateStr}T00:00:00`)
    : (() => {
        const d = new Date(newDate);
        d.setDate(d.getDate() - 1);
        d.setHours(0, 0, 0, 0);
        return d;
      })();

  console.log(`[SimLoop] League ${leagueId}: date advanced ${oldDate.toISOString()} → ${newDate.toISOString()}`);

  const seasonId = afterData.season_id ? String(afterData.season_id) : '5';
  const rosterSettings = afterData.rosterSettings || null;

  // Pre-fetch shared data for performance
  const gamesSnap = await db.collection("pwhl_games").get();
  const allGames = [];
  gamesSnap.forEach(doc => allGames.push({ id: doc.id, ...doc.data() }));

  // Pre-fetch only game summaries needed for the simulation date range (saves memory/prevents OOM)
  const gameIdsNeeded = new Set();
  const getGamesForDateStr = (dStr) => {
    return allGames.filter(game => {
      const gDateStr = game.date_played || game.date;
      if (!gDateStr) return false;
      const gDate = parseDateSafe(gDateStr);
      const matchesDate = getLocalDateStr(gDate) === dStr;
      const matchesSeason = String(game.season_id) === String(seasonId);
      return matchesDate && (game.status === "4" || game.status === "3") && matchesSeason;
    });
  };

  const processDateCollector = new Date(oldDate);
  processDateCollector.setDate(processDateCollector.getDate() + 1);
  while (processDateCollector <= newDate) {
    const dStr = getLocalDateStr(processDateCollector);
    getGamesForDateStr(dStr).forEach(g => gameIdsNeeded.add(String(g.game_id || g.id)));
    processDateCollector.setDate(processDateCollector.getDate() + 1);
  }

  if (statusChanged) {
    getGamesForDateStr(newDateStr).forEach(g => gameIdsNeeded.add(String(g.game_id || g.id)));
  }

  const allSummaries = {};
  if (gameIdsNeeded.size > 0) {
    const gameIdsArray = Array.from(gameIdsNeeded);
    const chunks = [];
    for (let i = 0; i < gameIdsArray.length; i += 30) {
      chunks.push(gameIdsArray.slice(i, i + 30));
    }
    for (const chunk of chunks) {
      const refs = chunk.map(id => db.collection("pwhl_game_summaries").doc(id));
      const snaps = await db.getAll(...refs);
      snaps.forEach(snap => {
        if (snap.exists) {
          allSummaries[snap.id] = snap.data();
        }
      });
    }
  }

  const playersSnap = await db.collection("pwhl_players").get();
  const playersPosMap = {};
  playersSnap.forEach(pDoc => {
    const p = pDoc.data();
    const id = p.player_id || p.id || pDoc.id.split("_")[1];
    if (id) {
      playersPosMap[id.toString()] = normalizePosition(p.position);
    }
  });

  // Before the main date-processing loop:
  if (statusChanged) {
    console.log(`[SimLoop] Draft completed. Generating initial lineups and snapshotting stats for date: ${newDateStr}`);
    await generateDailyLineupsForAllTeams(leagueId, newDateStr, rosterSettings, playersPosMap);
    await snapshotDailyGameStats(newDateStr, "final", {
      allGames, allSummaries, playersPosMap, seasonId, leagueId
    });
  }

  // Load season weeks
  let weeks = [];
  try {
    const seasonSnap = await db.collection("pwhl_seasons").doc(seasonId).get();
    if (seasonSnap.exists && seasonSnap.data().weeks) {
      weeks = seasonSnap.data().weeks;
    }
  } catch (err) {
    console.error(`[SimLoop] Error loading weeks for season ${seasonId}:`, err);
  }

  const getWeekForDate = (date) => {
    const dateObj = new Date(date);
    for (const w of weeks) {
      const wStart = new Date(w.start);
      const wEnd = new Date(w.end);
      if (dateObj >= wStart && dateObj <= wEnd) {
        return w;
      }
    }
    return null;
  };

  // Also run the legacy crunchStatsAndFantasyPoints for pwhl_season_player_stats
  await crunchStatsAndFantasyPoints(seasonId, newDate);

  // Track current week for matchup finalization
  let currentWeek = afterData.currentWeek || 1;

  // Process each day from oldDate+1 through newDate
  const processDate = new Date(oldDate);
  processDate.setDate(processDate.getDate() + 1); // Start from the day AFTER oldDate
  processDate.setHours(0, 0, 0, 0);

  while (processDate <= newDate) {
    const dateStr = getLocalDateStr(processDate);
    console.log(`[SimLoop] Processing day: ${dateStr}`);

    // Step 1: Generate daily lineups for all teams
    await generateDailyLineupsForAllTeams(leagueId, dateStr, rosterSettings, playersPosMap);

    // Step 2: Snapshot daily game stats from historical data
    await snapshotDailyGameStats(dateStr, "final", {
      allGames, allSummaries, playersPosMap, seasonId, leagueId
    });

    // Step 3: Check if we need to finalize a completed week (trigger on Monday or later, strictly past week end)
    let weekInfo = weeks.find(w => w.week === currentWeek);
    if (weekInfo) {
      if (dateStr > getPSTDateStr(weekInfo.end)) {
        if (!weekInfo.isOffWeek) {
          await finalizeLeagueWeek(leagueId, weekInfo);
        } else {
          console.log(`[SimLoop] Off-week ${currentWeek} ended. Advancing league currentWeek.`);
          await db.collection("fantasy_leagues").doc(leagueId).update({
            currentWeek: currentWeek + 1
          });
        }
        currentWeek = currentWeek + 1;
      }
    }

    processDate.setDate(processDate.getDate() + 1);
  }

  // Update live week scores (current incomplete week)
  const liveWeekInfo = getWeekForDate(newDate);
  if (liveWeekInfo && !liveWeekInfo.isOffWeek) {
    console.log(`[SimLoop] Updating live scores for Week ${liveWeekInfo.week}`);

    const teamsSnap = await db.collection("fantasy_leagues").doc(leagueId).collection("teams").get();
    const teams = teamsSnap.docs.map(tDoc => ({ id: tDoc.id, ...tDoc.data() }));

    const dailyPointsCache = {};
    const lineupCache = {};
    const positionCache = {};
    const seasonCache = {};
    const teamScores = {};

    for (const team of teams) {
      const result = await calculateTeamWeekScore(
        leagueId, team.id,
        new Date(liveWeekInfo.start), newDate,
        { dailyPointsCache, lineupCache, positionCache, seasonCache }
      );
      teamScores[team.id] = result.totalScore;
    }

    const matchupsSnap = await db.collection("fantasy_leagues").doc(leagueId)
      .collection("matchups").where("week", "==", liveWeekInfo.week).get();

    const liveBatch = db.batch();
    for (const mDoc of matchupsSnap.docs) {
      const matchup = mDoc.data();
      liveBatch.update(mDoc.ref, {
        homeScore: teamScores[matchup.homeTeamId] || 0.0,
        awayScore: teamScores[matchup.awayTeamId] || 0.0
      });
    }
    await liveBatch.commit();
  }

  // Persist updated currentWeek
  if (currentWeek !== (afterData.currentWeek || 1)) {
    // Use a separate update call to avoid retriggering this function
    // Since we're writing to the same document that triggered us, we need to be careful
    // The guard at the top (checking simulatedDate change) prevents infinite loops
    await db.collection("fantasy_leagues").doc(leagueId).update({
      currentWeek: currentWeek
    });
  }

  console.log(`[SimLoop] League ${leagueId} simulation processing complete. currentWeek=${currentWeek}`);
  return null;
});

exports.generateSeasonProjections = onCall({ region: "us-central1", timeoutSeconds: 300, memory: "1GiB" }, async (request) => {
  await requireAdmin(request, "generate season projections");
  const data = request.data;
  const seasonIdStr = typeof data === "string" ? data : (data?.seasonId ? String(data.seasonId) : null);
  if (!seasonIdStr) {
    throw new HttpsError("invalid-argument", "Missing seasonId string parameter.");
  }
  // functions/projections: PWHL seasons + outside data (NCAA, SDHL, Olympics) + draft position.
  try {
    return await runProjections(db, seasonIdStr, { log: (m) => console.log(m) });
  } catch (err) {
    console.error("Projections generation failed:", err);
    if (/not found/.test(err.message)) throw new HttpsError("not-found", err.message);
    throw new HttpsError("internal", err.message);
  }
});

/**
 * Admin: pull outside-league stats (NCAA, SDHL, Olympics) into external_player_seasons.
 * data: { scope: 'current' | 'all' } — 'all' backfills every season since 2021-22 (≈ 3 minutes).
 */
exports.runExternalSync = onCall({ region: "us-central1", timeoutSeconds: 540, memory: "1GiB" }, async (request) => {
  await requireAdmin(request, "sync outside-league stats");
  const scope = request.data?.scope === "all" ? "all" : "current";
  const lines = [];
  const result = await runExternalSync(db, { scope, log: (m) => { lines.push(m); console.log(m); } });
  return { ...result, log: lines };
});

/** Weekly during the NCAA / SDHL season (October to March): refresh the season in progress. */
exports.externalSyncScheduled = onSchedule(
  { schedule: "0 2 * 10-12,1-3 1", timeZone: "America/Los_Angeles", region: "us-central1", memory: "1GiB", timeoutSeconds: 540 },
  async () => {
    const r = await runExternalSync(db, { scope: "current" });
    console.log(`[External] weekly sync: ${r.rows} rows, ${r.errors} errors`);
  }
);



// Live matchup scores for Home's league cards (liveMatchupScores.js). Runs whenever a day's points change:
// the 5-minute live poll, the official switch and the nightly rebuild. Same scoring as settlement.
exports.onDailyGameStatsWritten = onDocumentWritten({
  document: "daily_game_stats/{date}",
  memory: "512MiB",
  timeoutSeconds: 300
}, async (event) => {
  if (!event.data?.after?.exists) return null; // deleted
  const dateStr = event.params.date;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const { updateLiveScoresForDate } = require("./liveMatchupScores");
  const r = await updateLiveScoresForDate(db, dateStr, { calculateTeamWeekScore, getSystemDate });
  if (r.written) console.log(`[Live score] ${dateStr}: ${r.written} matchups updated in ${r.leagues} leagues`);
  return null;
});

// Player card and Players screen stats (playerSeasonStats.js, mobile speed plan B1): rebuild seasons whose box
// scores changed. Every 10 minutes; a season with no change costs one small query.
exports.seasonStatsScheduled = onSchedule(
  { schedule: "every 10 minutes", timeZone: "America/Los_Angeles", region: "us-central1", timeoutSeconds: 300, memory: "1GiB" },
  async () => {
    await require("./playerSeasonStats").rebuildDirtySeasons(db);
    return null;
  });

/** Admin: rebuild one season's player card and Players stats now (first deploy, or after a data fix). */
exports.rebuildSeasonStats = onCall({ region: "us-central1", timeoutSeconds: 300, memory: "1GiB" }, async (request) => {
  await requireAdmin(request, "rebuild season stats");
  const seasonId = String(request.data?.seasonId || "");
  if (!/^\d+$/.test(seasonId)) throw new HttpsError("invalid-argument", "Pick a season.");
  const result = await require("./playerSeasonStats").rebuildSeasonStats(db, seasonId);
  await db.collection("pwhl_seasons").doc(seasonId).set({ statsBuiltAt: new Date() }, { merge: true });
  return result;
});

// PWHL news for Home (news.js): headlines, links and images from a fixed list of RSS feeds; no article text.
exports.newsSyncScheduled = onSchedule(
  { schedule: "every 30 minutes", timeZone: "America/Los_Angeles", region: "us-central1", timeoutSeconds: 120, memory: "512MiB" },
  async () => {
    const { runNewsSync } = require("./news");
    await runNewsSync(db);
    return null;
  });

/** Admin: refresh the news now (Admin console, or right after a deploy). */
// 512 MiB: the news job now re-encodes article pictures with sharp (news.js, small pictures).
exports.runNewsSync = onCall({ region: "us-central1", timeoutSeconds: 120, memory: "512MiB" }, async (request) => {
  await requireAdmin(request, "refresh the news");
  const { runNewsSync } = require("./news");
  return runNewsSync(db);
});
