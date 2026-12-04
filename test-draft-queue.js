/**
 * test-draft-queue.js
 *
 * The draft queue and queue-aware auto-pick (CEO, 2026-12-03).
 *
 * Part 1 — one rule, two copies: functions/draftChoice.js (server) and src/services/draftChoice.js (browser)
 *   choose the same player over fixed and random cases, and the full pipelines agree too
 *   (server draftPool.chooseFromPool vs browser getTopAvailablePlayer, from the same data).
 * Part 2 — through the real callables and trigger, as signed-in managers against the rules:
 *   a run-out clock auto-picks the first queued player; a queue of forwards cannot break the roster;
 *   a stale call (expectedPickIndex) does nothing; a drafted player leaves every queue (onDraftWritten);
 *   a manager on auto-draft is picked for by the server from their queue, with no browser call.
 *
 *   firebase emulators:exec --only functions,firestore,auth "npx tsx test-draft-queue.js"
 */
import { createRequire } from "module";
import { connectAuthEmulator, createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut } from "firebase/auth";
import { connectFirestoreEmulator, doc, setDoc, getDoc } from "firebase/firestore";
import { connectFunctionsEmulator } from "firebase/functions";
import { initializeApp as initAdminApp } from "firebase-admin/app";
import { getFirestore as getAdminFirestore, Timestamp } from "firebase-admin/firestore";
import { getAuth as getAdminAuth } from "firebase-admin/auth";
import { requireEmulator, emulatorHosts } from "./test-support.js";

requireEmulator("test-draft-queue.js");
process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || "pwhl-fantasy-mobile-26";
const require = createRequire(import.meta.url);
const serverChoice = require("./functions/draftChoice.js");
const serverPool = require("./functions/draftPool.js");
const clientChoice = await import("./src/services/draftChoice.js");

let failures = 0;
const check = (ok, msg) => { console.log(`${ok ? "✅" : "❌"} ${msg}`); if (!ok) failures++; };

// ─── Part 1 ──────────────────────────────────────────────────────────────
console.log("\nPART 1 — server and browser choose the same player");
const RS = { bench: 2, forwards: { starters: 3, max: 5 }, defense: { starters: 2, max: 3 }, goalies: { starters: 1, max: 2 } };
const P = (id, pos, value) => ({ id, pos, value, tiebreak: 0 });
const cases = [
  { name: "queue beats value while there is slack", expect: "f2",
    args: { players: [P("f1", "F", 90), P("f2", "F", 10), P("d1", "D", 50)], counts: { F: 0, D: 0, G: 0 }, rosterLength: 0, rosterSettings: RS, queue: ["f2", "d1"] } },
  { name: "drafted or unknown queue ids are skipped", expect: "d1",
    args: { players: [P("f1", "F", 90), P("d1", "D", 50)], counts: { F: 0, D: 0, G: 0 }, rosterLength: 0, rosterSettings: RS, queue: ["gone", "d1"] } },
  { name: "empty queue → best value", expect: "f1",
    args: { players: [P("f1", "F", 90), P("d1", "D", 50)], counts: { F: 0, D: 0, G: 0 }, rosterLength: 0, rosterSettings: RS, queue: [] } },
  { name: "queue of forwards, 3 picks left, 3 starters short (D2 G1) → best needed player, not the queue", expect: "d1",
    args: { players: [P("f9", "F", 999), P("d1", "D", 40), P("d2", "D", 30), P("g1", "G", 20)], counts: { F: 5, D: 0, G: 0 }, rosterLength: 5, rosterSettings: RS, queue: ["f9"] } },
  { name: "no slack: the first queued NEEDED player wins over a better needed one", expect: "g1",
    args: { players: [P("f9", "F", 999), P("d1", "D", 40), P("g1", "G", 1)], counts: { F: 5, D: 0, G: 0 }, rosterLength: 5, rosterSettings: RS, queue: ["f9", "g1", "d1"] } },
  { name: "a queued forward at the forward maximum is skipped", expect: "d1",
    args: { players: [P("f9", "F", 999), P("d1", "D", 1), P("d2", "D", 2)], counts: { F: 5, D: 0, G: 1 }, rosterLength: 6, rosterSettings: RS, queue: ["f9", "d1"] } },
  { name: "a queued goalie that would leave a minimum unreachable is skipped", expect: "d2",
    // 2 picks left after F5 D1 G1 → need D1; a G now leaves 1 pick for 1 D (ok) — so use bench 0 to force it.
    args: { players: [P("g2", "G", 999), P("d2", "D", 1)], counts: { F: 3, D: 1, G: 1 }, rosterLength: 5, rosterSettings: { ...RS, bench: 0 }, queue: ["g2"] } },
  { name: "nothing fits: falls back to a tier rather than stalling", expectAny: true,
    args: { players: [P("f9", "F", 5)], counts: { F: 5, D: 0, G: 0 }, rosterLength: 7, rosterSettings: RS, queue: ["f9"] } },
];
for (const c of cases) {
  const s = serverChoice.chooseDraftPick(c.args);
  const b = clientChoice.chooseDraftPick(c.args);
  const same = s?.player?.id === b?.player?.id && s?.tier === b?.tier && s?.fromQueue === b?.fromQueue;
  const right = c.expectAny ? Boolean(s?.player) : s?.player?.id === c.expect;
  check(same && right, `${c.name} → ${s?.player?.id} (${s?.tier}${s?.fromQueue ? ", queue" : ""})`);
}

