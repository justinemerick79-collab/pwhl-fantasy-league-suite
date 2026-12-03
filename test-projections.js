/**
 * test-projections.js
 *
 * The projection model (functions/projections): learned conversion factors, the draft-pick prior,
 * the credibility blend, and the end-to-end callable path (writes, links, stale clean-up).
 * Parts 1–2 are pure (synthetic data); part 3 runs runProjections against the emulator.
 *
 *   firebase emulators:exec --only functions,firestore,auth "npx tsx test-projections.js"
 */
import { createRequire } from "module";
import { requireEmulator } from "./test-support.js";

requireEmulator("test-projections.js");
process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || "pwhl-fantasy-mobile-26";
const require = createRequire(import.meta.url);
const { learnModel } = require("./functions/projections/model.js");
const { projectSeason } = require("./functions/projections/engine.js");
const { runProjections } = require("./functions/projections/run.js");
const { rowId } = require("./functions/external/parsers.js");
const fnRequire = createRequire(new URL("./functions/index.js", import.meta.url));
const { initializeApp } = fnRequire("firebase-admin/app");
const { getFirestore } = fnRequire("firebase-admin/firestore");
const db = getFirestore(initializeApp({ projectId: "pwhl-fantasy-mobile-26" }, "test-projections"));

let failures = 0;
const check = (ok, label) => { console.log(`${ok ? "✅" : "❌"} ${label}`); if (!ok) failures++; };
const near = (a, b, tol = 1e-3) => Math.abs(a - b) <= tol;

// ── Synthetic league ────────────────────────────────────────────────────────────
const line = (pid, label, pos, gp, s = {}) => ({
  playerId: pid, seasonId: label, label, type: "regular", name: pid, birthdate: "1998-01-01", position: pos, teamId: "1", gp,
  g: 0, a: 0, plusMinus: 0, ppg: 0, ppa: 0, ppp: 0, shg: 0, sha: 0, shp: 0, pim: 0, sog: 0, blocks: 0, hits: 0, toi: 0,
  wins: 0, losses: 0, otl: 0, ga: 0, saves: 0, shutouts: 0, ...s,
});
const ncaaRow = (id, season, pos, gp, s) => ({ source: "ncaa", league: "NCAA", season, team: "U", name: id, normName: id, position: pos, sourcePlayerId: id, gp, g: 0, a: 0, pim: 0, sog: 0, plusMinus: 0, ppg: 0, shg: 0, blocks: 0, ...s });

const lines = [], rows = [], links = new Map(), pool = [];
// 10 forwards: NCAA 2023-24 (30 GP, 15 G, 18 A) → PWHL 2024-25 (30 GP, 9 G, 9 A): raw factors G 0.6, A 0.5.
for (let i = 0; i < 10; i++) {
  const pid = `pair${i}`;
  const r = ncaaRow(`n${i}`, "2023-24", "F", 30, { g: 15, a: 18, sog: 100, pim: 10, blocks: 10, ppg: 3, shg: 1 });
  rows.push(r);
  links.set(pid, { draft: null, ncaa: [rowId(r)], olympics: [], sdhl: [], worlds: [], method: {} });
  lines.push(line(pid, "2024-25", "F", 30, { g: 9, a: 9, sog: 70, pim: 10, blocks: 9, ppp: 4, shp: 1, hits: 20, toi: 30 * 900 }));
}
// 40 veteran forwards with 2025-26 seasons (0.3 G, 0.4 A per game) — the veteran prior and the VORP field.
for (let i = 0; i < 40; i++) {
  const pid = `vet${i}`;
  lines.push(line(pid, "2025-26", "F", 30, { g: 9 + (i % 5), a: 12, plusMinus: 2, sog: 60, pim: 8, blocks: 10, hits: 25, ppp: 4, shp: 0, toi: 30 * 950 }));
  lines.push(line(pid, "2023-24", "F", 24, { g: 8, a: 10, plusMinus: 1, sog: 50, pim: 6, blocks: 8, hits: 20, ppp: 3, toi: 24 * 950 })); // not a rookie in 2025-26
  pool.push({ playerId: pid, name: `Vet ${i}`, position: "F", birthdate: "1997-01-01", teamId: "1" });
}
// Two 2025-26 rookie forwards drafted 1st (strong first season) and 30th (weak), for the band prior.
lines.push(line("r_top", "2025-26", "F", 30, { g: 12, a: 12, sog: 75, hits: 20, toi: 30 * 950 }));
lines.push(line("r_late", "2025-26", "F", 30, { g: 2, a: 3, sog: 30, hits: 10, toi: 30 * 700 }));
links.set("r_top", { draft: { year: 2025, pick: 1, round: 1 }, ncaa: [], olympics: [], sdhl: [], worlds: [], method: {} });
links.set("r_late", { draft: { year: 2025, pick: 30, round: 5 }, ncaa: [], olympics: [], sdhl: [], worlds: [], method: {} });
// Three undrafted 2025-26 rookies (camp signings) with modest seasons: the undrafted band.
for (const u of ["u1", "u2", "u3"]) lines.push(line(u, "2025-26", "F", 20, { g: 1, a: 2, sog: 15, hits: 8, toi: 20 * 650 }));

