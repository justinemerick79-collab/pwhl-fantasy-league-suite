/**
 * test-game-tray.js — live player rows and the game tray's team tabs (CEO, 2026-12-09).
 * Pure logic, no emulator: `npx tsx test-game-tray.js`.
 *
 *   1. browser box-score points (services/scoring.js#boxPlayerPoints) = server pointsForGame, on a real game,
 *      default and custom scoring
 *   2. the stat line shows only the stats the league scores (scoringStatLine)
 *   3. the live tag: only a live game ('2') of the live state's own day; period and clock labels
 *   4. team tabs: each side's players, goalies who played only, best first, sums match the server
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { normalizeBoxScore, pointsForGame } = require("./functions/boxScore.js");
const { boxPlayerPoints, scoringStatLine } = await import("./src/services/scoring.js");
const { liveGameTag, teamFantasyRows } = await import("./src/services/pwhlSchedule.js");

let failed = 0;
const check = (ok, label) => { console.log(`${ok ? "✅" : "❌"} ${label}`); if (!ok) failed++; };

const summary = JSON.parse(readFileSync("./test-fixtures/gamesummary-358-final.json", "utf8"));
const box = normalizeBoxScore(summary.GC?.Gamesummary || summary.Gamesummary || summary, { final: true });
const CUSTOM = {
  skaters: { goals: 3, assists: 2, plusMinus: 1, ppp: 1, shp: 2, sog: 0.25, hits: 0.2, blocks: 0.4, defensePoints: 1 },
  goalies: { wins: 5, otl: 2, ga: -1, saves: 0.3, shutouts: 4 },
};

// ── 1 ──
check(Object.keys(box.skaters).length > 20 && Object.keys(box.goalies).length >= 2, "the fixture game has both lineups");
for (const [label, scoring] of [["default", undefined], ["custom", CUSTOM]]) {
  const server = pointsForGame(box, scoring);
  let diffs = 0;
  for (const [pid, st] of Object.entries(box.skaters)) if (boxPlayerPoints("skaters", st, scoring, st.pos) !== server[pid]) diffs++;
  for (const [pid, st] of Object.entries(box.goalies)) {
    const p = boxPlayerPoints("goalies", st, scoring, "G");
    if (p === null ? pid in server && !(pid in box.skaters) : p !== server[pid]) diffs++;
  }
  check(diffs === 0, `browser points = server points for every player (${label} scoring)`);
}
check(boxPlayerPoints("goalies", { saves: 0, goalsAgainst: 0, timeOnIce: 0 }) === null, "a goalie who did not play scores nothing");

// ── 2 ──
const sk = { goals: 1, assists: 2, plusMinus: -1, ppp: 1, shp: 0, sog: 3, hits: 2, blocks: 1, pim: 4 };
check(scoringStatLine("F", sk) === "1G · 2A · −1 · 1PPP · 3SOG · 2HIT · 1BLK", "default scoring: every scoring stat, PIM left out");
check(scoringStatLine("F", sk, { skaters: { goals: 2, assists: 1 } }) === "1G · 2A", "a stat the league does not score is not shown");
check(scoringStatLine("D", { goals: 1, assists: 0 }, { skaters: { defensePoints: 1 } }) === "1G", "a defender's goal shows when only the defence bonus scores it");
check(scoringStatLine("F", { goals: 0, sog: 0 }) === "", "nothing to show: empty");
check(scoringStatLine("G", { wins: 1, saves: 30, goalsAgainst: 2, shutouts: 0, timeOnIce: 3600 }) === "W · 30 SV · 2 GA", "goalie: result, saves, goals against");
check(scoringStatLine("G", { saves: 25, goalsAgainst: 0, shutouts: 1, timeOnIce: 3600, wins: 1 }) === "W · 25 SV · 0 GA · SO", "goalie shutout");
check(scoringStatLine("G", { saves: 0, goalsAgainst: 0, timeOnIce: 0 }) === "", "a goalie who has not played: nothing");
check(scoringStatLine("F", null) === "", "no stats: empty");

// ── 3 ──
const live = { date: "2026-12-09", byId: { "200": { status: "2", period: "2", clock: "00:12:34" }, "201": { status: "4", period: "3" }, "202": { status: "2", period: "4", clock: "00:00:00" } } };
check(JSON.stringify(liveGameTag({ game_id: "200" }, live, "2026-12-09")) === JSON.stringify({ period: "P2", clock: "12:34" }), "a live game: P2 12:34");
check(liveGameTag({ id: "202" }, live, "2026-12-09")?.period === "OT" && liveGameTag({ id: "202" }, live, "2026-12-09").clock === "", "overtime, no zero clock");
check(liveGameTag({ game_id: "201" }, live, "2026-12-09") === null, "a final game: no tag");
check(liveGameTag({ game_id: "200" }, live, "2026-12-08") === null, "another day than the live state's: no tag");
check(liveGameTag({ game_id: "999" }, live, "2026-12-09") === null && liveGameTag(null, live, "2026-12-09") === null && liveGameTag({ game_id: "200" }, null, "2026-12-09") === null, "unknown game, no game, no live state: no tag");

// ── 4 ──
const server = pointsForGame(box, CUSTOM);
for (const side of ["home", "visitor"]) {
  const { goalies, skaters } = teamFantasyRows(box, side, CUSTOM);
  const ids = [...goalies, ...skaters].map(r => r.id);
  check(ids.every(id => (box.skaters[id] || box.goalies[id]).team === side) && ids.length > 0, `${side}: only that side's players`);
  check(skaters.length === Object.values(box.skaters).filter(p => p.team === side).length, `${side}: every skater in the lineup`);
  check(goalies.every(g => g.points !== null) && goalies.length >= 1, `${side}: the goalie(s) who played`);
  check(skaters.every((r, i) => i === 0 || skaters[i - 1].points >= r.points), `${side}: skaters best first`);
  check(skaters.every(r => r.points === server[r.id]), `${side}: each skater's points = server`);
}
const dressed = { goalies: { "1": { name: "A", team: "home", saves: 20, goalsAgainst: 1, timeOnIce: 3600 }, "2": { name: "B", team: "home", saves: 0, goalsAgainst: 0, timeOnIce: 0 } }, skaters: {} };
check(teamFantasyRows(dressed, "home").goalies.map(g => g.name).join() === "A", "a backup goalie who never played is left out");
check(teamFantasyRows(null, "home").skaters.length === 0, "no box score: empty lists");

console.log(failed ? `\n${failed} check(s) failed` : "\nAll checks passed");
process.exit(failed ? 1 : 0);
