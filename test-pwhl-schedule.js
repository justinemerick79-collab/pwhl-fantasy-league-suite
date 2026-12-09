/**
 * test-pwhl-schedule.js
 *
 * Home's PWHL schedule (src/services/pwhlSchedule.js), pure logic, no emulator:
 *   npx tsx test-pwhl-schedule.js
 * Checks: order by start time across time zones, today's finals kept and earlier days dropped, a TBD date left out,
 * live score / period / clock from live_state only on its own day, Matchup's status rule (2 live, 3 unofficial,
 * 4 final), OT/SO labels, https-only links and logos, broadcasters de-duplicated, and the tray's box summary.
 */
import { scheduleGames, gameView, boxSummary, goalTimeline, goalPeriodTitle, periodLabel, dayLabel } from "./src/services/pwhlSchedule.js";

let failures = 0;
const check = (ok, label) => { console.log(`${ok ? "✅" : "❌"} ${label}`); if (!ok) failures++; };

const row = (id, date, iso, extra = {}) => ({
  game_id: id, season_id: "11", date_played: date, GameDateISO8601: iso, status: "1",
  home_team: "9", home_team_code: "VAN", home_team_name: "Vancouver Goldeneyes",
  visiting_team: "8", visiting_team_code: "SEA", visiting_team_name: "Seattle Torrent",
  home_goal_count: "0", visiting_goal_count: "0", period: "1", game_clock: "00:00:00", overtime: "0", shootout: "0",
  venue_name: "Pacific Coliseum | Vancouver", venue_location: "Vancouver, BC",
  broadcasters: { home_video: [{ name: "CBC" }], away_video: [{ name: "CBC" }, { name: "TSN" }] },
  tickets_url: "", mobile_calendar: "https://lscluster.hockeytech.com/components/calendar/ical_add_games.php?game_ids=" + id,
  ...extra,
});

const TODAY = "2026-12-05";
const rows = [
  row("1", "2026-12-04", "2026-12-04T19:00:00-05:00", { status: "4" }),                  // yesterday: dropped
  row("2", TODAY, "2026-12-05T19:00:00-08:00"),                                           // 22:00 ET
  row("3", TODAY, "2026-12-05T15:00:00-05:00", { status: "4", home_goal_count: "3", visiting_goal_count: "2", overtime: "1" }), // today's final: kept
  row("4", TODAY, "2026-12-05T19:00:00-05:00"),                                           // live via live_state
  row("5", "2026-12-06", "2026-12-06T13:00:00-05:00", { tickets_url: "http://bad.example.com" }),
  row("6", "2026-12-07", "", { date_tbd: "1" }),                                          // TBD: dropped
  row("7", "2026-12-06", "2026-12-06T12:00:00-08:00", { tickets_url: "https://tickets.example.com/7" }), // 15:00 ET, after game 5
  row("2", TODAY, "2026-12-05T19:00:00-08:00"),                                           // duplicate id: once
];
const live = { date: TODAY, byId: { "4": { status: "2", homeGoals: 1, visitorGoals: 2, period: "2", clock: "00:12:34" } } };
const teamsById = { "9": { logo: "https://assets.leaguestat.com/pwhl/logos/9.png" }, "8": { logo: "http://insecure.example.com/8.png" } };

const games = scheduleGames(rows, { todayPST: TODAY, live, teamsById });
check(games.map(g => g.id).join(",") === "3,4,2,5,7", `order by start time, today's final kept, past/TBD/duplicate dropped (${games.map(g => g.id)})`);
const g3 = games.find(g => g.id === "3"), g4 = games.find(g => g.id === "4"), g5 = games.find(g => g.id === "5"), g7 = games.find(g => g.id === "7");
check(g3.state === "final" && g3.finalLabel === "Final/OT" && g3.homeGoals === 3 && g3.awayGoals === 2, "final with OT label and score");
check(g4.state === "live" && g4.period === "P2" && g4.clock === "12:34" && g4.homeGoals === 1 && g4.awayGoals === 2, "live score, period and clock from live_state");
const stale = gameView(rows[4], { live: { date: "2026-12-04", byId: { "5": { status: "2" } } } });
check(stale.state === "scheduled", "live_state from another day is ignored");
check(gameView(row("x", TODAY, "2026-12-05T19:00:00-05:00", { status: "3" })).state === "unofficial", "status 3 is final (unofficial)");
check(g5.ticketsUrl === null && g7.ticketsUrl === "https://tickets.example.com/7", "only https ticket links");
check(g5.home.logo?.startsWith("https://") && g5.away.logo === null, "only https logos");
check(g5.broadcasters.join(",") === "CBC,TSN", "broadcasters listed once each");
check(g5.venue === "Pacific Coliseum" && g5.location === "Vancouver, BC", "venue without the city suffix");
check(gameView(row("z", TODAY, "2026-12-05T19:00:00-05:00", { status: "2" })).clock === "", "a zero clock shows nothing");
check(periodLabel("4") === "OT" && periodLabel("5") === "SO" && periodLabel("") === "P1", "period labels");
check(gameView(row("y", TODAY, "2026-12-05T19:00:00-05:00", { status: "4", shootout: "1" })).finalLabel === "Final/SO", "shootout label");
check(scheduleGames(rows, { todayPST: TODAY, live, teamsById, limit: 2 }).length === 2, "limit respected");