// The 2026-27 subjects.
const star = ncaaRow("star", "2025-26", "F", 30, { g: 30, a: 36, sog: 200, pim: 10, blocks: 12, ppg: 8, shg: 2 });
rows.push(star);
links.set("rookie_star", { draft: { year: 2026, pick: 2, round: 1 }, ncaa: [rowId(star)], olympics: [], sdhl: [], worlds: [], method: {} });
pool.push({ playerId: "rookie_star", name: "Rookie Star", position: "F", birthdate: "2003-03-03", teamId: "2" });
pool.push({ playerId: "nobody", name: "Camp Invitee", position: "F", birthdate: "2002-02-02", teamId: "2" });

const target = { id: "T", label: "2026-27", start: "2026-12-04" };

function part1() {
  console.log("\nPART 1 — learned conversion and priors");
  const model = learnModel({ lines, rows, links, targetLabel: target.label });
  const f = model.factors.ncaa.F;
  // pooled raw: G (270/300)/(150/300)... per player 9/30 ÷ 15/30 = 0.6; A 9/30 ÷ 18/30 = 0.5; shrunk with K=8 toward 0.6.
  check(f.n === 10 && near(f.g.raw, 0.6) && near(f.a.raw, 0.5), `raw pooled factors from 10 pairs: goals ${f.g.raw}, assists ${f.a.raw}`);
  check(near(f.g.value, (10 * 0.6 + 8 * 0.6) / 18) && near(f.a.value, (10 * 0.5 + 8 * 0.6) / 18, 1e-4), `shrunk toward the prior: goals ${f.g.value}, assists ${f.a.value}`);
  check(model.factors.ncaa.D.n === 0 && model.factors.ncaa.D.g.value === 0.6, "no defender pairs: the prior factor is used");
  const top = model.priors.rookie.F["1-6"], late = model.priors.rookie.F["25+"];
  check(top.rates.g > late.rates.g && top.n === 1 && late.n === 1, `draft band prior: picks 1–6 rookie goals/game ${top.rates.g} > picks 25+ ${late.rates.g}`);
  return model;
}

