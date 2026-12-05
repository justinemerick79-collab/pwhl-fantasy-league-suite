/**
 * Name safety and blocking end to end against the emulators (issue #130): the name filter (functions/nameSafety.js),
 * setTeamName / setLeagueName, names at create and join, name reports and the admin's keep / reset, the one-time name
 * check, hidden teams (rules and the browser mask), and the trade-offer limit (functions/rosterActions.js).
 *
 *   firebase emulators:exec --only firestore,auth "npx tsx test-name-safety.js"
 */
import { createRequire } from "node:module";
import { connectAuthEmulator, createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut } from "firebase/auth";
import { connectFirestoreEmulator, doc, updateDoc, setDoc, getDocs, collection } from "firebase/firestore";
import { requireEmulator, emulatorHosts } from "./test-support.js";
import { maskTeams } from "./src/services/hiddenTeams.js";

requireEmulator("test-name-safety.js");
const hosts = emulatorHosts();
const { db, auth } = await import("./src/firebase.js");
connectFirestoreEmulator(db, hosts.firestore.host, hosts.firestore.port);
connectAuthEmulator(auth, hosts.authUrl, { disableWarnings: true });

const fnRequire = createRequire(new URL("./functions/package.json", import.meta.url));
const { initializeApp } = fnRequire("firebase-admin/app");
const { getFirestore, Timestamp } = fnRequire("firebase-admin/firestore");
const { nameProblem, personNameProblem } = fnRequire("./nameSafety.js");
const names = fnRequire("./teamNames.js");
const membership = fnRequire("./leagueMembership.js");
const rosterActions = fnRequire("./rosterActions.js");
initializeApp({ projectId: "pwhl-fantasy-mobile-26" });
const adb = getFirestore();
const isAdmin = async () => false;
const { loadLeagueForMember } = rosterActions;

let failures = 0;
const check = (ok, msg) => { console.log(`${ok ? "✅" : "❌"} ${msg}`); if (!ok) failures++; };
const denied = async (label, fn) => {
  try { await fn(); check(false, `${label} — expected a refusal, but it worked`); }
  catch (e) { check(/permission/i.test(e.code || e.message), `${label} is refused (${e.code || e.message})`); }
};
const allowed = async (label, fn) => {
  try { await fn(); check(true, `${label} works`); }
  catch (e) { check(false, `${label} — refused: ${e.code || e.message}`); }
};
const rejects = async (label, fn, pattern) => {
  try { await fn(); check(false, `${label} — expected an error`); }
  catch (e) { check(pattern.test(e.message), `${label} → "${e.message}"`); }
};

const PW = "name-test-pw-1";
const uids = {};
async function signInAs(key) {
  await signOut(auth).catch(() => {});
  const email = `names-${key.toLowerCase()}@example.test`;
  try { uids[key] = (await createUserWithEmailAndPassword(auth, email, PW)).user.uid; }
  catch { uids[key] = (await signInWithEmailAndPassword(auth, email, PW)).user.uid; }
}

const LEAGUE = "test_name_safety";
const leagueRef = adb.doc(`fantasy_leagues/${LEAGUE}`);
const createdLeagues = [];

