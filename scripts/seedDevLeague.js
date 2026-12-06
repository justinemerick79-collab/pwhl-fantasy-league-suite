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
 *   season          — the draft completes (the server builds the schedule), every team saves a lineup, week 1
 *                     is played and official, and the clock is Wednesday of week 2 with that day's games LIVE.
 *                     The global simulation clock is used (the admin "Simulation" bar shows).
 *   filling         — league created, 2 of 4 teams joined (invite + joined list).
 *   unscheduled     — league full, no draft time (commissioner sets it on the Draft tab).
 *   scheduled       — league full, draft in 2 days (countdown).
 *   lobby [min]     — league full, draft in 30 minutes (or [min]): the draft room is open (players, queue).
 *                     When the time comes, any member's room starts the draft (startDueDraft).
 *   preseason       — drafted, schedule built, lineups saved; the simulation clock is a week BEFORE week 1.
 *   admin           — only makes the test account an admin (users/{uid}.role), to open the Admin console.
 *                     Changes no league data. `user` sets it back to a normal manager.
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
const live = require("../functions/liveStats.js");
const fnRequire = createRequire(new URL("../functions/index.js", import.meta.url));
const { initializeApp } = fnRequire("firebase-admin/app");
const { getFirestore, Timestamp } = fnRequire("firebase-admin/firestore");
const db = getFirestore(initializeApp({ projectId: "pwhl-fantasy-mobile-26" }, "seed-dev-league"));

// ── Test accounts (emulator only) ───────────────────────────────────────────
const DEV_EMAIL = "dev_manager@example.com";
const DEV_PASSWORD = "DevManager123!";
const RIVAL_OWNERS = [["Riley", "Moreau"], ["Sasha", "Kaur"], ["Jamie", "Okafor"]]; // invented owner names
const OTHERS = ["dev_rival1", "dev_rival2", "dev_rival3"].map((n, i) => ({
  email: `${n}@example.com`,
  team: n.replace("dev_", "").replace(/^\w/, c => c.toUpperCase()) + " Skaters",
  owner: { firstName: RIVAL_OWNERS[i][0], lastName: RIVAL_OWNERS[i][1] },
}));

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
// Three game days a week (Wednesday, Saturday, Sunday), so no week is short enough to join its neighbour
// (functions/matchupPeriods.js): the dev league plays one calendar week per matchup, as most real weeks do.
const GAMES = MONDAYS.flatMap((m, i) => [2, 5, 6].flatMap((offset, j) => {
  const day = new Date(`${m}T12:00:00Z`); day.setUTCDate(day.getUTCDate() + offset);
  const date = day.toISOString().slice(0, 10);
  const pairs = (i + j) % 2 ? [["1", "3"], ["2", "4"]] : [["1", "2"], ["3", "4"]];
  return pairs.map(([home, away], k) => ({
    game_id: `9921${i + 1}${j}${k}`, season_id: REG, date_played: date, GameDateISO8601: `${date}T19:00:00-05:00`, status: "1",
    home_team: home, visiting_team: away,
    home_team_code: TEAMS.find(t => t.id === home).code, visiting_team_code: TEAMS.find(t => t.id === away).code,
  }));
}));

// A LeagueStat-shaped box score; higher ids score a little more. `scale` < 1 = a game in progress.
const etStamp = (ms) => new Date(ms - 5 * 3600000).toISOString().replace("T", " ").slice(0, 19);
function boxScore(game, { status = "4", modifiedAt, scale = 1 }) {
  const line = (p) => {
    const n = parseInt(p.id, 10) % 7;
    return { player_id: p.id, first_name: p.first_name, last_name: p.last_name, position_str: p.position,
      goals: String(Math.floor((n * scale) / 3)), shots: String(Math.round(n * scale)), shots_on: String(Math.round(n * scale)),
      hits: String(n % 3), plusminus: "0", pim: "0", shots_blocked_by_player: "1" };
  };
  const side = (team) => PLAYERS.filter(p => p._team === team);
  const goalies = (team, won) => side(team).filter(p => p.position === "G").slice(0, 1).map(p => ({
    player_id: p.id, first_name: p.first_name, last_name: p.last_name, saves: String(Math.round(25 * scale)), goals_against: "2",
    shots_against: String(Math.round(27 * scale)), secs: "3600", win: status === "4" && won ? "1" : "0", loss: status === "4" && !won ? "1" : "0" }));
  return {
    meta: { id: game.game_id, season_id: REG, date_played: game.date_played, status, final: status === "4" ? "1" : "0", last_modified: etStamp(modifiedAt),
      period: status === "4" ? "3" : "2", game_clock: status === "4" ? "00:00" : "12:34" },
    home_team_lineup: { players: side(game.home_team).filter(p => p.position !== "G").map(line) },
    visitor_team_lineup: { players: side(game.visiting_team).filter(p => p.position !== "G").map(line) },
    goalies: { home: goalies(game.home_team, true), visitor: goalies(game.visiting_team, false) }, goals: [],
    totalGoals: { home: 3, visitor: 2 },
  };
}
const stubFeed = {};
const fetchSummary = async (id) => stubFeed[String(id)] || null;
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

