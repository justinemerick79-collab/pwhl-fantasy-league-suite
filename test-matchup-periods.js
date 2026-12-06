/**
 * Matchup periods (functions/matchupPeriods.js) and what uses them: the schedule plan, playoff rounds, and the
 * browser helpers that label and navigate them. Pure — no emulator, no network:
 *
 *   npx tsx test-matchup-periods.js
 *
 * The week maps in test-fixtures/season-week-maps.json are the real 2024-25 (5), 2025-26 (8) and 2026-27 (11)
 * regular seasons as functions/seasonWeeks.js builds them (saved 2026-12-05, game id lists left out).
 */
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { leaguePeriods, periodForDay, periodForWeek, leagueWeekLabel, periodDays } from "./src/services/leaguePeriods.js";
import { matchupCoversWeek, homeCardState } from "./src/services/homeCard.js";
import { getLeagueStage, leagueStageLine } from "./src/services/leagueStage.js";

const require = createRequire(import.meta.url);
const { buildMatchupPeriods } = require("./functions/matchupPeriods.js");
const { planSchedule, storedShape } = require("./functions/schedule.js");
const { roundWeeks } = require("./functions/playoffs.js");

const maps = JSON.parse(readFileSync(new URL("./test-fixtures/season-week-maps.json", import.meta.url), "utf8"));
let failed = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  — ${detail}` : ""}`);
  if (!ok) failed++;
};
const shape = (periods) => periods.map(p => p.weeks.join("+")).join(" ");
const pacificDay = (iso) => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Los_Angeles" }).format(new Date(iso));

// ── 1. The rule on three real seasons ──
const p11 = buildMatchupPeriods(maps["11"]);
check("2026-27: the Saturday opener joins week 2", p11[0].weeks.join("+") === "1+2", shape(p11));
check("2026-27: Week 1 runs Dec 5 – Dec 13 (Pacific)", pacificDay(p11[0].start) === "2026-12-05" && pacificDay(p11[0].end) === "2026-12-13",
  `${pacificDay(p11[0].start)} – ${pacificDay(p11[0].end)}`);
check("2026-27: Week 1 holds the opener's 6 games and week 2's 10", p11[0].gameCount === 16, String(p11[0].gameCount));
check("2026-27: Week 1's first puck drop is the opener's", p11[0].firstGameAt === maps["11"][0].firstGameAt);
check("2026-27: no other week is joined (18 weeks)", p11.length === 18 && p11.slice(1).every(p => p.weeks.length === 1), shape(p11));
check("2026-27: the Mar 1–7 break is no week", !p11.some(p => p.weeks.includes(14)) && !p11.some(p => p.weeks.includes(21)));
check("2026-27: a 3-day, 6-game week (Mar 29) stays on its own", p11.some(p => p.weeks.join() === "18"));

const p8 = buildMatchupPeriods(maps["8"]);
check("2025-26: a Friday opener (3 days) joins week 2", p8[0].weeks.join("+") === "1+2" && /late opener/.test(p8[0].reason), `${shape(p8)} ${p8[0].reason}`);
check("2025-26: the one-day stub before the Olympic break joins the week BEFORE it",
  p8.some(p => p.weeks.join("+") === "10+11"), shape(p8));
check("2025-26: the break is never bridged (no period spans an off week)",
  p8.every(p => p.weeks.length === 1 || p.weeks[1] - p.weeks[0] === 1));

const p5 = buildMatchupPeriods(maps["5"]);
check("2024-25: opener [1+2], the stub before a break [18+19], the stub after it [22+23]",
  ["1+2", "18+19", "22+23"].every(x => p5.some(p => p.weeks.join("+") === x)), shape(p5));
check("2024-25: weeks with 3 game days and 3 games stay on their own (5, 14)", ["5", "14"].every(x => p5.some(p => p.weeks.join("+") === x)));

for (const [id, periods] of [["5", p5], ["8", p8], ["11", p11]]) {
  const used = periods.flatMap(p => p.weeks);
  const gameWeeks = maps[id].filter(w => !w.isOffWeek).map(w => w.week);
  check(`season ${id}: every game week in exactly one period, none longer than 2 weeks`,
    used.length === new Set(used).size && JSON.stringify([...used].sort((a, b) => a - b)) === JSON.stringify(gameWeeks)
    && periods.every(p => p.weeks.length <= 2));
  check(`season ${id}: periods follow one another (each starts after the last ends)`,
    periods.every((p, i) => i === 0 || Date.parse(p.start) > Date.parse(periods[i - 1].end)));
}