try {
  console.log("\n1. THE NAME FILTER (functions/nameSafety.js)");
  const fine = ["Boston Fleet", "Minnesota Frost", "Montréal Victoire", "New York Sirens", "Ottawa Charge", "Toronto Sceptres",
    "Seattle Torrent", "Vancouver Goldeneyes", "Scunthorpe United", "Hancock Hitters", "Penalty Kill", "Unique Snipers",
    "Computer Wizards", "Grape Escape", "The Therapists", "Dominique 2026", "Sussex Skaters", "Raccoon City",
    "Cocktail Hour", "Montenegro Mob", "Torpedo Line", "Sky's the Limit", "Frostbite", "Communiquer FC", "Les Canadiennes"];
  const bad = ["F.U.C.K Hockey", "sh1t show", "Nigg3r", "c u n t s", "Dick Tracy", "Rape Squad", "Heil Hitler", "1488 crew",
    "Pute de rue", "call 555-123-4567", "me@mail.com", "www.site.com", "Fag Five", "Tabarnak", "Salope", "enculé", "ASS kickers"];
  const falsePos = fine.filter(n => nameProblem(n));
  const missed = bad.filter(n => !nameProblem(n));
  check(falsePos.length === 0, `${fine.length} normal names pass (PWHL teams, "Scunthorpe", "Penalty Kill"…)${falsePos.length ? ` — refused: ${falsePos.join(", ")}` : ""}`);
  check(missed.length === 0, `${bad.length} bad names are refused (spacing, digit swaps, accents, French, contact details)${missed.length ? ` — missed: ${missed.join(", ")}` : ""}`);
  check(nameProblem("call 555-123-4567") === "contact" && nameProblem("Salope") === "blocked", "the reason says contact details or blocked word");

  await signInAs("A"); await signInAs("B"); await signInAs("C"); await signInAs("X");
  await leagueRef.set({ name: "Name League", ownerId: uids.A, commissionerId: uids.A, members: [uids.A, uids.B, uids.C], maxTeams: 4, status: "active" });
  for (const [id, key, players] of [["tA", "A", ["pa1", "pa2"]], ["tB", "B", ["pb1"]], ["tC", "C", ["pc1"]]]) {
    await leagueRef.collection("teams").doc(id).set({ teamName: `Team ${key}`, ownerId: uids[key], players });
  }
  const teamName = async (id) => (await leagueRef.collection("teams").doc(id).get()).data().teamName;

  console.log("\n2. RENAMES GO THROUGH THE SERVER (setTeamName, setLeagueName, firestore.rules)");
  await signInAs("B");
  await denied("owner writes the team name directly", () => updateDoc(doc(db, `fantasy_leagues/${LEAGUE}/teams`, "tB"), { teamName: "Direct" }));
  await signInAs("A");
  await denied("commissioner writes the league name directly", () => updateDoc(doc(db, "fantasy_leagues", LEAGUE), { name: "Direct" }));
  const r = await names.setTeamName(adb, { uid: uids.B }, { leagueId: LEAGUE, teamId: "tB", teamName: "  Ice   Queens " }, { isAdmin });
  check(r.teamName === "Ice Queens" && await teamName("tB") === "Ice Queens", "owner renames own team (spaces tidied)");
  await rejects("a name with a blocked word", () => names.setTeamName(adb, { uid: uids.B }, { leagueId: LEAGUE, teamId: "tB", teamName: "Sh1t Show" }, { isAdmin }), /Choose a different name/);
  check(await teamName("tB") === "Ice Queens", "a refused name changes nothing");
  await rejects("a phone number", () => names.setTeamName(adb, { uid: uids.B }, { leagueId: LEAGUE, teamId: "tB", teamName: "Call 604 555 0199" }, { isAdmin }), /Choose a different name/);
  await rejects("31 characters", () => names.setTeamName(adb, { uid: uids.B }, { leagueId: LEAGUE, teamId: "tB", teamName: "x".repeat(31) }, { isAdmin }), /30 characters/);
  await rejects("a blank name", () => names.setTeamName(adb, { uid: uids.B }, { leagueId: LEAGUE, teamId: "tB", teamName: "   " }, { isAdmin }), /Enter a name/);
  await rejects("another member renames a team", () => names.setTeamName(adb, { uid: uids.C }, { leagueId: LEAGUE, teamId: "tB", teamName: "Mine Now" }, { isAdmin }), /Only the team's manager/);
  await allowed("the commissioner renames a team", () => names.setTeamName(adb, { uid: uids.A }, { leagueId: LEAGUE, teamId: "tB", teamName: "Ice Queens" }, { isAdmin }));
  const ln = await names.setLeagueName(adb, { uid: uids.A }, { leagueId: LEAGUE, name: "Frozen Four League" }, { isAdmin });
  check(ln.name === "Frozen Four League", "the commissioner renames the league");
  await rejects("a member renames the league", () => names.setLeagueName(adb, { uid: uids.B }, { leagueId: LEAGUE, name: "Mine" }, { isAdmin }), /Only the commissioner/);
  await rejects("a league name with a blocked word", () => names.setLeagueName(adb, { uid: uids.A }, { leagueId: LEAGUE, name: "Salope League" }, { isAdmin }), /Choose a different name/);

  console.log("\n3. NAMES AT CREATE AND JOIN (functions/leagueMembership.js)");
  await adb.doc("app_settings/active_season").set({ active_season_id: "991" });
  await adb.doc("pwhl_seasons/991").set({ season_id: "991", season_name: "Name Test Season" });
  const made = await membership.createLeagueForUser(adb, uids.X, { maxTeams: 4, name: "Fuck League", teamName: "Nigg3r Team", ownerFirstName: "Xia", ownerLastName: "Lee" });
  createdLeagues.push(made.leagueId);
  const madeLeague = (await adb.doc(`fantasy_leagues/${made.leagueId}`).get()).data();
  const madeTeam = (await adb.doc(`fantasy_leagues/${made.leagueId}/teams/${made.teamId}`).get()).data();
  check(madeLeague.name === "My PWHL League" && madeTeam.teamName === "My Team", "create: a refused league or team name becomes the default");
  const joined = await membership.joinLeagueForUser(adb, uids.B, { inviteCode: madeLeague.inviteCode, teamName: "Sh1t Skaters", ownerFirstName: "Bea", ownerLastName: "Moss" });
  check((await adb.doc(`fantasy_leagues/${made.leagueId}/teams/${joined.teamId}`).get()).data().teamName === "My Team", "join: a refused team name becomes the default");
  const fineMade = await membership.createLeagueForUser(adb, uids.X, { maxTeams: 4, name: "Sam's League", teamName: "Frost Bites", ownerFirstName: "Sam", ownerLastName: "Ortiz" });
  createdLeagues.push(fineMade.leagueId);
  check((await adb.doc(`fantasy_leagues/${fineMade.leagueId}`).get()).data().name === "Sam's League", "create: a normal name is kept");

  console.log("\n3b. OWNER FIRST AND LAST NAME (CEO, 2026-12-04: required to create or join; LM Tools edits)");
  const realNames = ["Dick", "Shitara", "Marie-Ève", "O’Brien", "St. John", "Van Dyke", "Nguyen", "李"];
  const badNames = ["Fuck", "Shit", "Cunt", "bob@mail.com", "Jane2", "Nigger"];
  check(realNames.every(n => !personNameProblem(n)), `real names pass (${realNames.join(", ")})`);
  check(badNames.every(n => personNameProblem(n)), `slurs, digits and emails are refused (${badNames.join(", ")})`);
  const joinedTeam = (await adb.doc(`fantasy_leagues/${made.leagueId}/teams/${joined.teamId}`).get()).data();
  check(joinedTeam.ownerFirstName === "Bea" && joinedTeam.ownerLastName === "Moss", "join stores the owner's first and last name on the team");
  check(madeTeam.ownerFirstName === "Xia" && madeTeam.ownerLastName === "Lee", "create stores the commissioner's name on their team");
  await rejects("join with no last name", () => membership.joinLeagueForUser(adb, uids.C, { inviteCode: madeLeague.inviteCode, teamName: "C Team", ownerFirstName: "Cy" }), /Enter a last name/);
  await rejects("create with no names", () => membership.createLeagueForUser(adb, uids.C, { maxTeams: 4, teamName: "C Team" }), /Enter a first name/);
  await rejects("join with a refused name", () => membership.joinLeagueForUser(adb, uids.C, { inviteCode: madeLeague.inviteCode, teamName: "C Team", ownerFirstName: "Fuck", ownerLastName: "You" }), /real first and last name/);
  check(!((await adb.doc(`fantasy_leagues/${made.leagueId}`).get()).data().members || []).includes(uids.C), "a refused join adds nobody");
  const on = await names.setTeamOwnerName(adb, { uid: uids.A }, { leagueId: LEAGUE, teamId: "tB", firstName: " Bea ", lastName: "Moss" }, { isAdmin });
  check(on.ownerFirstName === "Bea" && (await leagueRef.collection("teams").doc("tB").get()).data().ownerLastName === "Moss", "the commissioner enters an owner name (LM Tools)");
  await rejects("a member enters an owner name", () => names.setTeamOwnerName(adb, { uid: uids.B }, { leagueId: LEAGUE, teamId: "tB", firstName: "Me", lastName: "Myself" }, { isAdmin }), /Only the commissioner/);
  await rejects("the commissioner enters a refused name", () => names.setTeamOwnerName(adb, { uid: uids.A }, { leagueId: LEAGUE, teamId: "tB", firstName: "Shit", lastName: "Head" }, { isAdmin }), /real first and last name/);
  await signInAs("A");
  await denied("the commissioner writes an owner name directly", () => updateDoc(doc(db, `fantasy_leagues/${LEAGUE}/teams`, "tC"), { ownerFirstName: "Direct" }));
  await signInAs("B");
  await denied("the owner writes their own owner name directly", () => updateDoc(doc(db, `fantasy_leagues/${LEAGUE}/teams`, "tB"), { ownerLastName: "Direct" }));
  const maskedOwner = maskTeams([{ id: "tB", teamName: "Ice Queens", ownerFirstName: "Bea", ownerLastName: "Moss" }], ["tB"])[0];
  check(!maskedOwner.ownerFirstName && !maskedOwner.ownerLastName, "a hidden team shows no owner name");

  console.log("\n4. REPORT A NAME (reportName, resolveNameReport)");
  const report = (key, teamId) => names.reportName(adb, { uid: uids[key] }, teamId ? { leagueId: LEAGUE, teamId } : { leagueId: LEAGUE }, { loadLeagueForMember });
  const reportsFor = async (field, value) => (await adb.collection("name_reports").where("leagueId", "==", LEAGUE).where(field, "==", value).get()).docs;
  check((await report("A", "tB")).alreadyReported === false, "a member reports another team's name");
  check((await report("A", "tB")).alreadyReported === true && (await reportsFor("teamId", "tB"))[0].data().reportCount === 1, "the same member again → still one report");
  await report("C", "tB");
  const teamReport = (await reportsFor("teamId", "tB"))[0];
  check(teamReport.data().reportCount === 2 && teamReport.data().name === "Ice Queens" && teamReport.data().kind === "team", "a second member → the same report, count 2, with the name");
  await rejects("the owner reports their own team's name", () => report("B", "tB"), /your own team's name/);
  await report("B");
  check((await reportsFor("kind", "league"))[0]?.data().name === "Frozen Four League", "a member reports the league's name");
  await rejects("the commissioner reports their own league's name", () => report("A"), /your own league's name/);
  await rejects("a non-member reports", () => names.reportName(adb, { uid: uids.X }, { leagueId: LEAGUE, teamId: "tB" }, { loadLeagueForMember }), /not a member/);
  await signInAs("B");
  await denied("a manager reads name_reports", () => getDocs(collection(db, "name_reports")));
  const kept = await names.resolveNameReport(adb, { uid: uids.A }, { reportId: teamReport.id, action: "keep" });
  check(kept.status === "kept" && await teamName("tB") === "Ice Queens", "Keep closes the report and leaves the name");
  const reset = await names.resolveNameReport(adb, { uid: uids.A }, { reportId: teamReport.id, action: "reset" });
  check(reset.nameChanged && reset.newName === "Team 2" && await teamName("tB") === "Team 2", `Reset gives the default name ("${reset.newName}": tB is 2nd of tA, tB, tC)`);
  const leagueReport = (await reportsFor("kind", "league"))[0];
  await names.setLeagueName(adb, { uid: uids.A }, { leagueId: LEAGUE, name: "Another Name" }, { isAdmin });
  const stale = await names.resolveNameReport(adb, { uid: uids.A }, { reportId: leagueReport.id, action: "reset" });
  check(stale.nameChanged === false && (await leagueRef.get()).data().name === "Another Name", "Reset after the name changed leaves the new name");

  console.log("\n5. ONE-TIME NAME CHECK (rescanNames)");
  await leagueRef.collection("teams").doc("tC").update({ teamName: "Fag Five" }); // saved before the filter (admin write)
  await adb.doc(`fantasy_leagues/${fineMade.leagueId}`).update({ name: "Tabarnak League" });
  const peek = await names.rescanNames(adb, { preview: true });
  check(peek.preview && peek.teamsReset >= 1 && peek.leaguesReset >= 1 && await teamName("tC") === "Fag Five"
    && (await adb.doc(`fantasy_leagues/${fineMade.leagueId}`).get()).data().name === "Tabarnak League"
    && (await adb.collection("name_resets").get()).empty,
    "the preview lists the names and changes nothing");
  check(peek.reset.some(r => r.teamId === "tC" && r.oldName === "Fag Five" && r.newName === "Team 3"), "the preview shows the old and the new name");
  const scan = await names.rescanNames(adb);
  check(scan.teamsReset >= 1 && scan.leaguesReset >= 1 && await teamName("tC") === "Team 3"
    && (await adb.doc(`fantasy_leagues/${fineMade.leagueId}`).get()).data().name === "My PWHL League",
    `refused names get the default (${scan.teamsReset} team, ${scan.leaguesReset} league reset of ${scan.teams} teams, ${scan.leagues} leagues)`);
  const saved = (await adb.collection("name_resets").get()).docs.map(d => d.data());
  check(saved.some(r => r.teamId === "tC" && r.oldName === "Fag Five" && r.newName === "Team 3")
    && saved.some(r => r.kind === "league" && r.oldName === "Tabarnak League"), "each reset keeps the old name in name_resets");
  await signInAs("B");
  await denied("a manager reads name_resets", () => getDocs(collection(db, "name_resets")));
  const again = await names.rescanNames(adb);
  check(again.teamsReset === 0 && again.leaguesReset === 0, "a second run changes nothing");

  console.log("\n6. HIDE A TEAM (hidden_teams rules, services/hiddenTeams.js)");
  await signInAs("A");
  const hidRef = doc(db, `fantasy_leagues/${LEAGUE}/hidden_teams`, uids.A);
  await allowed("a member saves their hidden teams", () => setDoc(hidRef, { teamIds: ["tB"], updatedAt: new Date() }));
  await denied("a member writes another member's list", () => setDoc(doc(db, `fantasy_leagues/${LEAGUE}/hidden_teams`, uids.B), { teamIds: ["tA"], updatedAt: new Date() }));
  await denied("extra fields", () => setDoc(hidRef, { teamIds: ["tB"], updatedAt: new Date(), note: "x" }));
  await denied("more than 20 teams", () => setDoc(hidRef, { teamIds: Array.from({ length: 21 }, (_, i) => `t${i}`), updatedAt: new Date() }));
  await signInAs("B");
  await denied("another member reads the list", () => getDocs(collection(db, `fantasy_leagues/${LEAGUE}/hidden_teams`)));
  await signInAs("X");
  await denied("a non-member saves a list", () => setDoc(doc(db, `fantasy_leagues/${LEAGUE}/hidden_teams`, uids.X), { teamIds: ["tB"], updatedAt: new Date() }));
  const raw = [{ id: "tC", teamName: "C", logo: { type: "image", url: "https://x/y.webp" } }, { id: "tA", teamName: "A" }, { id: "tB", teamName: "B", logo: { type: "preset", id: "zap", color: "red" } }];
  const masked = maskTeams(raw, ["tB"]);
  const mb = masked.find(t => t.id === "tB");
  check(mb.teamName === "Team 2" && mb.logo === null && mb.hiddenByMe === true && masked.find(t => t.id === "tC").teamName === "C",
    "a hidden team shows as \"Team N\" with initials; other teams unchanged");
  check(maskTeams(undefined, ["tB"]) === undefined && maskTeams(raw, []) === raw, "still-loading lists and empty lists pass through");

  console.log("\n7. TRADE-OFFER LIMIT (submitTradeProposal)");
  const MAX = rosterActions.MAX_TRADE_OFFERS_PER_DAY;
  const offer = (receiverTeamId, p) => rosterActions.submitTradeProposal(adb, { uid: uids.A }, {
    leagueId: LEAGUE, proposerTeamId: "tA", receiverTeamId, proposerSends: [p], receiverSends: [], proposerDrops: [], receiverDrops: [],
  });
  for (let i = 0; i < MAX; i++) await offer("tB", "pa1");
  await rejects(`offer ${MAX + 1} to the same team in a day`, () => offer("tB", "pa1"), /trade offers to a team each day/);
  await allowed("an offer to another team", () => offer("tC", "pa1"));
  for (const d of (await leagueRef.collection("trades").where("receiverTeamId", "==", "tB").get()).docs) {
    await d.ref.update({ createdAt: Timestamp.fromMillis(Date.now() - 25 * 3600 * 1000) });
  }
  await allowed("offers older than 24 hours do not count", () => offer("tB", "pa1"));
} finally {
  for (const id of [LEAGUE, ...createdLeagues]) await adb.recursiveDelete(adb.doc(`fantasy_leagues/${id}`)).catch(() => {});
  for (const c of ["name_reports", "name_resets"]) for (const d of (await adb.collection(c).get()).docs) await d.ref.delete();
  await adb.doc("app_settings/active_season").delete().catch(() => {});
  await adb.doc("pwhl_seasons/991").delete().catch(() => {});
}

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll checks passed.");
process.exit(failures ? 1 : 0);
