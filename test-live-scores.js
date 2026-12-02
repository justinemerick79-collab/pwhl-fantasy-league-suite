/**
 * test-live-scores.js
 *
 * Home's live matchup scores (functions/liveMatchupScores.js), checked three ways on the same data:
 *   1. the score the server writes to the matchup (`liveScore`),
 *   2. settlement's own function over the same days (dailyGameStats.calculateTeamWeekScore),
 *   3. the Matchup screen's rule (src/services/matchupScore.js#teamScoreForDates),
 * plus a hand-computed expected value. Covers: a lineup saved on day 1 only (later days use it), a team with no
 * saved lineup (default lineup by position), a per-league points override, a day with no points doc, a completed
 * matchup left alone, a goalie in a forward slot (does not score), a two-week playoff round, no rewrite when nothing changed, and the week-end cap.
 * Writes only to the emulator (dates in 2031) and removes what it wrote.
 *
 *   firebase emulators:exec --only firestore,auth "npx tsx test-live-scores.js"
 */
import { createRequire } from "module";
import { requireEmulator } from "./test-support.js";
import { teamScoreForDates } from "./src/services/matchupScore.js";

requireEmulator("test-live-scores.js");
process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || "pwhl-fantasy-mobile-26";

const require = createRequire(import.meta.url);
const fnRequire = createRequire(new URL("./functions/index.js", import.meta.url));
const { initializeApp } = fnRequire("firebase-admin/app");
const { getFirestore } = fnRequire("firebase-admin/firestore");
initializeApp({ projectId: "pwhl-fantasy-mobile-26" }); // default app: dailyGameStats.js uses getFirestore()
const db = getFirestore();
const { calculateTeamWeekScore } = require("./functions/dailyGameStats.js");
const { updateLiveScoresForDate } = require("./functions/liveMatchupScores.js");
const { pacificMidnightMs } = require("./functions/dates.js");

let failures = 0;
const check = (ok, label) => { console.log(`${ok ? "✅" : "❌"} ${label}`); if (!ok) failures++; };
const near = (a, b) => Math.abs(a - b) < 0.005;

const SEASON = "livetest";
const L = "live-score-test";
const D1 = "2031-01-06", D2 = "2031-01-07", D3 = "2031-01-08", WEEK_END = "2031-01-12";
const weeks = [
  { week: 1, start: "2031-01-06T08:00:00.000Z", end: "2031-01-13T07:59:59.999Z", isOffWeek: false },
  { week: 2, start: "2031-01-13T08:00:00.000Z", end: "2031-01-20T07:59:59.999Z", isOffWeek: false },
];
const noonPacific = (day) => pacificMidnightMs(day) + 12 * 3600000;

const positions = { f1: "F", f2: "F", d1: "D", g1: "G", f3: "F", f4: "F", d2: "D", g2: "G", f5: "F", g3: "G" };
// g3 is a goalie placed in a forward slot (a hand-made write): she must not score anywhere.
const lineupA = { date: D1, activeLineup: { F1: "f1", F2: "f2", F3: "g3", D1: "d1", G1: "g1" }, bench: ["f3"] };
const day1 = { f1: 2, f2: 1.5, d1: 1, g1: 3, f3: 10, f4: 2, d2: 0.5, g2: -1, f5: 1, g3: 4 };
const day2Override = { f1: 1, g1: 2, f4: 3, g3: 4 };
const pp = (m) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, { fantasyPoints: v }]));

const leagueRef = db.collection("fantasy_leagues").doc(L);
const cleanup = async () => {
  for (const sub of ["matchups", "teams"]) {
    const snap = await leagueRef.collection(sub).get();
    for (const d of snap.docs) {
      const lineups = await d.ref.collection("daily_lineups").get();
      await Promise.all(lineups.docs.map(x => x.ref.delete()));
      await d.ref.delete();
    }
  }
  await leagueRef.delete();
  await Promise.all([D1, D2, D3].map(d => db.collection("daily_game_stats").doc(d).delete()));
  await db.collection("pwhl_seasons").doc(SEASON).delete();
  await Promise.all(Object.keys(positions).map(p => db.collection("pwhl_players").doc(`${SEASON}_${p}`).delete()));
};