// Old week maps have no gameDays: only the games-count test applies, so nothing changes on day counts.
const noDays = maps["11"].map(({ gameDays, firstGameAt, ...w }) => w);
const pOld = buildMatchupPeriods(noDays);
check("a week map with no gameDays still builds (start = Monday, firstGameAt = start)",
  pOld.length > 0 && pOld[0].firstGameAt === pOld[0].start);
check("empty or missing map → no periods", buildMatchupPeriods([]).length === 0 && buildMatchupPeriods(null).length === 0);

// ── 2. The league schedule plan ──
const teams = ["a", "b", "c", "d"];
const firstPuck = Date.parse(maps["11"][0].firstGameAt);
const plan = planSchedule({ teamIds: teams, seasonWeeks: maps["11"], afterMs: Date.parse("2026-12-04T03:00:00Z"),
  scheduleSettings: { playoffTeams: 4 } });
check("draft before the opener: Week 1 = calendar weeks 1+2", plan.ok && plan.periods[0].weeks.join("+") === "1+2" && plan.periods[0].n === 1);
check("Week 1 matchups are stored under week 2 with roundWeeks [1,2], roundStart = Dec 5, leagueWeek 1",
  plan.matchups.filter(m => m.leagueWeek === 1).every(m => m.week === 2 && m.roundWeeks.join() === "1,2"
    && pacificDay(m.roundStart) === "2026-12-05"));
check("single-week matchups carry no roundWeeks", plan.matchups.filter(m => m.leagueWeek === 2).every(m => m.week === 3 && !m.roundWeeks));
check("regularSeasonWeeks lists every calendar week played, starting at 1", plan.regularWeeks[0] === 1 && plan.regularWeeks[1] === 2);
check("4-team playoffs reserve the last 2 periods", plan.periods.filter(p => p.playoff).map(p => p.weeks.join("+")).join(" ") === "19 20"
  && JSON.stringify(plan.playoffWeeks) === "[19,20]");
check("16 regular weeks × 2 matchups", plan.matchups.length === 32, String(plan.matchups.length));

const late = planSchedule({ teamIds: teams, seasonWeeks: maps["11"], afterMs: firstPuck + 1, scheduleSettings: { playoffTeams: 4 } });
check("draft after the first puck drop: the opener period is skipped", late.ok && late.periods[0].weeks.join() === "3");
const sameDay = planSchedule({ teamIds: teams, seasonWeeks: maps["11"], afterMs: firstPuck - 60_000, scheduleSettings: { playoffTeams: 4 } });
check("draft one minute before the first puck drop still gets the opener", sameDay.ok && sameDay.periods[0].weeks.join("+") === "1+2");

const two = planSchedule({ teamIds: teams, seasonWeeks: maps["11"], afterMs: 0, scheduleSettings: { playoffTeams: 0, matchupDuration: 2 } });
const pairs = (n) => two.matchups.filter(m => m.leagueWeek === n).map(m => [m.homeTeamId, m.awayTeamId].sort().join("-")).sort().join("|");
check("matchupDuration 2 keeps the same pairs for 2 periods", pairs(1) === pairs(2) && pairs(2) !== pairs(3));

check("storedShape: an old league (no periods) reads as single weeks",
  storedShape({ regularSeasonWeeks: [2, 3], playoffWeeks: [19] }) === "2, 3, P19");
check("storedShape: a new league reads its periods", storedShape({ periods: plan.periods }).startsWith("1+2, 3, 4"));

// ── 3. Playoff rounds over periods ──
const po = [{ weeks: [19] }, { weeks: [20, 21] }];
check("roundWeeks with periods: round 2 covers both weeks of a two-week period", roundWeeks([19, 20, 21], 2, 1, po).join() === "20,21");
check("roundWeeks without periods: one week per round (older leagues)", roundWeeks([19, 20], 2, 1).join() === "20");

