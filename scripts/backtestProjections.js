/**
 * Backtest the projection model: project past seasons using only data from before them, then
 * compare with what happened. Prints the scoreboard (functions/projections/scoreboard.js) for
 * 2024-25 and 2025-26 next to functions/projections/scoreboard-baseline.json and exits 1 when any
 * line is worse. A model change must keep this at 0 (CEO, 2026-12-02).
 *
 * From the emulator (with --load it first fills the emulator from the live feeds, ~5 minutes,
 * read-only on the web):
 *
 *   firebase emulators:exec --only functions,firestore,auth \
 *     "npx tsx scripts/backtestProjections.js --load --save scratch/backtest"
 *
 * From saved inputs (no emulator, seconds):
 *
 *   npx tsx scripts/backtestProjections.js --from scratch/backtest
 *
 * --load              fill the emulator from the live feeds first
 * --save DIR          write each season's inputs to DIR/inputs-<S>.json (scratch/ is gitignored)
 * --from DIR          read inputs from DIR instead of the emulator
 * --seasons 5,8       seasons to score (default 5 = 2024-25 and 8 = 2025-26)
 * --update-baseline   write the current scoreboard to scoreboard-baseline.json
 * --season S          the season for the rookie and baseline comparison detail (default 8)
 * --show T            also print the top of the projection for season T (e.g. 11 = 2026-27)
 * --grid              try a small grid of reliability/decay settings and print the best
 */
import { createRequire } from "module";
import fs from "fs";
import path from "path";

const require = createRequire(import.meta.url);
const arg = (name, dflt) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : dflt; };
const has = (name) => process.argv.includes(name);
const FROM = arg("--from", null);
const SAVE = arg("--save", null);
const SEASONS = arg("--seasons", "5,8").split(",").map(s => s.trim());
const SEASON = arg("--season", "8");
const SHOW = arg("--show", null);
const BASELINE = new URL("../functions/projections/scoreboard-baseline.json", import.meta.url);

const { projectFromInputs } = require("../functions/projections/run.js");
const { projectSeason, DEFAULTS } = require("../functions/projections/engine.js");
const { scoreSeason, linePoints, campPool, pairedPreseason, compareBoards } = require("../functions/projections/scoreboard.js");
const { loadProjectionInputs } = require("../functions/projections/inputs.js");

let db = null;
if (!FROM) {
  const { requireEmulator } = await import("../test-support.js");
  requireEmulator("scripts/backtestProjections.js");
  process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || "pwhl-fantasy-mobile-26";
  const fnRequire = createRequire(new URL("../functions/index.js", import.meta.url));
  const { initializeApp } = fnRequire("firebase-admin/app");
  const { getFirestore } = fnRequire("firebase-admin/firestore");
  db = getFirestore(initializeApp({ projectId: "pwhl-fantasy-mobile-26" }, "backtest"));
  if (has("--load")) {
    const { runSync } = require("../functions/dataSync.js");
    const { runExternalSync } = require("../functions/external/sync.js");
    console.log("Loading the PWHL feed (all seasons)…");
    await runSync(db, { target: "all", maxSummaries: 0, sleepMs: 50, log: () => {} });
    console.log("Loading outside-league stats (all seasons)…");
    const r = await runExternalSync(db, { scope: "all", log: (m) => console.log("  " + m) });
    console.log(`  ${r.rows} rows, ${r.errors} errors`);
  }
}

const cache = new Map();
async function inputsFor(S) {
  if (cache.has(S)) return cache.get(S);
  const file = FROM && path.join(FROM, `inputs-${S}.json`);
  const inputs = file ? JSON.parse(fs.readFileSync(file, "utf8")) : await loadProjectionInputs(db, S);
  if (SAVE) { fs.mkdirSync(SAVE, { recursive: true }); fs.writeFileSync(path.join(SAVE, `inputs-${S}.json`), JSON.stringify(inputs)); }
  cache.set(S, inputs);
  return inputs;
}

const prevLabel = (label) => { const y = Number(label.slice(0, 4)) - 1; return `${y}-${String(y + 1).slice(2)}`; };

/** Scoreboard for one season, both pools. */
function board(inputs, options = {}) {
  const label = inputs.target.label, priorLabel = prevLabel(label);
  const roster = projectFromInputs(inputs, options);
  const pre = pairedPreseason(inputs.seasons, inputs.target);
  const camp = pre ? projectFromInputs(inputs, { ...options, pool: campPool(inputs.pool, inputs.lines, pre.id) }) : null;
  return {
    run: roster,
    scores: {
      roster: scoreSeason({ projections: roster.projections, lines: inputs.lines, label, priorLabel }),
      ...(camp ? { camp: scoreSeason({ projections: camp.projections, lines: inputs.lines, label, priorLabel }) } : {}),
    },
  };
}

