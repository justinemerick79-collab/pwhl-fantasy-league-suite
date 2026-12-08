/**
 * test-schedule-periods.js
 *
 * Two-week matchup periods on the emulator, through the real code:
 *   A. generateLeagueSchedule stores a short opening week joined to week 2 (matchups under week 2, roundWeeks
 *      [1,2], roundStart = the opener's first game day, schedule.periods), and the real hourly settlement job
 *      (settleMatchupWeeksScheduled) scores that matchup over BOTH calendar weeks, once, after week 2.
 *   B. Live score of a two-week matchup: re-writing an early day (the 1 am official switch) does not cut the
 *      running score back to that day's week (liveMatchupScores.js caps at the matchup's own end).
 *   C. refreshSeasonSchedules: a league scheduled the old way (calendar weeks, opener skipped) and not yet played
 *      is rebuilt to the new periods with the same draft time; a league with a settled matchup is kept as it is;
 *      a second run changes nothing.
 * Writes only to the emulator and removes what it wrote.
 *
 *   firebase emulators:exec --only functions,firestore,auth "npx tsx test-schedule-periods.js"
 */
import { createRequire } from "module";
import { requireEmulator } from "./test-support.js";

requireEmulator("test-schedule-periods.js");
process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || "pwhl-fantasy-mobile-26";

const require = createRequire(import.meta.url);
const fnRequire = createRequire(new URL("./functions/index.js", import.meta.url));
const { getFirestore, Timestamp } = fnRequire("firebase-admin/firestore");
const fns = require("./functions/index.js"); // initializes the default app, which every module here uses
const db = getFirestore();
const { generateLeagueSchedule, refreshSeasonSchedules } = require("./functions/schedule.js");
const { updateLiveScoresForDate } = require("./functions/liveMatchupScores.js");
const { calculateTeamWeekScore } = require("./functions/dailyGameStats.js");
const { pacificMidnightMs, addDays, mondayOf } = require("./functions/seasonWeeks.js");
const { pacificDateStr } = require("./functions/dates.js");

let failures = 0;
const check = (ok, label) => { console.log(`${ok ? "✅" : "❌"} ${label}`); if (!ok) failures++; };
const near = (a, b) => Math.abs(a - b) < 0.005;

// A season that ended recently: week 1 is a Saturday–Sunday opener (2 game days), weeks 2–5 are full, week 6 is
// a break, weeks 7–8 are full. All in the past, so the settlement job acts on every week.
const SEASON = "test_periods_season";
const base = mondayOf(addDays(pacificDateStr(), -70));
const iso = (day) => new Date(pacificMidnightMs(day)).toISOString();
const weekDays = (w, picks) => picks.map(i => addDays(base, (w - 1) * 7 + i));
const weeks = Array.from({ length: 8 }, (_, i) => {
  const w = i + 1;
  const days = w === 1 ? weekDays(1, [5, 6]) : w === 6 ? [] : weekDays(w, [1, 2, 4, 5, 6]);
  return {
    week: w,
    start: iso(addDays(base, i * 7)),
    end: new Date(pacificMidnightMs(addDays(base, (i + 1) * 7)) - 1).toISOString(),
    gameCount: days.length * 2, isOffWeek: days.length === 0, games: [],
    gameDays: days, firstGameAt: days.length ? new Date(pacificMidnightMs(days[0]) + 19 * 3600000).toISOString() : null,
  };
});
const SAT = weeks[0].gameDays[0];          // opening Saturday (week 1)
const TUE = weeks[1].gameDays[0];          // week 2's first game day
const draftAt = pacificMidnightMs(SAT) - 2 * 86400000; // Thursday before the opener

const seasonRef = db.collection("pwhl_seasons").doc(SEASON);
const A = db.collection("fantasy_leagues").doc("test_periods_a");
const B = db.collection("fantasy_leagues").doc("test_periods_b");
const days = [SAT, TUE];