function part2(model) {
  console.log("\nPART 2 — the blend");
  const run = (opts) => projectSeason({ pool, lines, rows, links, model, target, options: opts }).projections;
  const full = run({});
  const base = run({ external: false, draftPrior: false });
  const p = (arr, id) => arr.find(x => x.playerId === id);
  const vetMedian = full.filter(x => x.playerId.startsWith("vet")).map(x => x.projectedFPP).sort((a, b) => a - b)[20];
  const star = p(full, "rookie_star"), starBase = p(base, "rookie_star"), nobody = p(full, "nobody");
  check(star.projectedFPP > vetMedian * 0.85, `a top pick with strong college numbers projects near a mid-level veteran (${star.projectedFPP} vs median ${vetMedian})`);
  check(star.projectedFPP > starBase.projectedFPP * 1.4, `…and far above the PWHL-only baseline (${starBase.projectedFPP})`);
  check(nobody.projectedFPP < star.projectedFPP * 0.6 && nobody.priorBand === "undrafted", `an undrafted player with no outside data stays low (${nobody.projectedFPP})`);
  check(star.evidence.some(e => e.source === "ncaa" && e.season === "2025-26") && star.priorBand === "1-6" && star.rookie, "the rookie's evidence lists her college season and her draft band");

  // A veteran gains an Olympic line: her projection moves, but by less than 10 %.
  const olyRow = { source: "olympics", league: "Olympics", season: "2025-26", team: "CAN", name: "v", normName: "v", position: "F", sourcePlayerId: "o1", gp: 7, g: 6, a: 5, pim: 2, sog: 25, plusMinus: 6, ppg: 0, shg: 0, blocks: 0 };
  const links2 = new Map(links); links2.set("vet0", { draft: null, ncaa: [], olympics: [rowId(olyRow)], sdhl: [], worlds: [], method: {} });
  const withOly = projectSeason({ pool, lines, rows: [...rows, olyRow], links: links2, model, target }).projections;
  const before = p(full, "vet0").projectedFPPPerGame, after = p(withOly, "vet0").projectedFPPPerGame; // the rate: games depend on roster order
  check(after !== before && Math.abs(after - before) / before < 0.1, `a veteran's Olympic line moves her points per game by under 10% (${before} → ${after})`);

  // A drafted player on no roster (retired before camp): 0 once camp rosters are out.
  const withRosters = [...pool.map(x => ({ ...x, universeSource: "roster" })), { playerId: "gone", name: "Retired Draftee", position: "F", birthdate: "2004-01-01", teamId: "FA", universeSource: "draft" }];
  const links3 = new Map(links); links3.set("gone", { draft: { year: 2026, pick: 5, round: 1 }, ncaa: [rowId(star)], olympics: [], sdhl: [], worlds: [], method: {} });
  const gone = projectSeason({ pool: withRosters, lines, rows, links: links3, model, target }).projections.find(x => x.playerId === "gone");
  check(gone.projectedFPP === 0 && gone.expectedGamesPlayed === 0 && gone.notOnRoster && gone.priorBand === "not_on_roster", "a drafted player on no roster projects to 0.00 once camp rosters are out");
  const early = projectSeason({ pool: [withRosters.at(-1)], lines, rows, links: links3, model, target }).projections[0];
  check(early.projectedFPP > 0, `before any camp roster exists she is projected normally (${early.projectedFPP})`);

  const again = run({});
  check(JSON.stringify(again) === JSON.stringify(full), "the same inputs give identical output");
  check(full.every((x, i) => x.overallRank === i + 1) && full.some(x => x.vorpScore <= 0) && full.every(x => Number.isFinite(x.projectedFPP)), "ranks and VORP are assigned to every player");
}

function partGoalies() {
  console.log("\nPART 2b — goalie games (depth chart)");
  const { goalieGames, learnGoalieDepth } = require("./functions/projections/playingTime.js");
  const gl = (pid, label, team, gp) => line(pid, label, "G", gp, { teamId: team });
  // History, two seasons of 30 games: team A, starter 24 and backup 6; team B, a 15/15 tandem.
  const hist = [];
  for (const label of ["2024-25", "2025-26"]) {
    hist.push(gl("starter", label, "A", 24), gl("backup", label, "A", 6));
    hist.push(gl("tandem1", label, "B", 15), gl("tandem2", label, "B", 15));
    hist.push({ ...line(`f_${label}`, label, "F", 30), teamId: "A" }, { ...line(`f2_${label}`, label, "F", 30), teamId: "B" });
  }
  const depth = learnGoalieDepth(hist, "2026-27");
  check(depth.n === 4 && depth.shares[0] > depth.shares[1], `depth shares learned from 4 team-seasons: ${depth.shares.join(", ")}`);
  const goalies = [
    { playerId: "starter", teamId: "A" }, { playerId: "camp1", teamId: "A" }, { playerId: "camp2", teamId: "A" }, { playerId: "camp3", teamId: "A" },
    { playerId: "tandem1", teamId: "B" }, { playerId: "tandem2", teamId: "B" }, { playerId: "free", teamId: "FA" },
  ];
  const g = goalieGames({ goalies, lines: hist, targetLabel: "2026-27", depth, teamGames: 30 });
  check(g.get("starter").games > 20, `a starter with camp goalies behind her (her backup left) keeps her starts (${g.get("starter").games.toFixed(1)} of 30)`);
  check(g.get("camp1").games === g.get("camp3").games && g.get("camp1").games < 4, `camp goalies with no PWHL games split the rest evenly (${g.get("camp1").games.toFixed(2)} each)`);
  check(Math.abs(g.get("tandem1").games - g.get("tandem2").games) < 1e-9, "a tandem with equal history splits starts evenly");
  check(g.get("free").games === 0, "a goalie with no PWHL team plays 0 games");
}

