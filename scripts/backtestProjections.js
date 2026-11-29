/**
 * Backtest the projection model: project a past season using only data from before it, then
 * compare with what actually happened. Compares the full model (outside data + draft position)
 * with a PWHL-only baseline (no outside data, every rookie on the undrafted prior — close to the
 * old engine, which gave every rookie the lowest tier because the feed has no draft data).
 *
 * Emulator only. With --load it first fills the emulator from the live feeds (PWHL sync for all
 * seasons, outside-league sync for all seasons; ~5 minutes, read-only on the web):
 *
 *   firebase emulators:exec --only functions,firestore,auth \
 *     "npx tsx scripts/backtestProjections.js --load --season 8 --show 11"
 *
 * --season S   the season to backtest (default 8 = 2025-26 regular season)
 * --show T     also print the top of the real projection for season T (e.g. 11 = 2026-27)
 * --grid       try a small grid of reliability/decay settings and print the best
 */
import { createRequire } from "module";
import { requireEmulator } from "../test-support.js";

requireEmulator("scripts/backtestProjections.js");
process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || "pwhl-fantasy-mobile-26";
const require = createRequire(import.meta.url);
const fnRequire = createRequire(new URL("../functions/index.js", import.meta.url));
const { initializeApp } = fnRequire("firebase-admin/app");
const { getFirestore } = fnRequire("firebase-admin/firestore");
const db = getFirestore(initializeApp({ projectId: "pwhl-fantasy-mobile-26" }, "backtest"));
const { runSync } = require("../functions/dataSync.js");
const { runExternalSync } = require("../functions/external/sync.js");
const { computeProjections } = require("../functions/projections/run.js");
const { projectSeason, SCORING, DEFAULTS } = require("../functions/projections/engine.js");

const arg = (name, dflt) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : dflt; };
const SEASON = arg("--season", "8");
const SHOW = arg("--show", null);

function actualFpp(l) {
  if (l.position === "G") {
    const m = SCORING.goalies;
    return l.wins * m.wins + l.otl * m.otl + l.ga * m.ga + l.saves * m.saves + l.shutouts * m.shutouts;
  }
  const m = SCORING.skaters;
  let f = l.g * m.goals + l.a * m.assists + l.plusMinus * m.plusMinus + l.ppp * m.ppp + l.shp * m.shp + l.sog * m.sog + l.hits * m.hits + l.blocks * m.blocks;
  if (l.position === "D") f += (l.g + l.a) * m.defensePoints;
  return f;
}

/** GP-weighted mean absolute error of fantasy points per game. */
function score(projections, actualByPid, filter) {
  let err = 0, w = 0, n = 0;
  for (const p of projections) {
    const a = actualByPid.get(p.playerId);
    if (!a || a.gp < 10 || !filter(p)) continue;
    const projPerGame = p.projectedFPP / (p.expectedGamesPlayed || 1);
    err += Math.abs(projPerGame - actualFpp(a) / a.gp) * a.gp; w += a.gp; n++;
  }
  return { mae: w ? err / w : NaN, players: n };
}

/** Spearman rank correlation of projected vs actual points per game (1 = same order). */
function spearman(projections, actualByPid, filter) {
  const pairs = projections.filter(p => filter(p) && actualByPid.get(p.playerId)?.gp >= 10)
    .map(p => [p.projectedFPP / (p.expectedGamesPlayed || 1), actualFpp(actualByPid.get(p.playerId)) / actualByPid.get(p.playerId).gp]);
  const rank = (xs) => { const o = xs.map((x, i) => [x, i]).sort((a, b) => a[0] - b[0]); const r = []; o.forEach(([, i], k) => { r[i] = k; }); return r; };
  const a = rank(pairs.map(p => p[0])), b = rank(pairs.map(p => p[1])), n = pairs.length;
  if (n < 3) return NaN;
  const d2 = a.reduce((s, x, i) => s + (x - b[i]) ** 2, 0);
  return 1 - (6 * d2) / (n * (n * n - 1));
}

if (process.argv.includes("--load")) {
  console.log("Loading the PWHL feed (all seasons)…");
  await runSync(db, { target: "all", maxSummaries: 0, sleepMs: 50, log: () => {} });
  console.log("Loading outside-league stats (all seasons)…");
  const r = await runExternalSync(db, { scope: "all", log: (m) => console.log("  " + m) });
  console.log(`  ${r.rows} rows, ${r.errors} errors`);
}

const run = await computeProjections(db, SEASON);
const { inputs, links, model } = run;
const actual = new Map(inputs.lines.filter(l => l.seasonId === String(SEASON) && l.type === "regular").map(l => [l.playerId, l]));
const rookieIds = new Set(inputs.bios.filter(b => b.firstPwhlLabel === inputs.target.label).map(b => b.playerId));
const evaluate = (options) => {
  const { projections } = projectSeason({ pool: inputs.pool, lines: inputs.lines, rows: inputs.rows, links, model, target: inputs.target, options });
  return {
    projections,
    rookies: score(projections, actual, p => rookieIds.has(p.playerId)),
    rookieRankCorr: spearman(projections, actual, p => rookieIds.has(p.playerId)),
    veterans: score(projections, actual, p => !rookieIds.has(p.playerId)),
    all: score(projections, actual, () => true),
  };
};

