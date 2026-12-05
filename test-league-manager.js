/**
 * League manager tools against the emulators (functions/leagueManager.js, firestore.rules, playoffs.js cap).
 *
 *   firebase emulators:exec --only functions,firestore,auth "npx tsx test-league-manager.js"
 *
 * Covers: team slots 4–12 (commissioner only, never below the joined teams, locked once the draft is scheduled);
 * removing a team (members, waiver order, draft order, team doc; not the commissioner's own); playoff teams
 * 0 or 2–min(8, slots), locked once the draft is done, clamped when slots shrink; direct-write limits in the rules;
 * a join keeps a shuffled draft order complete; at most 3 playoff rounds on the server; and the browser bracket
 * preview (src/services/playoffBracket.js) matching the server's first round.
 */
import { createRequire } from "node:module";
import { connectAuthEmulator, createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut } from "firebase/auth";
import { connectFirestoreEmulator, doc, getDoc, updateDoc } from "firebase/firestore";
import { requireEmulator, emulatorHosts } from "./test-support.js";
import { previewBracket, playoffRoundCount, playoffTeamChoices } from "./src/services/playoffBracket.js";

requireEmulator("test-league-manager.js");
const hosts = emulatorHosts();
const { db, auth } = await import("./src/firebase.js");
connectFirestoreEmulator(db, hosts.firestore.host, hosts.firestore.port);
connectAuthEmulator(auth, hosts.authUrl, { disableWarnings: true });

const fnRequire = createRequire(new URL("./functions/package.json", import.meta.url));
const { initializeApp } = fnRequire("firebase-admin/app");
const { getFirestore } = fnRequire("firebase-admin/firestore");
const lm = fnRequire("./leagueManager.js");
const playoffs = fnRequire("./playoffs.js");
const { planSchedule } = fnRequire("./schedule.js");
const { joinLeagueForUser } = fnRequire("./leagueMembership.js");
initializeApp({ projectId: "pwhl-fantasy-mobile-26" });
const adb = getFirestore();

let failures = 0;
const check = (ok, msg) => { console.log(`${ok ? "✅" : "❌"} ${msg}`); if (!ok) failures++; };
const rejects = async (label, fn, pattern) => {
  try { await fn(); check(false, `${label} — expected an error`); }
  catch (e) { check(pattern.test(e.message), `${label} → "${e.message}"`); }
};
const denied = async (label, fn) => {
  try { await fn(); check(false, `${label} — expected a refusal, but it worked`); }
  catch (e) { check(/permission/i.test(e.code || e.message), `${label} is refused`); }
};
const allowed = async (label, fn) => {
  try { await fn(); check(true, `${label} works`); }
  catch (e) { check(false, `${label} — refused: ${e.code || e.message}`); }
};

const PW = "lm-test-pw-1";
const uids = {};
async function signInAs(key) {
  await signOut(auth).catch(() => {});
  const email = `lm-${key.toLowerCase()}@example.test`;
  try { uids[key] = (await createUserWithEmailAndPassword(auth, email, PW)).user.uid; }
  catch { uids[key] = (await signInWithEmailAndPassword(auth, email, PW)).user.uid; }
}

const LEAGUE = "test_league_manager";
const leagueRef = adb.doc(`fantasy_leagues/${LEAGUE}`);
const noAdmin = { isAdmin: async () => false };
const as = (key) => ({ uid: uids[key] });
const league = async () => (await leagueRef.get()).data();