function partSkaterGames() {
  console.log("\nPART 2d — skater games (availability and roster capacity)");
  const { skaterGames } = require("./functions/projections/playingTime.js");
  // History: 14 forwards on team A who played every game last season; capacity 12 forwards a game.
  const hist = [];
  for (let i = 0; i < 14; i++) hist.push({ ...line(`v${i}`, "2025-26", "F", 30), teamId: "A" });
  const availability = { vet: { mean: 0.8 }, rookie: { "1-6": { mean: 0.9 }, undrafted: { mean: 0.4 } }, perTeamGame: { F: 12, D: 6 } };
  const skaters = [
    ...Array.from({ length: 14 }, (_, i) => ({ playerId: `v${i}`, teamId: "A", position: "F", rookie: false, band: "undrafted", priority: 2 - i * 0.05 })),
    ...Array.from({ length: 6 }, (_, i) => ({ playerId: `inv${i}`, teamId: "A", position: "F", rookie: true, band: "undrafted", priority: 0.3 })),
    { playerId: "top", teamId: "A", position: "F", rookie: true, band: "1-6", priority: 1.9 },
    { playerId: "nobody", teamId: "FA", position: "F", rookie: true, band: "undrafted", priority: 0.5 },
  ];
  const g = skaterGames({ skaters, lines: hist, targetLabel: "2026-27", availability, teamGames: 30, rostersOut: true });
  const total = [...g.entries()].filter(([id]) => id !== "nobody").reduce((s, [, x]) => s + x.games, 0);
  check(Math.abs(total - 12 * 30) < 1e-6, `a crowded camp is cut to the team's capacity (${total.toFixed(1)} forward-games = 12 × 30)`);
  check(g.get("v0").games > 25 && g.get("top").games > 20, `regulars and a top pick keep most games (${g.get("v0").games.toFixed(1)}, ${g.get("top").games.toFixed(1)})`);
  check(g.get("inv0").games < 3 && g.get("inv0").games === g.get("inv5").games, `undrafted camp invitees share what is left evenly (${g.get("inv0").games.toFixed(2)} each)`);
  check(g.get("nobody").games === 0, "a skater with no PWHL team plays 0 games once rosters are out");
}

function partRegression() {
  console.log("\nPART 2c — regression by stat stability");
  const { learnStatPriorGames, regularByPlayer } = require("./functions/projections/model.js");
  // 50 players, two seasons of 30 games: shots repeat exactly (stable), plus/minus is reshuffled (noise).
  const ls = [];
  for (let i = 0; i < 50; i++) {
    ls.push(line(`p${i}`, "2024-25", "F", 30, { sog: 30 + i * 2, plusMinus: (i * 7) % 11 - 5, g: 3 + (i % 9), toi: 30 * 900 }));
    ls.push(line(`p${i}`, "2025-26", "F", 30, { sog: 31 + i * 2, plusMinus: (i * 5) % 13 - 6, g: 3 + ((i + 2) % 9), toi: 30 * 900 }));
  }
  const k = learnStatPriorGames(regularByPlayer(ls, "2026-27"), "2026-27");
  check(k.pairs === 50 && k.weights.sog === 4 && k.weights.plusMinus === 150, `stable shots get the least prior (${k.weights.sog} games), noisy plus/minus the most (${k.weights.plusMinus})`);
  const few = learnStatPriorGames(regularByPlayer(ls.slice(0, 20), "2026-27"), "2026-27");
  check(few.weights === null, "with fewer than 40 season pairs the single prior weight is kept");
}

function partShooting(model) {
  console.log("\nPART 2e — shooting-percentage regression");
  // Two veterans with the same shots a game as the league: one scored on 37% of her shots (luck), one on 5%.
  const extra = [
    line("lucky", "2025-26", "F", 30, { g: 22, a: 12, sog: 60, hits: 25, blocks: 10, toi: 30 * 950 }),
    line("lucky", "2023-24", "F", 24, { g: 8, a: 10, sog: 50, toi: 24 * 950 }),
    line("cold", "2025-26", "F", 30, { g: 3, a: 12, sog: 60, hits: 25, blocks: 10, toi: 30 * 950 }),
    line("cold", "2023-24", "F", 24, { g: 8, a: 10, sog: 50, toi: 24 * 950 }),
  ];
  const subjects = [
    { playerId: "lucky", name: "Lucky", position: "F", birthdate: "1997-01-01", teamId: "1" },
    { playerId: "cold", name: "Cold", position: "F", birthdate: "1997-01-01", teamId: "1" },
  ];
  const run = (constants) => {
    const out = projectSeason({ pool: subjects, lines: [...lines, ...extra], rows, links, model, target, options: { constants } }).projections;
    return Object.fromEntries(out.map(p => [p.playerId, p.projected_season_stats.goals / p.expectedGamesPlayed]));
  };
  const on = run({}), off = run({ SH_WEIGHT: 0 });
  check(on.lucky < off.lucky && on.cold > off.cold, `a lucky shooter is projected lower (${off.lucky.toFixed(3)} → ${on.lucky.toFixed(3)} goals a game), a cold one higher (${off.cold.toFixed(3)} → ${on.cold.toFixed(3)})`);
  check(on.lucky > on.cold, "her own shooting still counts: the lucky shooter stays ahead");
}