// Random parity: many shapes of roster and queue.
let mismatches = 0;
const rnd = (n) => Math.floor(Math.random() * n);
for (let i = 0; i < 2000; i++) {
  const rs = { bench: rnd(4), forwards: { starters: 1 + rnd(5), max: 4 + rnd(6) }, defense: { starters: 1 + rnd(3), max: 3 + rnd(4) }, goalies: { starters: rnd(2), max: 1 + rnd(3) } };
  const players = Array.from({ length: 1 + rnd(25) }, (_, k) => P(`p${k}`, ["F", "D", "G"][rnd(3)], rnd(50)));
  const counts = { F: rnd(6), D: rnd(4), G: rnd(2) };
  const rosterLength = counts.F + counts.D + counts.G;
  const queue = players.filter(() => Math.random() < 0.3).map(p => p.id).sort(() => Math.random() - 0.5);
  const args = { players, counts, rosterLength, rosterSettings: rs, queue };
  const s = serverChoice.chooseDraftPick(args);
  const b = clientChoice.chooseDraftPick(args);
  if (s?.player?.id !== b?.player?.id || s?.tier !== b?.tier) mismatches++;
}
check(mismatches === 0, `2000 random cases: server and browser agree (${mismatches} differ)`);

// Pipelines: server chooseFromPool (rank lines + draft value) vs browser getTopAvailablePlayer (rankLine on each player).
{
  const scoring = { skaters: { goals: 3, assists: 2, plusMinus: 0, ppp: 0, shp: 0, sog: 0.1, hits: 0, blocks: 0, defensePoints: 1 }, goalies: { wins: 4, otl: 1, ga: -1, saves: 0.2, shutouts: 2 } };
  const line = (g, a, w = 0, sv = 0) => ({ goals: g, assists: a, plusMinus: 0, ppp: 0, shp: 0, sog: 10, hits: 0, blocks: 0, wins: w, otl: 0, ga: 0, saves: sv, shutouts: 0 });
  const roster = [
    { id: "1", pos: "F", line: line(20, 20) }, { id: "2", pos: "F", line: line(18, 10) }, { id: "3", pos: "F", line: line(5, 5) },
    { id: "4", pos: "D", line: line(4, 20) }, { id: "5", pos: "D", line: line(2, 3) }, { id: "6", pos: "G", line: line(0, 0, 20, 700) },
    { id: "7", pos: "F", line: line(9, 9) }, { id: "8", pos: "D", line: line(6, 6) }, { id: "9", pos: "G", line: line(0, 0, 8, 300) },
  ];
  const league = { scoringSettings: scoring, rosterSettings: RS };
  const pool = { players: roster.map(p => ({ id: p.id, pos: p.pos, rating: 0 })), rankLines: new Map(roster.map(p => [p.id, { line: p.line }])) };
  const allPlayers = roster.map(p => ({ id: p.id, pos: p.pos, rankLine: p.line }));
  let agree = 0, total = 0;
  for (const [picks, queue] of [[[], []], [["1"], ["5", "3"]], [["1", "6"], ["9"]], [["1", "2", "3"], ["7"]], [[], ["8", "1"]]]) {
    const draftData = { picks: picks.map(id => ({ playerId: id, userId: "x" })), activeRosters: { me: [], x: picks } };
    const s = serverPool.chooseFromPool({ pool, draftData, pickerUid: "me", league, queue });
    const b = clientChoice.getTopAvailablePlayer({ draftState: draftData, allPlayers, leagueData: league, pickerUid: "me", queue });
    total++;
    if (s?.player?.id === b?.id) agree++;
    else console.log(`   differ: picks ${picks} queue ${queue} → server ${s?.player?.id}, browser ${b?.id}`);
  }
  check(agree === total, `server and browser pipelines agree (${agree}/${total})`);
}