// ── Scoreboard ───────────────────────────────────────────────────────────────────
const current = {};
const runs = {};
for (const S of SEASONS) {
  const inputs = await inputsFor(S);
  const b = board(inputs);
  if (!b.scores.roster.skaters.n) { console.log(`Season ${S} (${inputs.target.label}) has no results yet: not scored.`); continue; }
  current[S] = b.scores;
  runs[S] = { inputs, ...b.run };
}
const baseline = fs.existsSync(BASELINE) ? JSON.parse(fs.readFileSync(BASELINE, "utf8")) : null;
const rows = compareBoards(baseline?.seasons, current);
const fmt = (x) => (x === null || x === undefined ? "—" : String(x));
console.log(`\nSCOREBOARD (default scoring; skaters = 10+ games; pool = every pool player, 0 if she never played)`);
console.log(`Baseline: ${baseline ? baseline.note : "none"}`);
console.log(`${"season".padEnd(8)}${"pool".padEnd(8)}${"group".padEnd(9)}${"measure".padEnd(18)}${"baseline".padStart(10)}${"now".padStart(10)}`);
for (const r of rows) {
  const label = runs[r.season]?.inputs.target.label || r.season;
  console.log(`${label.padEnd(8)}${r.pool.padEnd(8)}${r.group.padEnd(9)}${r.key.padEnd(18)}${fmt(r.before).padStart(10)}${fmt(r.now).padStart(10)}${r.worse ? "  ✗ WORSE" : r.before !== null && r.now !== r.before ? "  ✓" : ""}`);
}
const worse = rows.filter(r => r.worse);
console.log(worse.length ? `\n✗ ${worse.length} line(s) worse than the baseline.` : "\n✓ No line is worse than the baseline.");

if (has("--update-baseline")) {
  const note = arg("--note", `updated ${new Date().toISOString().slice(0, 10)}`);
  fs.writeFileSync(BASELINE, JSON.stringify({ note, seasons: current }, null, 2) + "\n");
  console.log(`Wrote ${BASELINE.pathname}`);
}

// ── Detail for one season: rookies, baseline model, grid ───────────────────────────
if (runs[SEASON]) {
  const { inputs, links, model } = runs[SEASON];
  const actual = new Map(inputs.lines.filter(l => l.seasonId === String(SEASON) && l.type === "regular").map(l => [l.playerId, l]));
  const rookieIds = new Set(inputs.bios.filter(b => b.firstPwhlLabel === inputs.target.label).map(b => b.playerId));
  const evaluate = (options) => projectSeason({ pool: inputs.pool, lines: inputs.lines, rows: inputs.rows, links, model, target: inputs.target, options }).projections;
  const full = evaluate({}), base = evaluate({ external: false, draftPrior: false });
  console.log(`\nRookies of ${inputs.target.label}: projected vs actual points per game (model · PWHL-only baseline · actual)`);
  for (const p of full.filter(x => rookieIds.has(x.playerId) && actual.get(x.playerId)?.gp >= 10).sort((a, b) => b.projectedFPP - a.projectedFPP).slice(0, 15)) {
    const a = actual.get(p.playerId), b = base.find(x => x.playerId === p.playerId);
    const rate = (x) => (x.expectedGamesPlayed ? x.projectedFPP / x.expectedGamesPlayed : 0).toFixed(2);
    console.log(`  ${p.playerName.padEnd(26)} ${p.position} ${p.priorBand.padEnd(9)} ${rate(p)}  ${rate(b)}  ${(linePoints(a) / a.gp).toFixed(2)}  [${p.evidence.map(e => e.source).join(",")}]`);
  }
  if (has("--grid")) {
    let best = null;
    for (const rel of [0.25, 0.5, 0.75, 1.0]) for (const decay of [0.5, 0.65, 0.8]) for (const prior of [4, 8, 16]) {
      const constants = { RELIABILITY: { ncaa: rel, sdhl: rel, olympics: rel * 0.7, worlds: rel * 0.7 }, DECAY: decay, PRIOR_GAMES: prior };
      const s = scoreSeason({ projections: evaluate({ constants }), lines: inputs.lines, label: inputs.target.label, priorLabel: prevLabel(inputs.target.label) });
      if (!best || s.skaters.perGameMAE < best.s.skaters.perGameMAE) best = { s, constants };
    }
    console.log(`\nGrid best (skater per-game MAE ${best.s.skaters.perGameMAE}): ${JSON.stringify(best.constants)}`);
    console.log(`Defaults: ${JSON.stringify({ RELIABILITY: DEFAULTS.RELIABILITY, DECAY: DEFAULTS.DECAY, PRIOR_GAMES: DEFAULTS.PRIOR_GAMES })}`);
  }
}

if (SHOW) {
  const t = projectFromInputs(await inputsFor(SHOW));
  console.log(`\nSeason ${SHOW} (${t.inputs.target.label}): ${t.projections.length} players; ambiguous ${t.report.ambiguous.length}`);
  for (const p of t.projections.slice(0, 40)) console.log(`  ${String(p.overallRank).padStart(3)}. ${p.playerName.padEnd(26)} ${p.position} ${p.projectedFPP.toFixed(1).padStart(6)} in ${String(p.expectedGamesPlayed).padStart(5)} GP  ${p.rookie ? `rookie (${p.priorBand})` : ""}`);
  for (const p of t.projections.filter(x => x.notOnRoster)) console.log(`  drafted, on no roster: ${p.playerName} → ${p.projectedFPP} pts`);
}

if (db && runs["8"]) {
  await db.collection("pwhl_projection_models").doc("8").set({ backtest: { scoreboard: current["8"], ranAt: new Date().toISOString() } }, { merge: true });
}
process.exit(worse.length ? 1 : 0);