async function seedLeague(ref, extra = {}) {
  await ref.set({ name: ref.id, status: "active", season_id: SEASON, isTestNode: true, currentWeek: 1,
    scheduleSettings: { matchupDuration: 1, playoffTeams: 0 }, ...extra });
  for (const [id, player] of [["T1", "p1"], ["T2", "p2"]]) {
    await ref.collection("teams").doc(id).set({ teamName: id, ownerId: `o_${id}`, players: [player], activePlayers: [player],
      benchPlayers: [], wins: 0, losses: 0, ties: 0, points: 0 });
    // One lineup saved before the season: every later day uses it (the lineup that scores).
    await ref.collection("teams").doc(id).collection("daily_lineups").doc(addDays(SAT, -1))
      .set({ date: addDays(SAT, -1), activeLineup: { F1: player }, bench: [] });
  }
}

const cleanup = async () => {
  await db.recursiveDelete(A).catch(() => {});
  await db.recursiveDelete(B).catch(() => {});
  await seasonRef.delete().catch(() => {});
  for (const d of days) await db.collection("daily_game_stats").doc(d).delete().catch(() => {});
};

try {
  await cleanup();
  await seasonRef.set({ season_id: SEASON, weeks, isTestNode: true });
  // Points: p1 scores 5 on the opener and 2 on Tuesday; p2 scores 1 and 4. Over the period: T1 7, T2 5.
  await db.collection("daily_game_stats").doc(SAT).set({ status: "official", playerPoints: { p1: { fantasyPoints: 5 }, p2: { fantasyPoints: 1 } } });
  await db.collection("daily_game_stats").doc(TUE).set({ status: "official", playerPoints: { p1: { fantasyPoints: 2 }, p2: { fantasyPoints: 4 } } });

  // ── A. Schedule + real settlement ──
  console.log("\nA. schedule and settlement");
  await seedLeague(A);
  const r = await generateLeagueSchedule(db, A.id, draftAt);
  const lgA = (await A.get()).data();
  const msA = (await A.collection("matchups").get()).docs.map(d => d.data());
  const first = msA.filter(m => m.leagueWeek === 1);
  check(r.status === "created" && first.length === 1 && first[0].week === 2 && first[0].roundWeeks?.join() === "1,2",
    `Week 1 = calendar weeks 1+2, stored under week 2 (${JSON.stringify(first.map(m => [m.week, m.roundWeeks]))})`);
  check(pacificDateStr(Date.parse(first[0]?.roundStart)) === SAT, `Week 1 starts on the opening Saturday (${first[0]?.roundStart})`);
  check(lgA.currentWeek === 1 && lgA.schedule.periods[0].weeks.join() === "1,2" && lgA.schedule.periods.length === 6,
    `league: currentWeek 1, 6 periods, the break skipped (${lgA.schedule.periods.map(p => p.weeks.join("+")).join(" ")})`);
  check(lgA.schedule.draftedAt?.toMillis() === draftAt, "the draft time is stored for later rebuilds");

  await fns.settleMatchupWeeksScheduled.run({});              // settles calendar week 1: no matchup ends there
  let w1 = (await A.collection("matchups").where("week", "==", 2).get()).docs[0].data();
  check((await A.get()).data().currentWeek === 2 && w1.status === "pending", "after week 1 the two-week matchup is still open");
  await fns.settleMatchupWeeksScheduled.run({});              // settles calendar week 2: the period ends
  w1 = (await A.collection("matchups").where("week", "==", 2).get()).docs[0].data();
  const homeIsT1 = w1.homeTeamId === "T1";
  const [t1Score, t2Score] = homeIsT1 ? [w1.homeScore, w1.awayScore] : [w1.awayScore, w1.homeScore];
  check(w1.status === "completed" && near(t1Score, 7) && near(t2Score, 5), `settled over both weeks: T1 ${t1Score} (7), T2 ${t2Score} (5)`);
  const t1 = (await A.collection("teams").doc("T1").get()).data();
  check(t1.wins === 1 && t1.losses === 0 && near(t1.points, 7), `standings count it once (T1 ${t1.wins}-${t1.losses}, ${t1.points} pts)`);

  // ── C (part 1). A league scheduled the old way, not yet played ──
  console.log("\nC. rebuild for a new week map");
  await seedLeague(B, {
    currentWeek: 2,
    schedule: { regularSeasonWeeks: [2, 3, 4, 5, 7, 8], playoffWeeks: [], generatedAt: Timestamp.fromMillis(draftAt) },
  });
  for (const w of [2, 3, 4, 5, 7, 8]) {
    await B.collection("matchups").doc(`week_${w}_matchup_1`).set({ week: w, homeTeamId: "T1", awayTeamId: "T2", status: "pending", homeScore: 0, awayScore: 0 });
  }
  const logs = [];
  const ref1 = await refreshSeasonSchedules(db, SEASON, { log: (m) => logs.push(m) });
  const lgB = (await B.get()).data();
  const msB = (await B.collection("matchups").get()).docs.map(d => d.data());
  check(ref1.rebuilt.map(x => x.leagueId).join() === B.id, `the unplayed league is rebuilt (${JSON.stringify(ref1.rebuilt.map(x => x.leagueId))})`);
  check(ref1.frozen.length === 0 && ref1.unchanged === 1, `the league already on periods is left alone (${JSON.stringify({ frozen: ref1.frozen, unchanged: ref1.unchanged })})`);
  check(lgB.schedule.periods?.[0]?.weeks.join() === "1,2" && lgB.currentWeek === 1 && msB.length === 6
    && msB.some(m => m.week === 2 && m.roundWeeks?.join() === "1,2") && !msB.some(m => m.week === 2 && !m.roundWeeks),
    `rebuilt: Week 1 = weeks 1+2, 6 matchups, old week-2 matchup gone (${msB.map(m => m.week).sort().join(",")})`);
  check(lgB.schedule.draftedAt?.toMillis() === draftAt, "rebuild keeps the original draft time");
  const ref2 = await refreshSeasonSchedules(db, SEASON, { log: () => {} });
  check(ref2.rebuilt.length === 0 && ref2.unchanged === 2, `a second run changes nothing (${JSON.stringify(ref2)})`);

  // The feed moves games: week 3 now has one game day, so it joins week 4. A (settled) keeps its schedule.
  const moved = weeks.map(w => (w.week === 3 ? { ...w, gameDays: w.gameDays.slice(0, 1), gameCount: 2 } : w));
  await seasonRef.update({ weeks: moved });
  const ref3 = await refreshSeasonSchedules(db, SEASON, { log: (m) => logs.push(m) });
  const lgB3 = (await B.get()).data();
  check(ref3.frozen.join() === A.id && logs.some(l => l.includes(A.id) && /kept/.test(l)),
    `a league with a settled matchup is kept, and the change is logged (${ref3.frozen.join()})`);
  check(ref3.rebuilt.map(x => x.leagueId).join() === B.id && lgB3.schedule.periods.map(p => p.weeks.join("+")).join(" ") === "1+2 3+4 5 7 8",
    `the unplayed league follows the new map (${lgB3.schedule.periods.map(p => p.weeks.join("+")).join(" ")})`);
  await seasonRef.update({ weeks });
  await refreshSeasonSchedules(db, SEASON, { log: () => {} }); // back to the original map for part B

  // ── B. Live score of the rebuilt two-week matchup ──
  console.log("\nB. live score");
  const deps = { calculateTeamWeekScore, getSystemDate: async () => Date.now(), leagueIds: [B.id] };
  await updateLiveScoresForDate(db, TUE, deps);
  await updateLiveScoresForDate(db, SAT, deps);               // an early day re-written later (official switch)
  const live = (await B.collection("matchups").where("week", "==", 2).get()).docs[0].data().liveScore;
  const weekTwoEnd = pacificDateStr(Date.parse(weeks[1].end));
  check(live && live.through === weekTwoEnd && near(live.home + live.away, 12),
    `re-writing the opener keeps the whole period (through ${live?.through}, expected ${weekTwoEnd}; total ${live ? live.home + live.away : "—"} of 12)`);
} catch (err) {
  console.error(err);
  failures++;
} finally {
  await cleanup();
}

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll checks passed.");
process.exit(failures ? 1 : 0);