if (stage === "admin" || stage === "user") {
  const uid = await signInAs(DEV_EMAIL, DEV_PASSWORD);
  await db.collection("users").doc(uid).set({ email: DEV_EMAIL, role: stage === "admin" ? "admin" : "user" }, { merge: true });
  await signOut(auth).catch(() => {});
  console.log(`${DEV_EMAIL} is now ${stage === "admin" ? "an admin" : "a normal manager"} (emulator only). Reload the app.`);
  process.exit(0);
}
console.log(`Seeding the emulator (stage: ${stage}) …`);

// Season + player universe; the global clock sits before the season so the draft is pre-season.
await db.collection("app_settings").doc("active_season").set({ active_season_id: REG, active_season_name: "Dev Regular" });
await db.collection("admin_settings").doc("simulation_state").set({ testModeActive: false, current_simulated_date: "2026-12-01" });
console.log("· season + players");
// Start the made-up season's games clean (an earlier run may have used other game ids).
for (const coll of ["pwhl_games", "game_box_scores"]) {
  const old = await db.collection(coll).where("season_id", "in", [REG, Number(REG)]).get();
  await Promise.all(old.docs.map(d => d.ref.delete()));
}
await runSync(db, { target: REG, api, sleepMs: 0, maxSummaries: 0, log: () => {}, drafts: [] });