// ─── Part 2 ──────────────────────────────────────────────────────────────
console.log("\nPART 2 — callables, trigger and rules in the emulator");
const hosts = emulatorHosts();
const { db, auth, functions } = await import("./src/firebase.js");
connectFirestoreEmulator(db, hosts.firestore.host, hosts.firestore.port);
connectAuthEmulator(auth, hosts.authUrl, { disableWarnings: true });
connectFunctionsEmulator(functions, "127.0.0.1", 5001);
const svc = await import("./src/services/leagueService.js");
const adminApp = initAdminApp({ projectId: "pwhl-fantasy-mobile-26" }, "test-draft-queue");
const adb = getAdminFirestore(adminApp);

const PW = "queue-test-pw-1";
const USERS = { A: "queue-a@example.test", B: "queue-b@example.test" };
const uids = {};
async function signInAs(k) {
  await signOut(auth).catch(() => {});
  try { uids[k] = (await createUserWithEmailAndPassword(auth, USERS[k], PW)).user.uid; }
  catch { uids[k] = (await signInWithEmailAndPassword(auth, USERS[k], PW)).user.uid; }
}
const SEASON = "9931";
const LEAGUE = "queue-test-league";
// F: q_f1 best value … D and G below. No projections: values come from the inline `points`.
const PLAYERS = {
  q_f1: ["F", 90], q_f2: ["F", 80], q_f3: ["F", 10], q_f4: ["F", 9], q_f5: ["F", 8],
  q_d1: ["D", 50], q_d2: ["D", 40], q_d3: ["D", 5], q_g1: ["G", 60], q_g2: ["G", 6],
};
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const callErr = async (fn) => { try { await fn(); return null; } catch (e) { return `${e.code || ""} ${e.message || ""}`.trim(); } };
const draftRef = adb.doc(`fantasy_leagues/${LEAGUE}/draft/state`);
const queueOf = async (k) => ((await adb.doc(`fantasy_leagues/${LEAGUE}/draft_queues/${uids[k]}`).get()).data()?.playerIds || []);
async function waitFor(fn, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return true; await sleep(500); }
  return false;
}

