/**
 * Team and league names (issue #130). Every name is saved here, after the name filter (functions/nameSafety.js);
 * firestore.rules refuse a browser write of `teamName` or the league `name`.
 *  - setTeamName: the team's owner, the commissioner or an admin. 1–30 characters.
 *  - setLeagueName: the commissioner or an admin. 1–60 characters.
 *  - setTeamOwnerName: the commissioner or an admin; the owner's first and last name (1–30 each, personNameProblem).
 *  - reportName: a member reports another team's name, or the league's name (not their own). name_reports, one doc
 *    per name, admin read only — the same shape as logo_reports.
 *  - resolveNameReport (admin): reset to a default name, or keep.
 *  - rescanNames (admin, once): names saved before the filter; a preview first, then refused ones get a default name
 *    and the old name is kept in name_resets.
 */
const crypto = require("node:crypto");
const { HttpsError } = require("firebase-functions/v2/https");
const { nameProblem, NAME_REFUSED, personNameProblem, PERSON_NAME_REFUSED } = require("./nameSafety");

const MAX_TEAM_NAME = 30;
const MAX_LEAGUE_NAME = 60;
const MAX_OWNER_NAME = 30; // each of first and last name
const DEFAULT_LEAGUE_NAME = "My PWHL League";
const fail = (code, message) => new HttpsError(code, message);

function cleanChecked(value, max) {
  const name = String(value ?? "").replace(/\s+/g, " ").trim();
  if (!name) throw fail("invalid-argument", "Enter a name.");
  if (name.length > max) throw fail("invalid-argument", `Use ${max} characters or fewer.`);
  if (nameProblem(name)) throw fail("invalid-argument", NAME_REFUSED);
  return name;
}

/** "Team N": the team's place among the league's teams, ordered by id (stable). */
async function defaultTeamName(leagueRef, teamId) {
  const ids = (await leagueRef.collection("teams").get()).docs.map(d => d.id).sort();
  const i = ids.indexOf(teamId);
  return `Team ${i >= 0 ? i + 1 : ids.length + 1}`;
}

async function loadLeague(db, leagueId) {
  if (!leagueId) throw fail("invalid-argument", "League is required.");
  const ref = db.collection("fantasy_leagues").doc(String(leagueId));
  const snap = await ref.get();
  if (!snap.exists) throw fail("not-found", "League not found.");
  return { ref, league: snap.data() };
}
const commissionerOf = (league) => league.commissionerId || league.ownerId;

/** @param {{ leagueId: string, teamId: string, teamName: string }} data */
async function setTeamName(db, auth, data, { isAdmin }) {
  const { ref: leagueRef, league } = await loadLeague(db, data.leagueId);
  if (!data.teamId) throw fail("invalid-argument", "Team is required.");
  const teamRef = leagueRef.collection("teams").doc(String(data.teamId));
  const team = await teamRef.get();
  if (!team.exists) throw fail("not-found", "Team not found.");
  if (team.data().ownerId !== auth.uid && commissionerOf(league) !== auth.uid && !(await isAdmin(auth))) {
    throw fail("permission-denied", "Only the team's manager or the commissioner can rename it.");
  }
  const teamName = cleanChecked(data.teamName, MAX_TEAM_NAME);
  await teamRef.update({ teamName });
  return { teamName };
}

/** @param {{ leagueId: string, name: string }} data */
async function setLeagueName(db, auth, data, { isAdmin }) {
  const { ref, league } = await loadLeague(db, data.leagueId);
  if (commissionerOf(league) !== auth.uid && !(await isAdmin(auth))) {
    throw fail("permission-denied", "Only the commissioner can rename the league.");
  }
  const name = cleanChecked(data.name, MAX_LEAGUE_NAME);
  await ref.update({ name });
  return { name };
}

/**
 * The team owner's first and last name (CEO, 2026-12-04): required to create or join a league, shown with the team
 * name. Returns { ownerFirstName, ownerLastName } or throws with a message for the manager. No backfill: teams made
 * before this have no owner name until the commissioner enters one (setTeamOwnerName).
 */
function cleanOwnerName(first, last) {
  const one = (value, label) => {
    const v = String(value ?? "").replace(/\s+/g, " ").trim();
    if (!v) throw fail("invalid-argument", `Enter a ${label} name.`);
    if (v.length > MAX_OWNER_NAME) throw fail("invalid-argument", `Use ${MAX_OWNER_NAME} characters or fewer for the ${label} name.`);
    if (personNameProblem(v)) throw fail("invalid-argument", PERSON_NAME_REFUSED);
    return v;
  };
  return { ownerFirstName: one(first, "first"), ownerLastName: one(last, "last") };
}

/** LM Tools: the commissioner (or an admin) enters a team owner's name. @param {{ leagueId, teamId, firstName, lastName }} data */
async function setTeamOwnerName(db, auth, data, { isAdmin }) {
  const { ref: leagueRef, league } = await loadLeague(db, data.leagueId);
  if (commissionerOf(league) !== auth.uid && !(await isAdmin(auth))) {
    throw fail("permission-denied", "Only the commissioner can change owner names.");
  }
  if (!data.teamId) throw fail("invalid-argument", "Team is required.");
  const teamRef = leagueRef.collection("teams").doc(String(data.teamId));
  if (!(await teamRef.get()).exists) throw fail("not-found", "Team not found.");
  const names = cleanOwnerName(data.firstName, data.lastName);
  await teamRef.update(names);
  return names;
}

const reportId = (leagueId, teamId, name) =>
  `${leagueId}_${teamId || "league"}_${crypto.createHash("sha1").update(String(name)).digest("hex").slice(0, 12)}`;

