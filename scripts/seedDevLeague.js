/**
 * Seed a local Firebase EMULATOR with a league you can open in the browser, so screens can be checked
 * signed in (draft room, roster, matchup …) without touching production.
 *
 *   firebase emulators:start --only functions,firestore,auth          # terminal 1 (needs Java, see CLAUDE.md)
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 \
 *     npx tsx scripts/seedDevLeague.js [draft]                       # terminal 2
 *   npm run dev → http://localhost:5173/?emulator                    # sign in with DEV_EMAIL / DEV_PASSWORD below
 *
 * Stages (argument):
 *   draft (default) — 4-team league mid-draft: 3 picks made, you are on the clock (picks 4 and 5, snake).
 *                     The pick clock is set to 1 hour so it does not auto-pick while you look.
 *
 * Re-running it creates a fresh league (old ones stay; pick the newest in the Leagues sheet).
 * These are emulator-only test accounts; nothing here reaches production (the script refuses without the
 * emulator env vars, and `?emulator` in the app only connects on localhost).
 */
import { createRequire } from "module";
import { connectAuthEmulator, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut } from "firebase/auth";
import { connectFirestoreEmulator } from "firebase/firestore";
import { connectFunctionsEmulator } from "firebase/functions";
import { requireEmulator, emulatorHosts } from "../test-support.js";

requireEmulator("scripts/seedDevLeague.js");
process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || "pwhl-fantasy-mobile-26";
const hosts = emulatorHosts();
const { db: clientDb, auth, functions: clientFunctions } = await import("../src/firebase.js");
connectFirestoreEmulator(clientDb, hosts.firestore.host, hosts.firestore.port);
connectFunctionsEmulator(clientFunctions, "127.0.0.1", 5001);
connectAuthEmulator(auth, hosts.authUrl);
const svc = await import("../src/services/leagueService.js");

const require = createRequire(import.meta.url);
const { runSync } = require("../functions/dataSync.js");
const fnRequire = createRequire(new URL("../functions/index.js", import.meta.url));
const { initializeApp } = fnRequire("firebase-admin/app");
const { getFirestore, Timestamp } = fnRequire("firebase-admin/firestore");
const db = getFirestore(initializeApp({ projectId: "pwhl-fantasy-mobile-26" }, "seed-dev-league"));

// ── Test accounts (emulator only) ───────────────────────────────────────────
const DEV_EMAIL = "dev_manager@example.com";
const DEV_PASSWORD = "DevManager123!";
const OTHERS = ["dev_rival1", "dev_rival2", "dev_rival3"].map(n => ({ email: `${n}@example.com`, team: n.replace("dev_", "").replace(/^\w/, c => c.toUpperCase()) + " Skaters" }));

