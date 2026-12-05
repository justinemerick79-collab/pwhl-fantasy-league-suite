/**
 * test-league-rules.js
 *
 * firestore.rules for fantasy_leagues: only members (and admins) read a league;
 * only the commissioner changes its settings; a manager edits only their own team's
 * name; leagues are created and joined through the `createLeague` / `joinLeague`
 * callables (functions/leagueMembership.js); rosters, picks, waivers and trades
 * change only through the callables in functions/rosterActions.js, which act for
 * the caller and nobody else. `deleteLeague` (commissioner or admin) removes a league
 * and every subcollection under it. Writes go through the real client SDK
 * as signed-in users, so the rules are what is tested. Fixtures use the Admin SDK.
 *
 *   firebase emulators:exec --only functions,firestore,auth "npx tsx test-league-rules.js"
 */
import {
  connectAuthEmulator, createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut,
} from "firebase/auth";
import {
  connectFirestoreEmulator, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, collection, query, where,
} from "firebase/firestore";
import { connectFunctionsEmulator } from "firebase/functions";
import { initializeApp as initAdminApp } from "firebase-admin/app";
import { getFirestore as getAdminFirestore, Timestamp as adminTimestamp } from "firebase-admin/firestore";
import { getAuth as getAdminAuth } from "firebase-admin/auth";
import { requireEmulator, emulatorHosts } from "./test-support.js";

requireEmulator("test-league-rules.js");
const hosts = emulatorHosts();
const { db, auth, functions } = await import("./src/firebase.js");
connectFirestoreEmulator(db, hosts.firestore.host, hosts.firestore.port);
connectAuthEmulator(auth, hosts.authUrl, { disableWarnings: true });
connectFunctionsEmulator(functions, "127.0.0.1", 5001);
const svc = await import("./src/services/leagueService.js");

const adminApp = initAdminApp({ projectId: "pwhl-fantasy-mobile-26" }, "test-league-rules");
const adb = getAdminFirestore(adminApp);

let failures = 0;
const check = (ok, msg) => { console.log(`${ok ? "✅" : "❌"} ${msg}`); if (!ok) failures++; };
const denied = async (label, fn) => {
  try { await fn(); check(false, `${label} — expected PERMISSION_DENIED, but it worked`); }
  catch (e) { check(/permission/i.test(e.code || e.message), `${label} is refused (${e.code || e.message})`); }
};
const allowed = async (label, fn) => {
  try { await fn(); check(true, `${label} works`); }
  catch (e) { check(false, `${label} — refused: ${e.code || e.message}`); }
};

const PW = "rules-test-pw-1";
const USERS = { A: "rules-a@example.test", B: "rules-b@example.test", C: "rules-c@example.test" };
const uids = {};
async function signInAs(key) {
  await signOut(auth).catch(() => {});
  try { uids[key] = (await createUserWithEmailAndPassword(auth, USERS[key], PW)).user.uid; }
  catch { uids[key] = (await signInWithEmailAndPassword(auth, USERS[key], PW)).user.uid; }
}

const SEASON = "9921";
const created = [];

