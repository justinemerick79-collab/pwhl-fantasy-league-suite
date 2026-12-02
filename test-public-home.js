/**
 * test-public-home.js
 *
 * Signed-out Home (CEO, 2026-12-02) reads the PWHL schedule, teams, live state, box scores and news without an
 * account. firestore.rules allows exactly that, through the emulator's REST API with no token:
 *   - one document at a time from pwhl_games, pwhl_teams, live_state, game_box_scores, news_items;
 *   - lists only from pwhl_games and news_items, and only with a limit of 50 or less;
 *   - no writes anywhere, and nothing else (players, leagues, users, seasons) becomes public.
 * Writes only to the emulator and removes what it wrote.
 *
 *   firebase emulators:exec --only firestore,auth "npx tsx test-public-home.js"
 */
import { createRequire } from "module";
import { requireEmulator } from "./test-support.js";

requireEmulator("test-public-home.js");
process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || "pwhl-fantasy-mobile-26";
const PROJECT = process.env.GCLOUD_PROJECT;
const fnRequire = createRequire(new URL("./functions/index.js", import.meta.url));
const { initializeApp } = fnRequire("firebase-admin/app");
const { getFirestore } = fnRequire("firebase-admin/firestore");
const db = getFirestore(initializeApp({ projectId: PROJECT }, "test-public-home"));

let failures = 0;
const check = (ok, label) => { console.log(`${ok ? "✅" : "❌"} ${label}`); if (!ok) failures++; };

const DOCS = {
  "pwhl_games/ph-1": { game_id: "ph-1", date_played: "2031-02-01" },
  "pwhl_games/ph-2": { game_id: "ph-2", date_played: "2031-02-02" },
  "pwhl_teams/ph_1": { name: "Test team", team_logo_url: "https://assets.leaguestat.com/x.png" },
  "live_state/current-ph": { date: "2031-02-01", games: [] },
  "game_box_scores/ph-1": { status: "live", skaters: {}, goalies: {} },
  "news_items/ph-1": { title: "Test", url: "https://www.theixsports.com/a" },
  "pwhl_players/ph_1": { player_id: "1" },
  "pwhl_seasons/ph": { season_name: "Test" },
  "fantasy_leagues/ph": { name: "Private", members: [] },
  "users/ph": { role: "user" },
};
const base = `http://${process.env.FIRESTORE_EMULATOR_HOST}/v1/projects/${PROJECT}/databases/(default)/documents`;
const json = { "Content-Type": "application/json" };
const get = (path) => fetch(`${base}/${path}`).then(r => r.status);
const list = (collectionId, limit) => fetch(`${base}:runQuery`, {
  method: "POST", headers: json,
  body: JSON.stringify({ structuredQuery: { from: [{ collectionId }], ...(limit ? { limit } : {}) } }),
}).then(r => r.status);
const write = (path) => fetch(`${base}/${path}`, { method: "PATCH", headers: json, body: JSON.stringify({ fields: { x: { stringValue: "y" } } }) }).then(r => r.status);

const cleanup = () => Promise.all(Object.keys(DOCS).map(p => db.doc(p).delete()));

try {
  await cleanup();
  for (const [p, d] of Object.entries(DOCS)) await db.doc(p).set(d);

  for (const p of ["pwhl_games/ph-1", "pwhl_teams/ph_1", "live_state/current-ph", "game_box_scores/ph-1", "news_items/ph-1"]) {
    check(await get(p) === 200, `signed out: can read ${p}`);
  }
  for (const c of ["pwhl_games", "news_items"]) {
    check(await list(c, 20) === 200, `signed out: can list ${c} with limit 20`);
    check(await list(c, 51) === 403, `signed out: cannot list ${c} with limit 51`);
    check(await list(c) === 403, `signed out: cannot list ${c} with no limit`);
  }
  for (const c of ["pwhl_teams", "live_state", "game_box_scores"]) {
    check(await list(c, 10) === 403, `signed out: cannot list ${c}`);
  }
  for (const p of ["pwhl_players/ph_1", "pwhl_seasons/ph", "fantasy_leagues/ph", "users/ph"]) {
    check(await get(p) === 403, `signed out: cannot read ${p}`);
  }
  for (const p of ["pwhl_games/ph-1", "news_items/ph-1", "live_state/current-ph", "game_box_scores/ph-1", "pwhl_teams/ph_1"]) {
    check(await write(p) === 403, `signed out: cannot write ${p}`);
  }
} catch (err) {
  console.error(err);
  failures++;
} finally {
  await cleanup();
}

console.log(failures ? `\n${failures} failed` : "\nAll passed");
process.exit(failures ? 1 : 0);