// ── A made-up season with realistic-looking (invented) players ─────────────
const REG = "9921", PRE = "9920";
const FIRST = ["Avery", "Brooke", "Casey", "Dana", "Ellie", "Frankie", "Gabrielle", "Harper", "Isla", "Jordan", "Kendall", "Logan", "Morgan", "Noemie", "Olivia", "Paige", "Quinn", "Riley", "Sydney", "Taylor", "Una", "Victoria", "Whitney", "Ximena", "Yasmine", "Zoe", "Anne-Sophie", "Marie-Ève"];
const LAST = ["Aldridge", "Beaulieu", "Carrington", "Desrosiers", "Eklund", "Fitzgerald", "Gagnon", "Halvorsen", "Ingram", "Jacobsen", "Kowalczyk", "Lindqvist", "MacPherson", "Nakamura", "Ostrowski", "Pelletier", "Quintanilla", "Rasmussen", "Santangelo", "Thibodeau", "Underwood", "Vanderberg", "Whitmore", "Yamamoto", "Zielinski", "Bouchard-Lefebvre"];
const TEAMS = [{ id: "1", name: "Boston", code: "BOS" }, { id: "2", name: "Montréal", code: "MTL" }, { id: "3", name: "Toronto", code: "TOR" }, { id: "4", name: "New York", code: "NY" }];
const PLAYERS = [];
for (let i = 1; i <= 96; i++) {
  const pos = i <= 56 ? "F" : i <= 80 ? "D" : "G";
  PLAYERS.push({
    id: `${8000 + i}`, player_id: `${8000 + i}`,
    first_name: FIRST[i % FIRST.length], last_name: LAST[(i + Math.floor(i / FIRST.length) * 5) % LAST.length], // unique pairs
    position: pos, status: "Signed", _team: TEAMS[i % TEAMS.length].id,
  });
}
const MONDAYS = ["2027-01-04", "2027-01-11", "2027-01-18", "2027-01-25", "2027-02-01", "2027-02-08"];
const GAMES = MONDAYS.map((m, i) => {
  const wed = new Date(`${m}T12:00:00Z`); wed.setUTCDate(wed.getUTCDate() + 2);
  const date = wed.toISOString().slice(0, 10);
  return { game_id: `9921${i + 1}`, season_id: REG, date_played: date, GameDateISO8601: `${date}T19:00:00-05:00`, status: "1", home_team: "1", visiting_team: "2", home_team_code: "BOS", visiting_team_code: "MTL" };
});
const feed = {
  seasons: [
    { season_id: REG, season_name: "Dev Regular", career: "1", playoff: "0", start_date: MONDAYS[0], end_date: "2027-02-14" },
    { season_id: PRE, season_name: "Dev Preseason", career: "0", playoff: "0", start_date: "2026-11-01", end_date: "2026-12-20" },
  ],
};
const api = async (q) => {
  if (q.view === "seasons") return { SiteKit: { Seasons: feed.seasons } };
  if (q.view === "teamsbyseason") return { SiteKit: { Teamsbyseason: TEAMS } };
  if (q.view === "roster") return { SiteKit: { Roster: q.season_id === PRE ? PLAYERS.filter(p => p._team === q.team_id) : [] } };
  if (q.view === "schedule") return { SiteKit: { Schedule: q.season_id === REG ? GAMES : [] } };
  if (q.view === "statviewtype") return { SiteKit: { Statviewtype: [] } };
  return null;
};

async function signInAs(email, password) {
  await signOut(auth).catch(() => {});
  try { return (await createUserWithEmailAndPassword(auth, email, password)).user.uid; }
  catch { return (await signInWithEmailAndPassword(auth, email, password)).user.uid; }
}

const stage = process.argv[2] || "draft";
console.log(`Seeding the emulator (stage: ${stage}) …`);

// Season + player universe; the global clock sits before the season so the draft is pre-season.
await db.collection("app_settings").doc("active_season").set({ active_season_id: REG, active_season_name: "Dev Regular" });
await db.collection("admin_settings").doc("simulation_state").set({ testModeActive: false, current_simulated_date: "2026-12-01" });
await runSync(db, { target: REG, api, sleepMs: 0, maxSummaries: 0, log: () => {}, drafts: [] });

// Users, league, joins.
const youUid = await signInAs(DEV_EMAIL, DEV_PASSWORD);
await db.collection("users").doc(youUid).set({ email: DEV_EMAIL, role: "user" }, { merge: true });
const created = await svc.createLeague("Dev League", 4, youUid, "Dev Dynamos", REG);
const others = [];
for (const o of OTHERS) {
  const uid = await signInAs(o.email, DEV_PASSWORD);
  await db.collection("users").doc(uid).set({ email: o.email, role: "user" }, { merge: true });
  await svc.joinLeague(created.inviteCode, uid, o.team);
  others.push({ ...o, uid });
}

if (stage === "draft") {
  // Snake order: three rivals, then you → you pick 4th and 5th.
  const order = [...others.map(o => o.uid), youUid];
  await signInAs(DEV_EMAIL, DEV_PASSWORD);
  await svc.initializeDraft(created.leagueId, order);
  const firstPicks = ["8001", "8057", "8002"];
  for (let i = 0; i < 3; i++) {
    await signInAs(others[i].email, DEV_PASSWORD);
    await svc.submitDraftPick(created.leagueId, others[i].uid, firstPicks[i]);
  }
  // Give you an hour on the clock so nothing auto-picks while you look.
  await db.doc(`fantasy_leagues/${created.leagueId}/draft/state`).update({ pickDeadline: Timestamp.fromMillis(Date.now() + 3600 * 1000) });
}

await signOut(auth).catch(() => {});
console.log(`\nDone. League "${created.leagueId}", invite code ${created.inviteCode}.`);
console.log(`Open http://localhost:5173/?emulator and log in as ${DEV_EMAIL} (password in this script).`);
process.exit(0);