try {
  await signInAs("A");
  await signInAs("B");
  await adb.doc(`pwhl_seasons/${SEASON}`).set({ season_id: SEASON, season_name: "Queue Test", career: "1", playoff: "0", weeks: [] });
  for (const [pid, [pos, points]] of Object.entries(PLAYERS)) {
    await adb.doc(`pwhl_players/${SEASON}_${pid}`).set({ player_id: pid, position: pos, season_id: SEASON, name: pid, points });
  }
  // Roster: F 2 (max 3), D 2 (max 2), G 1 (max 1), no bench → 5 picks each.
  const rosterSettings = { bench: 0, forwards: { starters: 2, max: 3 }, defense: { starters: 2, max: 2 }, goalies: { starters: 1, max: 1 } };
  await adb.doc(`fantasy_leagues/${LEAGUE}`).set({
    name: "Queue Test", ownerId: uids.A, commissionerId: uids.A, members: [uids.A, uids.B], maxTeams: 2,
    status: "drafting", season_id: SEASON, rosterSettings,
  });
  await adb.doc(`fantasy_leagues/${LEAGUE}/teams/tA`).set({ ownerId: uids.A, teamName: "A", players: [] });
  await adb.doc(`fantasy_leagues/${LEAGUE}/teams/tB`).set({ ownerId: uids.B, teamName: "B", players: [] });

  // Queues are written by the managers themselves (client SDK, rules apply).
  await signInAs("A");
  await setDoc(doc(db, `fantasy_leagues/${LEAGUE}/draft_queues/${uids.A}`), { playerIds: ["q_f3", "q_d3", "q_f1"] });
  await signInAs("B");
  await setDoc(doc(db, `fantasy_leagues/${LEAGUE}/draft_queues/${uids.B}`), { playerIds: ["q_f3", "q_f4", "q_g2"] });
  check(true, "A and B save their own queues");

  // Pick 1: A on the clock, clock already run out. B's browser asks for the auto-pick.
  await draftRef.set({
    status: "active", draftOrder: [uids.A, uids.B], currentRound: 1, currentPickIndex: 0, currentTeamOnClock: uids.A,
    pickDeadline: Timestamp.fromMillis(Date.now() - 1000), picks: [], activeRosters: { [uids.A]: [], [uids.B]: [] }, autoDraftUsers: {},
  });
  const res = await svc.submitDraftPick(LEAGUE, uids.A, "q_f1", true, true, 0);
  let ds = (await draftRef.get()).data();
  check(res?.playerId === "q_f3" && ds.picks[0]?.playerId === "q_f3" && ds.picks[0]?.userId === uids.A,
    `run-out clock: the server took A's first queued player, not the browser's choice or the best value (${res?.playerId})`);
  check(ds.autoDraftUsers?.[uids.A] === true, "a run-out clock puts A on auto-draft");

  const err = await callErr(() => svc.submitDraftPick(LEAGUE, uids.A, null, true, true, 0));
  check(/already/i.test(err || ""), `a late auto-pick call for the same pick does nothing ("${err}")`);

  // The pick leaves every queue (B had q_f3 queued too): onDraftWritten.
  const removed = await waitFor(async () => !(await queueOf("B")).includes("q_f3") && !(await queueOf("A")).includes("q_f3"));
  check(removed, `the drafted player left both queues (A: ${await queueOf("A")}; B: ${await queueOf("B")})`);

  // Picks 2 and 3 are B's (snake: A B | B A), with time on the clock. B picks by hand.
  await svc.submitDraftPick(LEAGUE, uids.B, "q_f2");
  await svc.submitDraftPick(LEAGUE, uids.B, "q_d1");
  // Pick 4 is A's, and A is on auto-draft: the server picks from A's queue (q_d3) with no browser call.
  const auto = await waitFor(async () => ((await draftRef.get()).data().picks || []).length >= 4, 20000);
  ds = (await draftRef.get()).data();
  check(auto && ds.picks[3]?.userId === uids.A && ds.picks[3]?.playerId === "q_d3",
    `auto-draft: the server picked for A from the queue (${ds.picks[3]?.playerId || "no pick"})`);

  // Roster needs beat the queue: B has F F D D (D at max), 1 pick left, a goalie still needed, and a queue of
  // forwards only. The auto-pick must be a goalie B never queued.
  await adb.doc(`fantasy_leagues/${LEAGUE}/draft_queues/${uids.B}`).set({ playerIds: ["q_f4", "q_f5"] });
  await adb.doc(`pwhl_players/${SEASON}_q_f4x`).set({ player_id: "q_f4x", position: "F", season_id: SEASON, name: "q_f4x", points: 1 });
  ds = (await draftRef.get()).data();
  await draftRef.update({
    currentTeamOnClock: uids.B, currentPickIndex: 8, currentRound: 5,
    pickDeadline: Timestamp.fromMillis(Date.now() - 1000),
    activeRosters: { ...ds.activeRosters, [uids.B]: ["q_f2", "q_f4x", "q_d1", "q_d2"] },
  });
  await signInAs("A");
  await sleep(1000); // the trigger for this write sees B (not on auto-draft) and waits for a browser
  const res2 = await svc.submitDraftPick(LEAGUE, uids.A, null, true, true, 8);
  check(res2?.playerId === "q_g1", `queue of forwards, a goalie still needed: the server took a goalie (${res2?.playerId})`);
  await adb.doc(`pwhl_players/${SEASON}_q_f4x`).delete();

  // Rules: a manager cannot read or write another manager's queue.
  let ruleErr = await callErr(() => getDoc(doc(db, `fantasy_leagues/${LEAGUE}/draft_queues/${uids.B}`)));
  check(/permission/i.test(ruleErr || ""), `A cannot read B's queue (${ruleErr})`);
  ruleErr = await callErr(() => setDoc(doc(db, `fantasy_leagues/${LEAGUE}/draft_queues/${uids.B}`), { playerIds: [] }));
  check(/permission/i.test(ruleErr || ""), `A cannot write B's queue (${ruleErr})`);
} catch (e) {
  console.error("Unexpected error:", e);
  failures++;
} finally {
  await signOut(auth).catch(() => {});
  await sleep(4000); // let the trigger's last writes finish before removing the league
  await adb.recursiveDelete(adb.doc(`fantasy_leagues/${LEAGUE}`)).catch(() => {});
  for (const pid of Object.keys(PLAYERS)) await adb.doc(`pwhl_players/${SEASON}_${pid}`).delete().catch(() => {});
  await adb.doc(`pwhl_seasons/${SEASON}`).delete().catch(() => {});
  for (const uid of Object.values(uids)) await getAdminAuth(adminApp).deleteUser(uid).catch(() => {});
}

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll checks passed.");
process.exit(failures ? 1 : 0);