const now = Date.parse("2026-12-05T20:00:00Z");
check(dayLabel(now, now) === "Today" && dayLabel(now + 86400000, now) === "Tomorrow", "Today / Tomorrow labels");

const box = {
  skaters: {
    a: { name: "A Skater", team: "home", goals: 2, assists: 0, sog: 5 },
    b: { name: "B Skater", team: "visitor", goals: 0, assists: 1, sog: 3 },
    c: { name: "C Skater", team: "home", goals: 0, assists: 0, sog: 4 },
    d: { name: "D Skater", team: "visitor", goals: 1, assists: 1, sog: 2 },
  },
  goalies: {
    g1: { name: "Home Goalie", team: "home", saves: 4, shotsAgainst: 5, timeOnIce: 1800 },
    g2: { name: "Backup", team: "home", saves: 0, shotsAgainst: 0, timeOnIce: 0 },
    g3: { name: "Away Goalie", team: "visitor", saves: 7, shotsAgainst: 9, timeOnIce: 1800 },
  },
};
const s = boxSummary(box);
check(s.shots.home === 9 && s.shots.visitor === 5, `shots per side (${s.shots.home}/${s.shots.visitor})`);
check(s.points.map(p => p.name).join(",") === "A Skater,D Skater,B Skater", "scorers by points, then goals");
check(s.goalies.length === 2 && !s.goalies.some(g => g.name === "Backup"), "a goalie who did not play is left out");
check(boxSummary(null).points.length === 0 && !boxSummary(null).hasShots, "no box score: empty summary");

// Goal rows (game tray): order, running score, period groups, assists, tags; old box scores → null.
const P = (id, name) => ({ id, name });
const tl = goalTimeline({ goals: [
  { period: 2, time: "7:13", sec: 433, team: "visitor", scorer: P("4", "D Skater"), assists: [], pp: false },
  { period: 1, time: "0:39", sec: 39, team: "visitor", scorer: P("1", "A Skater"), assists: [P("2", "B Skater"), P("3", "C Skater")] },
  { period: 1, time: "11:15", sec: 675, team: "home", scorer: P("5", "E Skater"), assists: [P("6", "F Skater")], pp: true },
  { period: 4, time: "2:01", sec: 121, team: "home", scorer: P("5", "E Skater"), assists: [], en: false, sh: true },
] });
check(tl.map(g => g.title).join(",") === "1st Period,2nd Period,Overtime", `grouped by period (${tl.map(g => g.title)})`);
const flat = tl.flatMap(g => g.goals);
check(flat.map(g => `${g.away}-${g.home}`).join(",") === "1-0,1-1,2-1,2-2", `score after each goal, away–home (${flat.map(g => `${g.away}-${g.home}`)})`);
check(flat[0].assists.join(",") === "B Skater,C Skater" && flat[1].assists.join(",") === "F Skater" && flat[2].assists.length === 0, "assists: two, one, none");
check(flat[1].tags.join() === "PPG" && flat[3].tags.join() === "SHG" && flat[0].tags.length === 0, "power-play and short-handed tags");
check(goalTimeline({ skaters: {} }) === null && goalTimeline(null) === null, "box score without a goal list → null (old scorer list)");
check(goalTimeline({ goals: [] }).length === 0, "no goals yet → no rows");
check(goalPeriodTitle(5) === "2OT" && goalPeriodTitle(3) === "3rd Period", "playoff double overtime title");

console.log(failures ? `\n${failures} failed` : "\nAll passed");
process.exit(failures ? 1 : 0);