try {
  await cleanup();
  // Fixtures
  await db.collection("pwhl_seasons").doc(SEASON).set({ weeks });
  for (const [p, pos] of Object.entries(positions)) {
    await db.collection("pwhl_players").doc(`${SEASON}_${p}`).set({ player_id: p, position: pos, season_id: SEASON });
  }
  await leagueRef.set({ name: "Live test", status: "active", season_id: SEASON, currentWeek: 1, members: [] });
  const teams = {
    A: { activePlayers: ["f1", "f2", "d1", "g1", "g3"], benchPlayers: ["f3"] },
    B: { activePlayers: ["f4", "d2", "g2", "f5"] },
    C: { activePlayers: ["f1"] }, D: { activePlayers: ["f4"] },
    E: { activePlayers: ["f1"] }, F: { activePlayers: ["f4"] },
  };
  for (const [id, t] of Object.entries(teams)) await leagueRef.collection("teams").doc(id).set({ ownerId: `u${id}`, ...t });
  await leagueRef.collection("teams").doc("A").collection("daily_lineups").doc(D1).set(lineupA);
  await leagueRef.collection("matchups").doc("m1").set({ week: 1, homeTeamId: "A", awayTeamId: "B", status: "pending", homeScore: 0, awayScore: 0 });
  await leagueRef.collection("matchups").doc("done").set({ week: 1, homeTeamId: "C", awayTeamId: "D", status: "completed", homeScore: 9, awayScore: 8 });
  await leagueRef.collection("matchups").doc("po").set({
    week: 2, isPlayoff: true, round: 1, roundWeeks: [1, 2], roundStart: weeks[0].start,
    homeTeamId: "E", awayTeamId: "F", status: "pending", homeScore: 0, awayScore: 0,
  });
  await db.collection("daily_game_stats").doc(D1).set({ playerPoints: pp(day1) });
  await db.collection("daily_game_stats").doc(D2).set({ playerPoints: pp({ f1: 100, g1: 100, f4: 100 }), leaguePoints: { [L]: day2Override } });
  // D3: no doc (a day without games).

  // Run as the day-2 doc changing, with the league's "today" on day 3.
  const deps = { calculateTeamWeekScore, getSystemDate: async () => noonPacific(D3), leagueIds: [L] };
  const r1 = await updateLiveScoresForDate(db, D2, deps);
  const m1 = (await leagueRef.collection("matchups").doc("m1").get()).data();
  const expectedA = (2 + 1.5 + 1 + 3) + (1 + 2); // day 1 lineup, reused on day 2; day 3 has no points
  const expectedB = (2 + 0.5 - 1 + 1) + 3;      // default lineup from activePlayers by position
  check(m1.liveScore && near(m1.liveScore.home, expectedA), `home live score ${m1.liveScore?.home} = ${expectedA} (lineup reused, league override, goalie in a forward slot skipped)`);
  check(m1.liveScore && near(m1.liveScore.away, expectedB), `away live score ${m1.liveScore?.away} = ${expectedB} (default lineup)`);
  check(m1.liveScore?.through === D3, `counts through the league's today (${m1.liveScore?.through})`);

  // Parity with settlement's function over the same days.
  const start = new Date(pacificMidnightMs(D1));
  const end = new Date(pacificMidnightMs("2031-01-09") - 1);
  const settleA = (await calculateTeamWeekScore(L, "A", start, end)).totalScore;
  const settleB = (await calculateTeamWeekScore(L, "B", start, end)).totalScore;
  check(near(settleA, m1.liveScore.home) && near(settleB, m1.liveScore.away), `settlement function agrees (${settleA} / ${settleB})`);

  // Parity with the Matchup screen's rule, on the same lineups and points.
  const playersMap = Object.fromEntries(Object.entries(positions).map(([id, pos]) => [id, { pos }]));
  const pointsByDate = { [D1]: day1, [D2]: day2Override, [D3]: {} };
  const screenA = teamScoreForDates({ dates: [D1, D2, D3], lineups: { [D1]: lineupA }, team: teams.A, playersMap, pointsByDate });
  const screenB = teamScoreForDates({ dates: [D1, D2, D3], lineups: {}, team: teams.B, playersMap, pointsByDate });
  check(near(screenA, m1.liveScore.home) && near(screenB, m1.liveScore.away), `Matchup screen rule agrees (${screenA} / ${screenB})`);

  const done = (await leagueRef.collection("matchups").doc("done").get()).data();
  check(!done.liveScore && done.homeScore === 9, "completed matchup is not touched");
  const po = (await leagueRef.collection("matchups").doc("po").get()).data();
  check(po.liveScore && near(po.liveScore.home, 2 + 1) && near(po.liveScore.away, 2 + 3), `two-week playoff round scored from its first week (${po.liveScore?.home} / ${po.liveScore?.away})`);
  check(r1.written === 2, `two matchups written (${r1.written})`);

  const r2 = await updateLiveScoresForDate(db, D2, deps);
  check(r2.written === 0, "nothing changed → nothing rewritten");

  const r3 = await updateLiveScoresForDate(db, "2031-03-01", deps);
  check(r3.written === 0 && r3.leagues === 0, "a day outside every week does nothing");

  // League "today" past the week: counts stop at the week's last day.
  const r4 = await updateLiveScoresForDate(db, D2, { ...deps, getSystemDate: async () => noonPacific("2031-01-15") });
  const m1b = (await leagueRef.collection("matchups").doc("m1").get()).data();
  check(m1b.liveScore?.through === WEEK_END && r4.written >= 1, `capped at the week's end (${m1b.liveScore?.through})`);
  check(near(m1b.liveScore.home, expectedA + 0), "days after day 2 add nothing without points");
} catch (err) {
  console.error(err);
  failures++;
} finally {
  await cleanup();
}

console.log(failures ? `\n${failures} failed` : "\nAll passed");
process.exit(failures ? 1 : 0);