// ── 4. Browser helpers ──
const league = { status: "active", schedule: { periods: plan.periods, regularSeasonWeeks: plan.regularWeeks, playoffWeeks: plan.playoffWeeks }, currentWeek: 1 };
const lp = leaguePeriods(league);
check("leaguePeriods: Week 1 days are Dec 5 – Dec 13", lp[0].startDay === "2026-12-05" && lp[0].endDay === "2026-12-13" && lp[0].lastWeek === 2);
check("periodDays: Week 1 has 9 days", periodDays(lp[0]).length === 9 && periodDays(lp[0])[8] === "2026-12-13");
check("periodForDay: Sat Dec 5 and Wed Dec 9 are Week 1; Mon Dec 14 is Week 2",
  periodForDay(lp, "2026-12-05")?.n === 1 && periodForDay(lp, "2026-12-09")?.n === 1 && periodForDay(lp, "2026-12-14")?.n === 2);
check("periodForDay: a break day (Mar 3) is no week", periodForDay(lp, "2027-03-03") === null);
check("leagueWeekLabel: calendar weeks 1 and 2 are both 'Week 1'; week 15 is 'Week 13'",
  leagueWeekLabel(lp, 1) === "Week 1" && leagueWeekLabel(lp, 2) === "Week 1" && leagueWeekLabel(lp, 15) === "Week 13");
check("periodForWeek: week 14 (break) has no period", periodForWeek(lp, 14) === null);

const oldLeague = { schedule: { regularSeasonWeeks: [2, 3, 4], playoffWeeks: [19] } };
const olp = leaguePeriods(oldLeague, maps["11"]);
check("an old league numbers its scheduled weeks from 1 (calendar week 2 = Week 1)",
  olp[0].n === 1 && olp[0].weeks.join() === "2" && olp[0].startDay === "2026-12-07" && olp[3].playoff);
check("a league with no schedule has no periods", leaguePeriods({}).length === 0);

check("matchupCoversWeek: a regular two-week matchup covers its first week",
  matchupCoversWeek({ week: 2, roundWeeks: [1, 2] }, 1) && !matchupCoversWeek({ week: 3 }, 2));

// Stage and labels around the opener
const at = (iso) => new Date(iso);
check("stage: preseason until the first period's first day (Fri Dec 4 evening)",
  getLeagueStage(league, { now: at("2026-12-05T07:00:00Z"), seasonWeeks: maps["11"] }) === "preseason");
check("stage: in season on Sat Dec 5", getLeagueStage(league, { now: at("2026-12-05T18:00:00Z"), seasonWeeks: maps["11"] }) === "in_season");
check("stage line: currentWeek 2 (calendar) reads 'Week 1'", leagueStageLine({ ...league, currentWeek: 2 }, { now: at("2026-12-08T18:00:00Z"), seasonWeeks: maps["11"] }) === "Week 1");
check("stage line: an old league's currentWeek 2 reads 'Week 1'",
  leagueStageLine({ status: "active", currentWeek: 2, schedule: { regularSeasonWeeks: [2, 3] } }, { now: at("2026-12-08T18:00:00Z") }) === "Week 1");

// Home card on opening Saturday: the Week 1 matchup (stored under week 2) is found and labelled Week 1.
const homeTeams = teams.map(id => ({ id, ownerId: `u_${id}`, teamName: id.toUpperCase() }));
const w1 = plan.matchups.filter(m => m.leagueWeek === 1).map(m => ({ ...m, liveScore: { home: 12.5, away: 3, through: "2026-12-05" } }));
const card = homeCardState({ league, uid: "u_a", teams: homeTeams, matchups: w1, seasonWeeks: maps["11"], now: at("2026-12-05T23:00:00Z") });
check("home card on Dec 5: my Week 1 matchup with its live score", card.kind === "matchup" && card.week === 1 && card.myScore !== null,
  JSON.stringify({ kind: card.kind, week: card.week, myScore: card.myScore }));
const pre = homeCardState({ league, uid: "u_a", teams: homeTeams, matchups: w1, seasonWeeks: maps["11"], now: at("2026-12-04T20:00:00Z") });
check("home card on Dec 4: preseason, week 1 opponent, starts Dec 5", pre.kind === "preseason" && pre.opponent && pacificDay(pre.startDate) === "2026-12-05");

console.log(failed ? `\n${failed} check(s) FAILED` : "\nAll checks passed.");
process.exit(failed ? 1 : 0);