// ── Part 3: the callable path in the emulator ─────────────────────────────────────
const S = "9931", PREV = "9930";
const created = [];
async function part3() {
  console.log("\nPART 3 — runProjections end to end (emulator)");
  const set = async (ref, data) => { await ref.set(data); created.push(ref); };
  await set(db.collection("pwhl_seasons").doc(PREV), { season_id: PREV, season_name: "Test 2025-26", career: "1", playoff: "0", start_date: "2025-11-21" });
  await set(db.collection("pwhl_seasons").doc(S), { season_id: S, season_name: "Test 2026-27", career: "1", playoff: "0", start_date: "2026-12-04" });
  // Laila Edwards (a real 2026 draftee in functions/data/drafts/2026.json) and one veteran.
  await set(db.collection("pwhl_players").doc(`${S}_330`), { player_id: "330", season_id: S, first_name: "Laila", last_name: "Edwards", position: "D", birthdate: "2004-01-15", current_team_id: "12" });
  await set(db.collection("pwhl_players").doc(`${S}_7`), { player_id: "7", season_id: S, first_name: "Test", last_name: "Veteran", position: "F", birthdate: "1996-01-01", current_team_id: "1" });
  await set(db.collection("pwhl_player_stats").doc(`${PREV}_7`), { player_id: "7", season_id: PREV, name: "Test Veteran", position: "F", games_played: "30", goals: "10", assists: "12", shots: "70", hits: "20", shots_blocked_by_player: "8", plus_minus: "3", power_play_points: "5", ice_time: "27000" });
  const ncaa = { source: "ncaa", league: "NCAA", season: "2025-26", team: "Wisconsin", name: "Laila Edwards", normName: "laila edwards", position: "D", rawPosition: "D", class: "Sr", sourcePlayerId: "2680", gp: 28, g: 12, a: 33, pim: 8, sog: 87, plusMinus: 27, ppg: 4, shg: 0, blocks: 25, pageKey: "test" };
  await set(db.collection("external_player_seasons").doc(rowId(ncaa)), ncaa);
  // A stale projection doc for a player who is not in the pool any more.
  await set(db.collection("pwhl_projections").doc(S).collection("player_projections").doc("999"), { playerId: "999", projectedFPP: 50 });

  const res = await runProjections(db, S, { log: () => {} });
  const projCol = db.collection("pwhl_projections").doc(S).collection("player_projections");
  const edwards = (await projCol.doc("330").get()).data();
  check(res.success && res.processedCount === 2 && res.removedStale === 1 && !(await projCol.doc("999").get()).exists, "2 players projected; the stale projection doc is deleted");
  check(edwards.rookie && edwards.priorBand === "1-6" && edwards.evidence.some(e => e.source === "ncaa") && edwards.projected_season_stats.goals > 0, `Edwards: rookie, draft band 1–6 (pick 4 from the 2026 draft file), college evidence; ${edwards.projectedFPP} pts`);
  const link = (await db.collection("player_links").doc("330").get()).data();
  check(link?.draft?.pick === 4 && link.ncaa.length === 1, "player_links/330 records the draft pick and the college row");
  const model = (await db.collection("pwhl_projection_models").doc(S).get()).data();
  check(model?.factors?.ncaa?.D && model.summary.rookiesWithOutsideData === 1, "pwhl_projection_models/{season} stores the factors and the run summary");
  check(["projectedFPP", "vorpScore", "overallRank", "positionalRank", "expectedGamesPlayed"].every(k => k in edwards) && "projected_season_stats" in edwards, "the projection doc keeps every field the draft ranking and the app read");
  created.push(db.collection("player_links").doc("330"), db.collection("player_links").doc("7"), db.collection("pwhl_projection_models").doc(S), projCol.doc("330"), projCol.doc("7"));
}

try {
  const model = part1();
  part2(model);
  partGoalies();
  partRegression();
  partSkaterGames();
  partShooting(model);
  await part3();
} catch (err) {
  console.error("❌ unexpected error:", err.stack || err);
  failures++;
} finally {
  for (const ref of created.reverse()) { try { await db.recursiveDelete(ref); } catch { await ref.delete().catch(() => {}); } }
}
console.log(failures ? `\n${failures} check(s) failed.` : "\nAll checks passed.");
process.exit(failures ? 1 : 0);