console.log("· users + league");
// Users, league, joins.
const youUid = await signInAs(DEV_EMAIL, DEV_PASSWORD);
await db.collection("users").doc(youUid).set({ email: DEV_EMAIL, role: "user" }, { merge: true });
const created = await svc.createLeague("Dev League", 4, youUid, "Dev Dynamos", REG, { firstName: "Dev", lastName: "Manager" });
const others = [];
// `filling` leaves the league half full; every other stage fills it.
for (const o of stage === "filling" ? OTHERS.slice(0, 1) : OTHERS) {
  const uid = await signInAs(o.email, DEV_PASSWORD);
  await db.collection("users").doc(uid).set({ email: o.email, role: "user" }, { merge: true });
  await svc.joinLeague(created.inviteCode, uid, o.team, o.owner);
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

if (stage === "lobby") {
  const minutes = Number(process.argv[3]) || 30;
  await db.collection("fantasy_leagues").doc(created.leagueId).update({ draftDate: new Date(Date.now() + minutes * 60000).toISOString() });
  console.log(`Draft set ${minutes} minute(s) from now.`);
}

if (stage === "scheduled") {
  await db.collection("fantasy_leagues").doc(created.leagueId).update({ draftDate: new Date(Date.now() + 2 * 86400000).toISOString() });
  console.log("Draft set two days from now.");
}

if (stage === "season" || stage === "preseason") {
  const L = created.leagueId;
  const order = [...others.map(o => o.uid), youUid];
  const accounts = Object.fromEntries([[youUid, DEV_EMAIL], ...others.map(o => [o.uid, o.email])]);
  await signInAs(DEV_EMAIL, DEV_PASSWORD);
  await svc.initializeDraft(L, order);
  // 15 picks each: fills 6 F, 4 D, 1 G starters + bench, in an order the server's roster rules accept.
  const plan = ["G", "D", "D", "D", "D", "F", "F", "F", "F", "F", "F", "F", "F", "D", "G"];
  const taken = new Set();
  const picksBy = Object.fromEntries(order.map(u => [u, 0]));
  const { getDoc, doc } = await import("firebase/firestore");
  for (let pick = 0; pick < 60; pick++) {
    const st = (await getDoc(doc(clientDb, `fantasy_leagues/${L}/draft`, "state"))).data();
    const uid = st.currentTeamOnClock;
    const want = plan[picksBy[uid]++];
    const p = PLAYERS.find(x => x.position === want && !taken.has(x.id));
    taken.add(p.id);
    await signInAs(accounts[uid], DEV_PASSWORD);
    await svc.submitDraftPick(L, uid, p.id);
  }
  // The draft-completed trigger builds the schedule; wait for it.
  let matchups = 0;
  for (let i = 0; i < 80 && matchups === 0; i++) {
    matchups = (await db.collection("fantasy_leagues").doc(L).collection("matchups").get()).size;
    if (!matchups) await new Promise(r => setTimeout(r, 500));
  }
  console.log(`Draft complete; ${matchups} matchups scheduled.`);

  // Every team saves a lineup on day 1 of week 1 (later days carry it forward).
  const teams = (await db.collection("fantasy_leagues").doc(L).collection("teams").get()).docs.map(d => ({ id: d.id, ...d.data() }));
  const posOf = (id) => PLAYERS.find(p => p.id === id)?.position;
  for (const t of teams) {
    const byPos = (pos) => (t.players || []).filter(id => posOf(id) === pos);
    const lineup = {};
    byPos("F").slice(0, 6).forEach((id, i) => { lineup[`F${i + 1}`] = id; });
    byPos("D").slice(0, 4).forEach((id, i) => { lineup[`D${i + 1}`] = id; });
    lineup.G1 = byPos("G")[0];
    const bench = t.players.filter(id => !Object.values(lineup).includes(id));
    await signInAs(accounts[t.ownerId], DEV_PASSWORD);
    await svc.saveDailyLineup(L, t.id, MONDAYS[0], lineup, bench);
  }

  if (stage === "preseason") {
    // A week before the season's first Monday: the league has drafted, nothing has been played.
    const before = new Date(`${MONDAYS[0]}T12:00:00Z`); before.setUTCDate(before.getUTCDate() - 7);
    await db.collection("admin_settings").doc("simulation_state").set({ testModeActive: true, current_simulated_date: before.toISOString().slice(0, 10) });
    console.log(`Preseason: simulation clock set to ${before.toISOString().slice(0, 10)} (week 1 starts ${MONDAYS[0]}).`);
  }
}

if (stage === "season") {
  const L = created.leagueId;
  // Week 1: played and official. Week 2 Wednesday: in progress.
  const week1 = GAMES.filter(g => g.date_played < MONDAYS[1]);
  const weekTwo = GAMES.filter(g => g.date_played >= MONDAYS[1] && g.date_played < MONDAYS[2]);
  const today = weekTwo.filter(g => g.date_played === weekTwo[0].date_played); // week 2's Wednesday
  for (const g of week1) stubFeed[g.game_id] = boxScore(g, { modifiedAt: Date.parse(g.GameDateISO8601) + 3 * 3600000 });
  for (const g of week1) await live.reconcileRecentGames(db, Date.parse(`${g.date_played}T12:00:00-07:00`) + 86400000, { fetchSummary });
  const start = Date.parse(today[0].GameDateISO8601);
  for (const g of today) stubFeed[g.game_id] = boxScore(g, { status: "2", modifiedAt: start + 40 * 60000, scale: 0.6 });
  await live.planGameDay(db, start - 3600000);
  await live.runLivePoll(db, start + 40 * 60000, { fetchSummary });
  await db.collection("fantasy_leagues").doc(L).set({ currentWeek: 2 }, { merge: true });
  await db.collection("admin_settings").doc("simulation_state").set({ testModeActive: true, current_simulated_date: today[0].date_played });
  console.log(`Week 1 official; ${today[0].date_played} live; simulation clock set to that day.`);
}

await signOut(auth).catch(() => {});
console.log(`\nDone. League "${created.leagueId}", invite code ${created.inviteCode}.`);
console.log(`Open http://localhost:5173/?emulator and log in as ${DEV_EMAIL} (password in this script).`);
process.exit(0);