try {
  await adb.doc(`pwhl_seasons/${SEASON}`).set({ season_id: SEASON, season_name: "Rules Test Season", weeks: [] });
  await adb.doc("app_settings/active_season").set({ active_season_id: SEASON, active_season_name: "Rules Test Season" });
  const PLAYERS = { "8801": "F", "8802": "F", "8803": "D", "8804": "G", "8805": "F", "8806": "D" };
  for (const [pid, pos] of Object.entries(PLAYERS)) {
    await adb.doc(`pwhl_players/${SEASON}_${pid}`).set({ player_id: pid, position: pos, season_id: SEASON, first_name: "Rules", last_name: pid });
  }
  for (const k of Object.keys(USERS)) await signInAs(k);

  console.log("\n1. CREATE (callable)");
  await signInAs("A");
  const OWNER = { firstName: "Rule", lastName: "Tester" }; // required since 2026-12-04
  const lg = await svc.createLeague("Rules League", 4, uids.A, "Team A", undefined, OWNER);
  created.push(lg.leagueId);
  check(/^\d{6}$/.test(lg.inviteCode), `invite code is 6 digits (${lg.inviteCode})`);
  check(lg.seasonId === SEASON, `no season passed → active season (${lg.seasonId})`);
  const leagueRef = doc(db, "fantasy_leagues", lg.leagueId);
  await allowed("commissioner reads own league", () => getDoc(leagueRef));
  await denied("writing a league document directly", () => setDoc(doc(db, "fantasy_leagues", "rules-direct"), { name: "x", members: [uids.A], commissionerId: uids.A, maxTeams: 4 }));

  console.log("\n2. NON-MEMBER");
  await signInAs("B");
  await denied("non-member reads the league", () => getDoc(leagueRef));
  await denied("non-member lists its teams", () => getDocs(collection(db, `fantasy_leagues/${lg.leagueId}/teams`)));
  await denied("non-member queries by invite code", () => getDocs(query(collection(db, "fantasy_leagues"), where("inviteCode", "==", lg.inviteCode))));
  await denied("non-member adds itself to members", () => updateDoc(leagueRef, { members: [uids.A, uids.B] }));
  let err = null; try { await svc.joinLeague("000000", uids.B, "Team B", OWNER); } catch (e) { err = e.message; }
  check(err === "League not found.", `unknown code → "${err}"`);

  console.log("\n3. JOIN (callable)");
  const joined = await svc.joinLeague(` ${lg.inviteCode.slice(0, 3)}-${lg.inviteCode.slice(3)} `, uids.B, "Team B", OWNER);
  check(joined.leagueId === lg.leagueId, "B joins with spaces and a dash in the code");
  err = null; try { await svc.joinLeague(lg.inviteCode, uids.B, "Again", OWNER); } catch (e) { err = e.message; }
  check(err === "Already joined.", `joining twice → "${err}"`);
  await allowed("member reads the league", () => getDoc(leagueRef));
  const mine = await getDocs(query(collection(db, "fantasy_leagues"), where("members", "array-contains", uids.B)));
  check(mine.docs.some(d => d.id === lg.leagueId), "member's league list query (members array-contains) works");

  console.log("\n4. MEMBER LIMITS");
  const teams = (await getDocs(collection(db, `fantasy_leagues/${lg.leagueId}/teams`))).docs.map(d => ({ id: d.id, ...d.data() }));
  const teamA = teams.find(t => t.ownerId === uids.A);
  const teamB = teams.find(t => t.ownerId === uids.B);
  await denied("member renames the league", () => updateDoc(leagueRef, { name: "Hijacked" }));
  await denied("member changes scoring", () => updateDoc(leagueRef, { "scoringSettings.skaters.goals": 50 }));
  await denied("member sets status active with no completed draft", () => updateDoc(leagueRef, { status: "active" }));
  await denied("member deletes the league", () => deleteDoc(leagueRef));
  await denied("member edits another team's roster (no draft)", () => updateDoc(doc(db, `fantasy_leagues/${lg.leagueId}/teams`, teamA.id), { players: ["1"] }));
  await denied("member takes ownership of another team", () => updateDoc(doc(db, `fantasy_leagues/${lg.leagueId}/teams`, teamA.id), { ownerId: uids.B }));
  await denied("member renames own team directly (names go through setTeamName)", () => updateDoc(doc(db, `fantasy_leagues/${lg.leagueId}/teams`, teamB.id), { teamName: "Team B2" }));
  await denied("member gives own team away", () => updateDoc(doc(db, `fantasy_leagues/${lg.leagueId}/teams`, teamB.id), { ownerId: uids.C }));
  await denied("member creates a team document", () => setDoc(doc(db, `fantasy_leagues/${lg.leagueId}/teams`, "extra"), { ownerId: uids.B, teamName: "Extra" }));
  await denied("member writes a matchup", () => setDoc(doc(db, `fantasy_leagues/${lg.leagueId}/matchups`, "fake"), { week: 1 }));
  await denied("member creates the draft", () => setDoc(doc(db, `fantasy_leagues/${lg.leagueId}/draft`, "state"), { status: "active" }));

  console.log("\n5. ROSTERS, WAIVERS, TRADES: SERVER ONLY");
  const teamBRef = doc(db, `fantasy_leagues/${lg.leagueId}/teams`, teamB.id);
  await denied("owner writes own roster directly", () => updateDoc(teamBRef, { players: ["8801"] }));
  await denied("owner writes own active list directly", () => updateDoc(teamBRef, { activePlayers: ["8801"] }));
  await denied("member writes a waiver directly", () => setDoc(doc(db, `fantasy_leagues/${lg.leagueId}/waivers`, "8801"), { playerId: "8801" }));
  await denied("member writes a waiver claim directly", () => setDoc(doc(db, `fantasy_leagues/${lg.leagueId}/waiver_claims`, `${teamB.id}_8801`), { teamId: teamB.id }));
  await denied("member writes a trade directly", () => setDoc(doc(db, `fantasy_leagues/${lg.leagueId}/trades`, "t1"), { status: "accepted_immediate" }));
  await denied("member writes the draft directly", () => setDoc(doc(db, `fantasy_leagues/${lg.leagueId}/draft`, "state"), { status: "active" }));

  const callErr = async (fn) => { try { await fn(); return null; } catch (e) { return e.message; } };
  await allowed("add a free agent (server)", () => svc.submitAddDrop(lg.leagueId, teamB.id, uids.B, "8801", null));
  check(((await getDoc(teamBRef)).data().players || []).includes("8801"), "the added player is on B's roster");
  await denied("member writes the activity log directly", () => setDoc(doc(db, `fantasy_leagues/${lg.leagueId}/activity`, "fake"), { type: "add" }));
  const activity = (await getDocs(collection(db, `fantasy_leagues/${lg.leagueId}/activity`))).docs.map(d => d.data());
  check(activity.some(a => a.type === "add" && a.teams?.[0]?.teamId === teamB.id && a.teams[0].added.includes("8801")),
    "the add is in the league activity log, readable by a member");
  err = await callErr(() => svc.submitAddDrop(lg.leagueId, teamA.id, uids.A, "8802", null));
  check(err === "Sign in first.", `acting as another user is stopped in the browser ("${err}")`);
  err = await callErr(() => svc.submitAddDrop(lg.leagueId, teamA.id, uids.B, "8802", null));
  check(/do not own/i.test(err || ""), `add/drop on another team is refused ("${err}")`);
  await signInAs("A");
  err = await callErr(() => svc.submitAddDrop(lg.leagueId, teamA.id, uids.A, "8801", null));
  check(/already owned/i.test(err || ""), `adding an owned player is refused ("${err}")`);
  err = await callErr(() => svc.submitAddDrop(lg.leagueId, teamA.id, uids.A, "no-such-player", null));
  check(/not found/i.test(err || ""), `adding a player who does not exist is refused ("${err}")`);
  await allowed("A adds a free agent", () => svc.submitAddDrop(lg.leagueId, teamA.id, uids.A, "8803", null));
  await allowed("A drops a player (goes on waivers)", () => svc.submitAddDrop(lg.leagueId, teamA.id, uids.A, null, "8803"));
  check((await getDoc(doc(db, `fantasy_leagues/${lg.leagueId}/waivers`, "8803"))).exists(), "the dropped player is on waivers");
  await signInAs("B");
  await allowed("B claims the waiver player (server)", () => svc.submitWaiverClaim(lg.leagueId, teamB.id, uids.B, "8803", null));
  await allowed("B cancels the claim (server)", () => svc.cancelWaiverClaim(lg.leagueId, teamB.id, uids.B, "8803"));
  err = await callErr(() => svc.moveRosterPlayer(lg.leagueId, teamB.id, "8805", "active"));
  check(/not on your roster/i.test(err || ""), `moving a player you do not own is refused ("${err}")`);
  await allowed("B moves own player to the bench (server)", () => svc.moveRosterPlayer(lg.leagueId, teamB.id, "8801", "bench"));

  await signInAs("A");
  await allowed("A adds another player", () => svc.submitAddDrop(lg.leagueId, teamA.id, uids.A, "8804", null));
  err = await callErr(() => svc.submitTradeProposal(lg.leagueId, teamB.id, teamA.id, ["8801"], ["8804"]));
  check(/do not own/i.test(err || ""), `proposing a trade from another team is refused ("${err}")`);
  err = await callErr(() => svc.submitTradeProposal(lg.leagueId, teamA.id, teamB.id, ["8805"], ["8801"]));
  check(/not on the right roster/i.test(err || ""), `trading a player you do not have is refused ("${err}")`);
  const tradeId = await svc.submitTradeProposal(lg.leagueId, teamA.id, teamB.id, ["8804"], ["8801"]);
  check(Boolean(tradeId), "A proposes a valid trade (server)");
  err = await callErr(() => svc.respondToTrade(lg.leagueId, tradeId, uids.A, "accept"));
  check(/only the proposal recipient/i.test(err || ""), `the proposer cannot accept their own trade ("${err}")`);
  await signInAs("B");
  await allowed("B rejects the trade (server)", () => svc.respondToTrade(lg.leagueId, tradeId, uids.B, "reject"));

  console.log("\n6. DAILY LINEUP CONTENT");
  const day = "2099-01-01";
  // Lineups are saved only by the saveLineup callable (functions/lineups.js) since 2026-12-04.
  await denied("a browser write of a lineup (server only)", () => setDoc(doc(db, `fantasy_leagues/${lg.leagueId}/teams/${teamB.id}/daily_lineups`, day), { date: day, activeLineup: {}, bench: ["8801"] }));
  err = await callErr(() => svc.saveDailyLineup(lg.leagueId, teamB.id, day, { F1: "8804" }, []));
  check(/master franchise roster/i.test(err || ""), `a lineup with a player not on the roster is refused ("${err}")`);
  await allowed("lineup with own players and empty slots (server)", () => svc.saveDailyLineup(lg.leagueId, teamB.id, day, { F2: "", D1: null }, ["8801"]));
  err = await callErr(() => svc.saveDailyLineup(lg.leagueId, teamA.id, day, {}, []));
  check(/only your own lineup/i.test(err || ""), `saving another team's lineup is refused ("${err}")`);

  console.log("\n7. DRAFT PICKS (server)");
  await adb.doc(`fantasy_leagues/${lg.leagueId}/draft/state`).set({
    status: "active", draftOrder: [uids.A, uids.B], currentRound: 1, currentPickIndex: 0, currentTeamOnClock: uids.A,
    pickDeadline: adminTimestamp.fromMillis(Date.now() + 60000), picks: [], activeRosters: { [uids.A]: [], [uids.B]: [] }, autoDraftUsers: {},
  });
  err = await callErr(() => svc.submitDraftPick(lg.leagueId, uids.B, "8802"));
  check(/not your turn/i.test(err || ""), `picking out of turn is refused ("${err}")`);
  err = await callErr(() => svc.submitDraftPick(lg.leagueId, uids.B, "8802", true));
  check(/clock has not run out/i.test(err || ""), `auto-picking for a team whose clock is running is refused ("${err}")`);
  await adb.doc(`fantasy_leagues/${lg.leagueId}/draft/state`).update({ pickDeadline: adminTimestamp.fromMillis(Date.now() - 1000) });
  await allowed("auto-pick for a team whose clock ran out", () => svc.submitDraftPick(lg.leagueId, uids.B, "8802", true, true));
  const ds = (await getDoc(doc(db, `fantasy_leagues/${lg.leagueId}/draft`, "state"))).data();
  check(ds.picks[0]?.userId === uids.A && ds.currentTeamOnClock === uids.B && ds.autoDraftUsers[uids.A] === true,
    "the pick went to the team on the clock (A), the clock moved to B, A is on auto-draft");
  await allowed("B turns on own auto-draft (server)", () => svc.toggleAutoDraftStatus(lg.leagueId, uids.B, true));
  await adb.doc(`fantasy_leagues/${lg.leagueId}/draft/state`).delete();

  console.log("\n7b. DRAFT ROOM: PRESENCE, QUEUE, START");
  // Signed in as B (a member). C is not a member of this league.
  const presB = doc(db, `fantasy_leagues/${lg.leagueId}/draft_presence/${uids.B}`);
  const presA = doc(db, `fantasy_leagues/${lg.leagueId}/draft_presence/${uids.A}`);
  const nowTs = new Date();
  await allowed("member claims own draft presence", () => setDoc(presB, { sessionId: "tab-b-1", active: true, heartbeatAt: nowTs, claimedAt: nowTs }));
  await allowed("member updates own heartbeat", () => updateDoc(presB, { heartbeatAt: new Date() }));
  await allowed("member reads own presence", () => getDoc(presB));
  await denied("member writes another manager's presence", () => setDoc(presA, { sessionId: "evil", active: true, heartbeatAt: nowTs }));
  await denied("member reads another manager's presence", () => getDoc(presA));
  await denied("presence with an extra field", () => setDoc(presB, { sessionId: "tab-b-1", active: true, heartbeatAt: nowTs, role: "admin" }));
  await denied("presence with no session id", () => setDoc(presB, { sessionId: "", active: true, heartbeatAt: nowTs }));
  await denied("member deletes own presence", () => deleteDoc(presB));
  const qB = doc(db, `fantasy_leagues/${lg.leagueId}/draft_queues/${uids.B}`);
  const qA = doc(db, `fantasy_leagues/${lg.leagueId}/draft_queues/${uids.A}`);
  await allowed("member saves own queue", () => setDoc(qB, { playerIds: ["8802", "8806"], updatedAt: nowTs }));
  await allowed("member reads own queue", () => getDoc(qB));
  await denied("member writes another manager's queue", () => setDoc(qA, { playerIds: ["8802"] }));
  await denied("member reads another manager's queue", () => getDoc(qA));
  await denied("queue longer than 100", () => setDoc(qB, { playerIds: Array.from({ length: 101 }, (_, i) => String(i)) }));
  await denied("queue with an extra field", () => setDoc(qB, { playerIds: [], note: "x" }));
  await signInAs("C");
  await denied("non-member writes presence in the league", () => setDoc(doc(db, `fantasy_leagues/${lg.leagueId}/draft_presence/${uids.C}`), { sessionId: "c", active: true, heartbeatAt: nowTs }));
  await denied("non-member writes a queue in the league", () => setDoc(doc(db, `fantasy_leagues/${lg.leagueId}/draft_queues/${uids.C}`), { playerIds: [] }));
  await signInAs("B");
  // startDueDraft: any member, only once the draft time has passed, and only once.
  const statusBefore = (await adb.doc(`fantasy_leagues/${lg.leagueId}`).get()).data().status ?? null;
  await adb.doc(`fantasy_leagues/${lg.leagueId}`).update({ draftDate: new Date(Date.now() + 3600e3).toISOString(), draftOrder: [uids.A, uids.B] });
  err = await callErr(() => svc.startDueDraft(lg.leagueId));
  check(/not started yet/i.test(err || ""), `a member cannot start the draft before its time ("${err}")`);
  await adb.doc(`fantasy_leagues/${lg.leagueId}`).update({ draftDate: new Date(Date.now() - 1000).toISOString() });
  const started = await svc.startDueDraft(lg.leagueId);
  const startedDs = (await getDoc(doc(db, `fantasy_leagues/${lg.leagueId}/draft`, "state"))).data();
  check(started?.started === true && startedDs?.status === "active" && startedDs.currentTeamOnClock === uids.A,
    "a member (not the commissioner) starts a draft whose time has passed; A is on the clock");
  const again = await svc.startDueDraft(lg.leagueId);
  check(again?.started === false, "starting it again does nothing");
  await adb.doc(`fantasy_leagues/${lg.leagueId}/draft/state`).delete();
  await adb.doc(`fantasy_leagues/${lg.leagueId}`).update({ status: statusBefore });

  console.log("\n8. COMMISSIONER");
  await signInAs("A");
  await denied("commissioner renames the league directly (names go through setLeagueName)", () => updateDoc(leagueRef, { name: "Renamed League" }));
  await allowed("commissioner changes scoring", () => updateDoc(leagueRef, { "scoringSettings.skaters.goals": 3 }));
  await denied("commissioner changes the invite code", () => updateDoc(leagueRef, { inviteCode: "123456" }));
  await denied("commissioner changes the season", () => updateDoc(leagueRef, { season_id: "1" }));

  console.log("\n9. OLD LETTER CODE + FULL LEAGUE");
  const legacy = adb.collection("fantasy_leagues").doc();
  created.push(legacy.id);
  await legacy.set({ name: "Legacy", inviteCode: "AB12CD", maxTeams: 2, members: ["someone"], userIds: ["someone"], commissionerId: "someone", waiverOrder: [], season_id: SEASON });
  await signInAs("C");
  const lj = await svc.joinLeague("ab-12cd", uids.C, "Team C", OWNER);
  check(lj.leagueId === legacy.id, "old letter-and-digit code still joins (typed lower case, with a dash)");
  await signInAs("B");
  err = null; try { await svc.joinLeague("AB12CD", uids.B, "Late", OWNER); } catch (e) { err = e.message; }
  check(err === "League full.", `full league → "${err}"`);

  console.log("\n10. DELETE LEAGUE (callable)");
  // Seed one document in every subcollection a league has, so the check proves none is left behind.
  const subDocs = [
    `teams/${teamA.id}/daily_lineups/${day}`, "matchups/del-test", "draft/state", "waivers/del-test",
    "waiver_claims/del-test", "trades/del-test", "activity/del-test",
  ];
  for (const p of subDocs) await adb.doc(`fantasy_leagues/${lg.leagueId}/${p}`).set({ seeded: true });
  err = await callErr(() => svc.deleteLeague(lg.leagueId)); // signed in as B, a member but not the commissioner
  check(/commissioner or an admin/i.test(err || ""), `a member who is not the commissioner cannot delete ("${err}")`);
  check((await adb.doc(`fantasy_leagues/${lg.leagueId}`).get()).exists, "the league is still there after the refused delete");
  await signInAs("A");
  await allowed("commissioner deletes the league (server)", () => svc.deleteLeague(lg.leagueId));
  check(!(await adb.doc(`fantasy_leagues/${lg.leagueId}`).get()).exists, "the league document is gone");
  const left = [];
  for (const sub of ["teams", "matchups", "draft", "waivers", "waiver_claims", "trades", "activity", "draft_presence", "draft_queues"]) {
    const n = (await adb.collection(`fantasy_leagues/${lg.leagueId}/${sub}`).get()).size;
    if (n) left.push(`${sub}: ${n}`);
  }
  const lineupsLeft = (await adb.collection(`fantasy_leagues/${lg.leagueId}/teams/${teamA.id}/daily_lineups`).get()).size;
  check(left.length === 0 && lineupsLeft === 0, `no subcollection document is left (${left.join(", ") || "none"}; lineups ${lineupsLeft})`);
  // An admin who is not the commissioner may delete any league.
  await adb.doc(`users/${uids.C}`).set({ role: "admin", email: USERS.C });
  await signInAs("C");
  await allowed("admin deletes another commissioner's league (server)", () => svc.deleteLeague(legacy.id));
  check(!(await adb.doc(`fantasy_leagues/${legacy.id}`).get()).exists, "the admin-deleted league is gone");
  await adb.doc(`users/${uids.C}`).delete();
} catch (e) {
  console.error("Unexpected error:", e);
  failures++;
} finally {
  await signOut(auth).catch(() => {});
  for (const id of created) await adb.recursiveDelete(adb.doc(`fantasy_leagues/${id}`)).catch(() => {});
  await adb.doc(`pwhl_seasons/${SEASON}`).delete().catch(() => {});
  for (const pid of ["8801", "8802", "8803", "8804", "8805", "8806"]) await adb.doc(`pwhl_players/${SEASON}_${pid}`).delete().catch(() => {});
  await adb.doc("app_settings/active_season").delete().catch(() => {});
  for (const uid of Object.values(uids)) await adb.doc(`users/${uid}`).delete().catch(() => {});
  for (const uid of Object.values(uids)) await getAdminAuth(adminApp).deleteUser(uid).catch(() => {});
}

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll checks passed.");
process.exit(failures ? 1 : 0);
