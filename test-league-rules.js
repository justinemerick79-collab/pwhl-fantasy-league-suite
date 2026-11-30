/**
 * test-league-rules.js
 *
 * firestore.rules for fantasy_leagues: only members (and admins) read a league;
 * only the commissioner changes its settings; a manager edits only their own team;
 * leagues are created and joined through the `createLeague` / `joinLeague`
 * callables (functions/leagueMembership.js). Writes go through the real client SDK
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
import { getFirestore as getAdminFirestore } from "firebase-admin/firestore";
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
  for (const k of Object.keys(USERS)) await signInAs(k);

  console.log("\n1. CREATE (callable)");
  await signInAs("A");
  const lg = await svc.createLeague("Rules League", 4, uids.A, "Team A");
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
  let err = null; try { await svc.joinLeague("000000", uids.B, "Team B"); } catch (e) { err = e.message; }
  check(err === "League not found.", `unknown code → "${err}"`);

  console.log("\n3. JOIN (callable)");
  const joined = await svc.joinLeague(` ${lg.inviteCode.slice(0, 3)}-${lg.inviteCode.slice(3)} `, uids.B, "Team B");
  check(joined.leagueId === lg.leagueId, "B joins with spaces and a dash in the code");
  err = null; try { await svc.joinLeague(lg.inviteCode, uids.B, "Again"); } catch (e) { err = e.message; }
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
  await allowed("member renames own team", () => updateDoc(doc(db, `fantasy_leagues/${lg.leagueId}/teams`, teamB.id), { teamName: "Team B2" }));
  await denied("member gives own team away", () => updateDoc(doc(db, `fantasy_leagues/${lg.leagueId}/teams`, teamB.id), { ownerId: uids.C }));
  await denied("member creates a team document", () => setDoc(doc(db, `fantasy_leagues/${lg.leagueId}/teams`, "extra"), { ownerId: uids.B, teamName: "Extra" }));
  await denied("member writes a matchup", () => setDoc(doc(db, `fantasy_leagues/${lg.leagueId}/matchups`, "fake"), { week: 1 }));
  await denied("member creates the draft", () => setDoc(doc(db, `fantasy_leagues/${lg.leagueId}/draft`, "state"), { status: "active" }));

  console.log("\n5. DRAFT EXCEPTION");
  await adb.doc(`fantasy_leagues/${lg.leagueId}/draft/state`).set({ status: "active" });
  await allowed("member records a pick on another team during the draft", () => updateDoc(doc(db, `fantasy_leagues/${lg.leagueId}/teams`, teamA.id), { players: ["1"], activePlayers: ["1"], benchPlayers: [] }));
  await denied("…but not other team fields", () => updateDoc(doc(db, `fantasy_leagues/${lg.leagueId}/teams`, teamA.id), { teamName: "Renamed by B" }));
  await adb.doc(`fantasy_leagues/${lg.leagueId}/draft/state`).delete();

  console.log("\n6. COMMISSIONER");
  await signInAs("A");
  await allowed("commissioner renames the league", () => updateDoc(leagueRef, { name: "Renamed League" }));
  await allowed("commissioner changes scoring", () => updateDoc(leagueRef, { "scoringSettings.skaters.goals": 3 }));
  await denied("commissioner changes the invite code", () => updateDoc(leagueRef, { inviteCode: "123456" }));
  await denied("commissioner changes the season", () => updateDoc(leagueRef, { season_id: "1" }));

  console.log("\n7. OLD LETTER CODE + FULL LEAGUE");
  const legacy = adb.collection("fantasy_leagues").doc();
  created.push(legacy.id);
  await legacy.set({ name: "Legacy", inviteCode: "AB12CD", maxTeams: 2, members: ["someone"], userIds: ["someone"], commissionerId: "someone", waiverOrder: [], season_id: SEASON });
  await signInAs("C");
  const lj = await svc.joinLeague("ab-12cd", uids.C, "Team C");
  check(lj.leagueId === legacy.id, "old letter-and-digit code still joins (typed lower case, with a dash)");
  await signInAs("B");
  err = null; try { await svc.joinLeague("AB12CD", uids.B, "Late"); } catch (e) { err = e.message; }
  check(err === "League full.", `full league → "${err}"`);
} catch (e) {
  console.error("Unexpected error:", e);
  failures++;
} finally {
  await signOut(auth).catch(() => {});
  for (const id of created) await adb.recursiveDelete(adb.doc(`fantasy_leagues/${id}`)).catch(() => {});
  await adb.doc(`pwhl_seasons/${SEASON}`).delete().catch(() => {});
  await adb.doc("app_settings/active_season").delete().catch(() => {});
  for (const uid of Object.values(uids)) await getAdminAuth(adminApp).deleteUser(uid).catch(() => {});
}

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll checks passed.");
process.exit(failures ? 1 : 0);