try {
  for (const k of ["C", "B", "D", "E"]) await signInAs(k);
  await leagueRef.set({
    name: "LM League", ownerId: uids.C, commissionerId: uids.C, maxTeams: 6, inviteCode: "771234",
    members: [uids.C, uids.B], userIds: [uids.C, uids.B], status: "pending",
    draftOrder: [uids.B, uids.C], waiverOrder: ["tC", "tB"],
    scheduleSettings: { matchupDuration: 1, playoffTeams: 6, playoffDuration: 1 },
  });
  await leagueRef.collection("teams").doc("tC").set({ teamName: "Commish", ownerId: uids.C, players: [] });
  await leagueRef.collection("teams").doc("tB").set({ teamName: "Oops", ownerId: uids.B, players: [] });

  console.log("\n1. TEAM SLOTS");
  await rejects("a member changes the slots", () => lm.setLeagueTeamCount(adb, as("B"), { leagueId: LEAGUE, maxTeams: 8 }, noAdmin), /Only the league manager/);
  await rejects("3 slots", () => lm.setLeagueTeamCount(adb, as("C"), { leagueId: LEAGUE, maxTeams: 3 }, noAdmin), /4 to 12/);
  await rejects("13 slots", () => lm.setLeagueTeamCount(adb, as("C"), { leagueId: LEAGUE, maxTeams: 13 }, noAdmin), /4 to 12/);
  await lm.setLeagueTeamCount(adb, as("C"), { leagueId: LEAGUE, maxTeams: 12 }, noAdmin);
  check((await league()).maxTeams === 12, "commissioner sets 12 slots");
  await lm.setLeagueTeamCount(adb, as("C"), { leagueId: LEAGUE, maxTeams: 4 }, noAdmin);
  let l = await league();
  check(l.maxTeams === 4 && l.scheduleSettings.playoffTeams === 4 && l.scheduleSettings.matchupDuration === 1,
    `4 slots clamps playoff teams 6 → ${l.scheduleSettings.playoffTeams}, keeps other schedule settings`);
  await leagueRef.update({ maxTeams: 6, members: [uids.C, uids.B, uids.D, uids.E, "x5"] });
  await rejects("fewer slots than joined teams (5 joined, 4 slots)", () => lm.setLeagueTeamCount(adb, as("C"), { leagueId: LEAGUE, maxTeams: 4 }, noAdmin), /5 teams have joined/);
  await leagueRef.update({ members: [uids.C, uids.B], draftDate: "2027-01-01T00:00:00.000Z" });
  await rejects("slots while the draft is scheduled", () => lm.setLeagueTeamCount(adb, as("C"), { leagueId: LEAGUE, maxTeams: 8 }, noAdmin), /Unschedule the draft/);

  console.log("\n2. REMOVE A TEAM");
  await rejects("remove while the draft is scheduled", () => lm.removeLeagueTeam(adb, as("C"), { leagueId: LEAGUE, teamId: "tB" }, noAdmin), /Unschedule the draft/);
  await leagueRef.update({ draftDate: null });
  await rejects("a member removes a team", () => lm.removeLeagueTeam(adb, as("B"), { leagueId: LEAGUE, teamId: "tC" }, noAdmin), /Only the league manager/);
  await rejects("commissioner removes own team", () => lm.removeLeagueTeam(adb, as("C"), { leagueId: LEAGUE, teamId: "tC" }, noAdmin), /own team/);
  await lm.removeLeagueTeam(adb, as("C"), { leagueId: LEAGUE, teamId: "tB" }, noAdmin);
  l = await league();
  check(!l.members.includes(uids.B) && !l.userIds.includes(uids.B), "the manager leaves members");
  check(l.waiverOrder.join() === "tC" && l.draftOrder.join() === uids.C, "and the waiver and draft orders");
  check(!(await leagueRef.collection("teams").doc("tB").get()).exists, "the team document is deleted");
  await signInAs("B");
  await denied("the removed manager reads the league", () => getDoc(doc(db, "fantasy_leagues", LEAGUE)));
  const joined = await joinLeagueForUser(adb, uids.B, { inviteCode: "771234", teamName: "Back", ownerFirstName: "Bo", ownerLastName: "Back" });
  l = await league();
  check(l.members.includes(uids.B) && l.draftOrder.join() === [uids.C, uids.B].join(), "rejoining works and adds them to the shuffled draft order");
  await leagueRef.collection("teams").doc(joined.teamId).delete();
  await leagueRef.update({ status: "drafting" });
  await rejects("remove during the draft", () => lm.removeLeagueTeam(adb, as("C"), { leagueId: LEAGUE, teamId: "tC" }, noAdmin), /locked once the draft starts/);

  console.log("\n3. PLAYOFF TEAMS");
  await leagueRef.update({ status: "pending", maxTeams: 12 });
  await lm.setPlayoffTeams(adb, as("C"), { leagueId: LEAGUE, playoffTeams: 0 }, noAdmin);
  check((await league()).scheduleSettings.playoffTeams === 0, "no playoffs (0) saves");
  await lm.setPlayoffTeams(adb, as("C"), { leagueId: LEAGUE, playoffTeams: 8 }, noAdmin);
  check((await league()).scheduleSettings.playoffTeams === 8, "8 of 12 saves");
  await rejects("1 playoff team", () => lm.setPlayoffTeams(adb, as("C"), { leagueId: LEAGUE, playoffTeams: 1 }, noAdmin), /2 to 8/);
  await rejects("9 playoff teams (max 3 rounds)", () => lm.setPlayoffTeams(adb, as("C"), { leagueId: LEAGUE, playoffTeams: 9 }, noAdmin), /2 to 8/);
  await leagueRef.update({ maxTeams: 5 });
  await rejects("more playoff teams than slots", () => lm.setPlayoffTeams(adb, as("C"), { leagueId: LEAGUE, playoffTeams: 6 }, noAdmin), /2 to 5/);
  await rejects("a member changes playoffs", () => lm.setPlayoffTeams(adb, as("B"), { leagueId: LEAGUE, playoffTeams: 4 }, noAdmin), /Only the league manager/);
  await lm.setPlayoffTeams(adb, as("C"), { leagueId: LEAGUE, playoffTeams: 4 }, { isAdmin: async () => false });
  await leagueRef.update({ status: "drafting" });
  await lm.setPlayoffTeams(adb, as("C"), { leagueId: LEAGUE, playoffTeams: 3 }, noAdmin);
  check((await league()).scheduleSettings.playoffTeams === 3, "playoffs can still change during the draft");
  await leagueRef.update({ status: "active" });
  await rejects("playoffs after the draft", () => lm.setPlayoffTeams(adb, as("C"), { leagueId: LEAGUE, playoffTeams: 4 }, noAdmin), /locked once the draft is done/);

  console.log("\n4. DIRECT WRITES (firestore.rules)");
  await leagueRef.update({ status: "pending" });
  await signInAs("C");
  const lref = doc(db, "fantasy_leagues", LEAGUE);
  await denied("commissioner writes 13 slots", () => updateDoc(lref, { maxTeams: 13 }));
  await denied("commissioner writes 9 playoff teams", () => updateDoc(lref, { "scheduleSettings.playoffTeams": 9 }));
  await allowed("commissioner saves the rules form (matchup length)", () => updateDoc(lref, { "scheduleSettings.matchupDuration": 2, "scheduleSettings.playoffDuration": 1 }));
  check((await league()).scheduleSettings.playoffTeams === 3, "the rules form leaves playoff teams alone");

  console.log("\n5. AT MOST 3 ROUNDS (server) AND THE PREVIEW (browser)");
  check([2, 3, 4, 5, 8, 9, 12].map(n => playoffs.roundCount(playoffs.bracketSize(n, 12))).join() === "1,2,2,3,3,3,3",
    "rounds for 2,3,4,5,8,9,12 playoff teams: 1,2,2,3,3,3,3");
  const weeks = Array.from({ length: 20 }, (_, i) => ({ week: i + 1, start: `2027-01-${String(i + 1).padStart(2, "0")}T08:00:00Z` }));
  const ids = Array.from({ length: 12 }, (_, i) => `t${i}`);
  const p12 = planSchedule({ teamIds: ids, seasonWeeks: weeks, afterMs: 0, scheduleSettings: { playoffTeams: 12 } });
  const p0 = planSchedule({ teamIds: ids, seasonWeeks: weeks, afterMs: 0, scheduleSettings: { playoffTeams: 0 } });
  check(p12.ok && p12.playoffWeeks.length === 3 && p0.ok && p0.playoffWeeks.length === 0, "schedule reserves 3 weeks for a 12 setting, 0 for no playoffs");
  let same = true;
  for (let n = 2; n <= 8; n++) {
    const seeds = Array.from({ length: n }, (_, i) => `s${i + 1}`);
    const seedOf = Object.fromEntries(seeds.map((id, i) => [id, i + 1]));
    const rounds = playoffs.roundCount(n);
    const server = playoffs.pairRound(seeds, seedOf, 2 ** rounds - n);
    const preview = previewBracket(n);
    const serverPairs = server.pairs.map(([a, b]) => [seedOf[a], seedOf[b]]);
    if (preview.length !== rounds || playoffRoundCount(n) !== rounds
      || JSON.stringify(preview[0].games) !== JSON.stringify(serverPairs)
      || JSON.stringify(preview[0].byes) !== JSON.stringify(server.byes.map(id => seedOf[id]))) same = false;
  }
  check(same, "the preview's rounds, byes and first-round games match the server for 2–8 teams");
  const six = previewBracket(6);
  check(JSON.stringify(six.map(r => [r.byes, r.games])) === JSON.stringify([[[1, 2], [[3, 6], [4, 5]]], [[], [[1, null], [2, null]]], [[], [[null, null]]]]),
    "6 teams: 1 and 2 bye, 3v6, 4v5; then 1 v ?, 2 v ?; final ? v ?");
  check(playoffTeamChoices(12).join() === "0,2,3,4,5,6,7,8" && playoffTeamChoices(5).join() === "0,2,3,4,5", "choices: none, then 2 to min(8, slots)");

  console.log("\n6. NO PLAYOFFS ENDS THE SEASON");
  await leagueRef.update({ status: "active", schedule: { regularSeasonWeeks: [1], playoffWeeks: [] }, "scheduleSettings.playoffTeams": 0 });
  await playoffs.afterWeekSettled(adb, LEAGUE, 1);
  l = await league();
  check(l.playoffs?.status === "none" && l.playoffs?.reason === "off", `after the last week: playoffs ${JSON.stringify(l.playoffs)}`);
} finally {
  await adb.recursiveDelete(leagueRef).catch(() => {});
}

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll checks passed.");
process.exit(failures ? 1 : 0);