/**
 * A member reports another team's name ({ leagueId, teamId }) or the league's name ({ leagueId }). A member counts
 * once per name; a new reporter opens a kept report again. Returns { alreadyReported }.
 */
async function reportName(db, auth, data, { loadLeagueForMember }) {
  const { ref: leagueRef, league } = await loadLeagueForMember(db, auth, data.leagueId);
  let kind, name, teamId = null, ownerId;
  if (data.teamId) {
    const team = await leagueRef.collection("teams").doc(String(data.teamId)).get();
    if (!team.exists) throw fail("not-found", "Team not found.");
    if (team.data().ownerId === auth.uid) throw fail("failed-precondition", "You can't report your own team's name.");
    kind = "team"; name = team.data().teamName || ""; teamId = team.id; ownerId = team.data().ownerId || null;
  } else {
    if (commissionerOf(league) === auth.uid) throw fail("failed-precondition", "You can't report your own league's name.");
    kind = "league"; name = league.name || ""; ownerId = commissionerOf(league) || null;
  }
  if (!name) throw fail("failed-precondition", "There is no name to report.");
  const ref = db.collection("name_reports").doc(reportId(leagueRef.id, teamId, name));
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const reporters = snap.exists ? snap.data().reporters || [] : [];
    if (reporters.includes(auth.uid)) return { alreadyReported: true };
    const now = new Date();
    tx.set(ref, {
      kind, name, leagueId: leagueRef.id, leagueName: league.name || "", teamId, ownerId,
      reporters: [...reporters, auth.uid], reportCount: reporters.length + 1,
      firstReportedAt: snap.exists ? snap.data().firstReportedAt : now, lastReportedAt: now, status: "open",
    });
    return { alreadyReported: false };
  });
}

/** Admin: { reportId, action: "reset" | "keep" }. Reset only if the reported name is still in use. */
async function resolveNameReport(db, auth, data) {
  if (!["reset", "keep"].includes(data.action)) throw fail("invalid-argument", "Choose reset or keep.");
  if (!data.reportId) throw fail("invalid-argument", "Report is required.");
  const ref = db.collection("name_reports").doc(String(data.reportId));
  const snap = await ref.get();
  if (!snap.exists) throw fail("not-found", "Report not found.");
  const report = snap.data();
  const leagueRef = db.collection("fantasy_leagues").doc(report.leagueId);
  const targetRef = report.kind === "team" ? leagueRef.collection("teams").doc(report.teamId) : leagueRef;
  const fallback = report.kind === "team" ? await defaultTeamName(leagueRef, report.teamId) : DEFAULT_LEAGUE_NAME;
  const field = report.kind === "team" ? "teamName" : "name";
  return db.runTransaction(async (tx) => {
    const target = await tx.get(targetRef);
    const stillShown = target.exists && target.data()[field] === report.name;
    let nameChanged = false;
    if (data.action === "reset" && stillShown) {
      tx.update(targetRef, { [field]: fallback });
      nameChanged = true;
    }
    const status = data.action === "reset" ? "reset" : "kept";
    tx.update(ref, { status, resolvedBy: auth.uid, resolvedAt: new Date(), nameStillShown: stillShown });
    return { status, nameChanged, newName: nameChanged ? fallback : null };
  });
}

/** Admin, once after the filter ships: every league and team name; refused ones get a default name. */
/**
 * Names saved before the filter. `preview: true` lists what would change and writes nothing; without it each refused
 * name gets a default name, and the old name is kept in name_resets (admin read) so a wrong reset can be undone by hand.
 * Returns { leagues, teams, leaguesReset, teamsReset, reset: [{ leagueId, teamId?, kind, oldName, newName }], preview }.
 */
async function rescanNames(db, { preview = false } = {}) {
  const summary = { leagues: 0, teams: 0, leaguesReset: 0, teamsReset: 0, reset: [], preview: Boolean(preview) };
  const resetOne = async (ref, field, item) => {
    summary.reset.push(item);
    if (preview) return;
    const log = db.collection("name_resets").doc();
    const batch = db.batch();
    batch.update(ref, { [field]: item.newName });
    batch.set(log, { ...item, teamId: item.teamId || null, source: "rescan", at: new Date() });
    await batch.commit();
  };
  const leagues = await db.collection("fantasy_leagues").get();
  for (const l of leagues.docs) {
    summary.leagues++;
    const leagueName = l.data().name;
    if (leagueName && nameProblem(leagueName)) {
      summary.leaguesReset++;
      await resetOne(l.ref, "name", { leagueId: l.id, kind: "league", oldName: leagueName, newName: DEFAULT_LEAGUE_NAME });
    }
    const teams = await l.ref.collection("teams").get();
    const ids = teams.docs.map(d => d.id).sort();
    for (const t of teams.docs) {
      summary.teams++;
      const teamName = t.data().teamName;
      if (teamName && nameProblem(teamName)) {
        summary.teamsReset++;
        await resetOne(t.ref, "teamName", { leagueId: l.id, teamId: t.id, kind: "team", oldName: teamName, newName: `Team ${ids.indexOf(t.id) + 1}` });
      }
    }
  }
  console.log(`[Names] Rescan${preview ? " preview" : ""}: ${JSON.stringify({ ...summary, reset: summary.reset.length })}`);
  return summary;
}

module.exports = {
  setTeamName, setLeagueName, reportName, resolveNameReport, rescanNames, defaultTeamName,
  cleanOwnerName, setTeamOwnerName, MAX_OWNER_NAME,
  MAX_TEAM_NAME, MAX_LEAGUE_NAME, DEFAULT_LEAGUE_NAME,
};