console.log(`\nBACKTEST season ${SEASON} (${inputs.target.label}) — fantasy points per game, GP-weighted mean absolute error`);
console.log(`Factors learned from ${Object.entries(model.factors).map(([s, f]) => `${s} F:${f.F.n} D:${f.D.n}`).join(", ")} pairs.`);
const base = evaluate({ external: false, draftPrior: false });
const full = evaluate({});
const fmt = (x) => `${x.mae.toFixed(3)} (${x.players})`;
console.log(`                     rookies          veterans         all`);
console.log(`PWHL-only baseline   ${fmt(base.rookies).padEnd(17)}${fmt(base.veterans).padEnd(17)}${fmt(base.all)}`);
console.log(`Full model           ${fmt(full.rookies).padEnd(17)}${fmt(full.veterans).padEnd(17)}${fmt(full.all)}`);
console.log(`Rookie order (Spearman, 1 = perfect): baseline ${base.rookieRankCorr.toFixed(3)}, model ${full.rookieRankCorr.toFixed(3)}`);
for (const [source, byFam] of Object.entries(model.factors)) for (const fam of ["F", "D"]) {
  const f = byFam[fam];
  if (f.n) console.log(`  factor ${source} ${fam} (${f.n} pairs): ${Object.entries(f).filter(([k]) => k !== "n").map(([k, v]) => `${k}→${v.to} ${v.value}${v.raw !== null ? ` (raw ${v.raw})` : ""}`).join(", ")}`);
}

console.log("\nRookies of that season: projected vs actual points per game");
for (const p of full.projections.filter(x => rookieIds.has(x.playerId) && actual.get(x.playerId)?.gp >= 10).sort((a, b) => b.projectedFPP - a.projectedFPP).slice(0, 15)) {
  const a = actual.get(p.playerId);
  const b = base.projections.find(x => x.playerId === p.playerId);
  console.log(`  ${p.playerName.padEnd(26)} ${p.position} ${p.priorBand.padEnd(9)} model ${(p.projectedFPP / p.expectedGamesPlayed).toFixed(2)}  baseline ${(b.projectedFPP / b.expectedGamesPlayed).toFixed(2)}  actual ${(actualFpp(a) / a.gp).toFixed(2)}  [${p.evidence.map(e => e.source).join(",")}]`);
}

if (process.argv.includes("--grid")) {
  let best = null, bestRookie = null;
  for (const rel of [0.25, 0.5, 0.75, 1.0]) for (const decay of [0.5, 0.65, 0.8]) for (const prior of [4, 8, 16]) {
    const constants = { RELIABILITY: { ncaa: rel, sdhl: rel, olympics: rel * 0.7, worlds: rel * 0.7 }, DECAY: decay, PRIOR_GAMES: prior };
    const e = evaluate({ constants });
    if (!best || e.all.mae < best.all.mae) best = { ...e, constants };
    if (!bestRookie || e.rookies.mae < bestRookie.rookies.mae) bestRookie = { ...e, constants };
  }
  console.log(`\nGrid best (all): ${JSON.stringify(best.constants)} → rookies ${fmt(best.rookies)}, all ${fmt(best.all)}`);
  console.log(`Grid best (rookies): ${JSON.stringify(bestRookie.constants)} → rookies ${fmt(bestRookie.rookies)}, all ${fmt(bestRookie.all)}`);
  console.log(`Defaults: ${JSON.stringify({ RELIABILITY: DEFAULTS.RELIABILITY, DECAY: DEFAULTS.DECAY, PRIOR_GAMES: DEFAULTS.PRIOR_GAMES })}`);
}

await db.collection("pwhl_projection_models").doc(String(SEASON)).set({
  backtest: { baseline: { rookies: base.rookies, veterans: base.veterans, all: base.all, rookieRankCorr: base.rookieRankCorr }, model: { rookies: full.rookies, veterans: full.veterans, all: full.all, rookieRankCorr: full.rookieRankCorr }, ranAt: new Date().toISOString() },
}, { merge: true });

if (SHOW) {
  const t = await computeProjections(db, SHOW);
  console.log(`\nSeason ${SHOW} (${t.inputs.target.label}): ${t.projections.length} players; unmatched ${Math.max(...t.inputs.drafts.map(d => d.year))} draftees: ${t.report.unmatchedDraftees.filter(d => d.year === Math.max(...t.inputs.drafts.map(x => x.year))).map(d => d.name).join(", ") || "none"}; ambiguous ${t.report.ambiguous.length}`);
  for (const a of t.report.ambiguous.slice(0, 10)) console.log(`  ambiguous ${a.source}: ${a.name} → ${a.candidates.join(" | ")}`);
  for (const p of t.projections.slice(0, 40)) console.log(`  ${String(p.overallRank).padStart(3)}. ${p.playerName.padEnd(26)} ${p.position} ${p.projectedFPP.toFixed(1).padStart(6)}  ${p.rookie ? `rookie (${p.priorBand})` : ""} [${p.evidence.map(e => `${e.source} ${e.season}`).join(", ")}]`);
  for (const p of t.projections.filter(x => x.notOnRoster)) console.log(`  drafted, on no roster: ${p.playerName} → ${p.projectedFPP} pts (rank ${p.overallRank})`);
  const rk = t.projections.filter(p => p.rookie).slice(0, 15);
  console.log("  Top rookies:"); for (const p of rk) console.log(`    #${p.overallRank} ${p.playerName} ${p.position} ${p.projectedFPP.toFixed(1)} (${p.priorBand}) [${p.evidence.map(e => `${e.source} ${e.season} ${e.gp}gp`).join(", ")}]`);
}
process.exit(0);
