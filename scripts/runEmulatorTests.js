/**
 * Runs every emulator test script one at a time and prints a summary (CI, and by hand):
 *
 *   firebase emulators:exec --only functions,firestore,auth,storage "node scripts/runEmulatorTests.js"
 *   firebase emulators:exec --only firestore,auth "node scripts/runEmulatorTests.js --no-functions"
 *
 * Scripts in NO_FUNCTIONS call a trigger's module directly and must run WITHOUT the Functions emulator: with it, the
 * real trigger writes the same documents at the same time and the test's "nothing rewritten" check fails.
 * `npm run test:emulator` runs both groups.
 *
 * `emulators:exec` sets FIRESTORE_EMULATOR_HOST and FIREBASE_AUTH_EMULATOR_HOST; every script refuses to run
 * without them (test-support.js#requireEmulator). Pass script names to run only those. Exits 1 if any script fails.
 *
 * The order matters a little: scripts that run the real sync wait for their background writes, but run the pure and
 * small ones first so a broken setup fails fast.
 */
import { spawnSync } from "node:child_process";

const SCRIPTS = [
  // Pure logic (no emulator needed, cheap).
  "test-home-cards.js",
  "test-pwhl-schedule.js",
  "test-league-value.js",
  // Emulator.
  "test-client-errors.js",
  "test-admin-callables.js",
  "test-league-rules.js",
  "test-league-manager.js",
  "test-name-safety.js",
  "test-customer-support.js",
  "test-public-home.js",
  "test-news.js",
  "test-team-logos.js",
  "test-time-machine.js",
  "verify-test-league.js",
  "test-daily-lineups.js",
  "test-matchup-resolution.js",
  "test-bot-draft.js",
  "test-draft-roster-needs.js",
  "test-draft-queue.js",
  "test-draft-rankings.js",
  "test-league-schedule.js",
  "test-server-transactions.js",
  "test-playoffs.js",
  "test-live-scoring.js",
  "test-player-universe.js",
  "test-season-pool.js",
  "test-external-sources.js",
  "test-projections.js",
  // These read the live PWHL feed (network) and write only to the emulator.
  "test-season-weeks.js",
  "test-data-sync.js",
  "test-beta-rehearsal.js",
];

const NO_FUNCTIONS = ["test-live-scores.js"];

if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) {
  console.error("❌ Run this inside `firebase emulators:exec` (FIRESTORE_EMULATOR_HOST and FIREBASE_AUTH_EMULATOR_HOST are not set).");
  process.exit(1);
}

const args = process.argv.slice(2);
const group = args.includes("--no-functions") ? NO_FUNCTIONS : SCRIPTS;
const only = args.filter(a => !a.startsWith("--"));
const list = only.length ? group.filter(s => only.includes(s)) : group;
const results = [];
for (const script of list) {
  console.log(`\n━━━━━━━━ ${script} ━━━━━━━━`);
  const started = Date.now();
  const run = spawnSync("npx", ["tsx", script], { stdio: "inherit", env: process.env });
  const seconds = Math.round((Date.now() - started) / 1000);
  results.push({ script, ok: run.status === 0, seconds });
}

console.log("\n━━━━━━━━ Summary ━━━━━━━━");
for (const r of results) console.log(`${r.ok ? "✅" : "❌"} ${r.script} (${r.seconds} s)`);
const failed = results.filter(r => !r.ok);
console.log(failed.length ? `\n${failed.length} of ${results.length} failed.` : `\nAll ${results.length} passed.`);
process.exit(failed.length ? 1 : 0);
