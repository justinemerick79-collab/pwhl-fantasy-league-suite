/**
 * League creation and joining, on the server.
 *
 * firestore.rules lets only a league's members read it. A manager who is not yet a
 * member therefore cannot look a league up by invite code from the browser, so
 * joining (and, to keep invite codes and the starting league document trustworthy,
 * creating) runs here with the Admin SDK. The browser calls these through
 * src/services/leagueService.js#createLeague / #joinLeague — still the only
 * create and join paths.
 */
const crypto = require("crypto");
const { nameProblem } = require("./nameSafety");
const { cleanOwnerName } = require("./teamNames");
const { HttpsError } = require("firebase-functions/v2/https");
const { FieldValue } = require("firebase-admin/firestore");

const INVITE_CODE_LENGTH = 6;
const MAX_NAME_LENGTH = 60;

/** 6 random digits (crypto.randomInt has no modulo bias). */
function generateInviteCode() {
  let code = "";
  for (let i = 0; i < INVITE_CODE_LENGTH; i++) code += String(crypto.randomInt(10));
  return code;
}

/** Removes spaces and dashes, upper-cases letters (leagues made before 2026-11-30 have letter codes). */
function normalizeInviteCode(code) {
  return String(code || "").replace(/[^0-9a-z]/gi, "").toUpperCase();
}

// A name that fails the name filter (functions/nameSafety.js) quietly becomes the default: these names come from the
// Get Started screen (first name, random team name), not from something the manager typed (issue #130).
function cleanName(value, fallback) {
  const s = String(value || "").trim().slice(0, MAX_NAME_LENGTH);
  return s && !nameProblem(s) ? s : fallback;
}

async function uniqueInviteCode(db) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateInviteCode();
    const clash = await db.collection("fantasy_leagues").where("inviteCode", "==", code).limit(1).get();
    if (clash.empty) return code;
  }
  throw new HttpsError("resource-exhausted", "Could not make a unique invite code. Try again.");
}

/**
 * The league's PWHL season: the one asked for if it exists in pwhl_seasons, else the
 * app's active season. Never a hardcoded default (see leagueSeason.js).
 */
async function resolveCreateSeasonId(db, requested) {
  if (requested !== undefined && requested !== null && requested !== "") {
    const snap = await db.collection("pwhl_seasons").doc(String(requested)).get();
    if (!snap.exists) throw new HttpsError("invalid-argument", `Season ${requested} does not exist.`);
    return String(requested);
  }
  const active = await db.collection("app_settings").doc("active_season").get();
  const id = active.exists ? active.data().active_season_id : null;
  if (!id) {
    throw new HttpsError("failed-precondition", "No active PWHL season is set. An admin must choose one in the Admin Console first.");
  }
  return String(id);
}

/**
 * @returns {Promise<{leagueId: string, teamId: string, inviteCode: string, seasonId: string, name: string}>}
 */
async function createLeagueForUser(db, uid, data = {}) {
  const maxTeams = parseInt(data.maxTeams, 10);
  if (!(maxTeams >= 4 && maxTeams <= 12)) {
    throw new HttpsError("invalid-argument", "A league must have between 4 and 12 teams.");
  }
  const name = cleanName(data.name, "My PWHL League");
  const teamName = cleanName(data.teamName, "My Team");
  const owner = cleanOwnerName(data.ownerFirstName, data.ownerLastName); // required (CEO, 2026-12-04)
  const seasonId = await resolveCreateSeasonId(db, data.seasonId);
  const inviteCode = await uniqueInviteCode(db);

  const leagueRef = db.collection("fantasy_leagues").doc();
  const teamRef = leagueRef.collection("teams").doc();
  const batch = db.batch();
  batch.set(leagueRef, {
    name,
    ownerId: uid,
    commissionerId: uid,
    maxTeams,
    inviteCode,
    members: [uid],
    userIds: [uid], // backward compatibility
    season_id: seasonId,
    status: "pending", // pending until the commissioner fills the league and starts the draft
    createdAt: FieldValue.serverTimestamp(),
    rosterSettings: {
      forwards: { starters: 6, max: 10 },
      defense: { starters: 4, max: 8 },
      goalies: { starters: 1, max: 3 },
      bench: 4
    },
    scoringSettings: {
      skaters: { goals: 2, assists: 1, plusMinus: 0.5, ppp: 0.5, shp: 0.5, sog: 0.1, hits: 0.1, blocks: 0.5, defensePoints: 0.5 },
      goalies: { wins: 4, otl: 1, ga: -2, saves: 0.2, shutouts: 3 }
    },
    scheduleSettings: { matchupDuration: 1, playoffTeams: 4, playoffDuration: 1 },
    waiverOrder: [teamRef.id]
  });
  batch.set(teamRef, {
    ownerId: uid,
    teamName,
    ...owner,
    joinedAt: FieldValue.serverTimestamp(),
    players: []
  });
  await batch.commit();
  return { leagueId: leagueRef.id, teamId: teamRef.id, inviteCode, seasonId, name };
}

/**
 * Joins by invite code. A transaction stops two people taking the last spot at once.
 * The new team goes to the end of the waiver order. Error messages are the ones the
 * client has always shown ("League not found.", "League full.", "Already joined.").
 *
 * @returns {Promise<{leagueId: string, teamId: string, leagueName: string}>}
 */
async function joinLeagueForUser(db, uid, data = {}) {
  const code = normalizeInviteCode(data.inviteCode);
  if (!code) throw new HttpsError("invalid-argument", "Invite code is required.");
  const teamName = cleanName(data.teamName, "My Team");
  const owner = cleanOwnerName(data.ownerFirstName, data.ownerLastName); // required (CEO, 2026-12-04)

  const found = await db.collection("fantasy_leagues").where("inviteCode", "==", code).limit(2).get();
  if (found.empty) throw new HttpsError("not-found", "League not found.");
  if (found.size > 1) {
    // Only possible if an old letter-and-digit code happened to be all digits and a new code repeated it.
    console.error(`[joinLeague] invite code ${code} matches ${found.size} leagues; refusing to guess.`);
    throw new HttpsError("failed-precondition", "This invite code is not unique. Ask the commissioner for help.");
  }

  const leagueRef = found.docs[0].ref;
  const teamRef = leagueRef.collection("teams").doc();
  let leagueName = "";
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(leagueRef);
    if (!snap.exists) throw new HttpsError("not-found", "League not found.");
    const league = snap.data();
    leagueName = league.name || "";
    const members = league.members || league.userIds || [];
    if (members.includes(uid)) throw new HttpsError("already-exists", "Already joined.");
    if (members.length >= league.maxTeams) throw new HttpsError("failed-precondition", "League full.");

    const updatedMembers = [...members, uid];
    tx.update(leagueRef, {
      members: updatedMembers,
      userIds: updatedMembers,
      waiverOrder: [...(league.waiverOrder || []), teamRef.id],
      // A draft order shuffled before the league filled must still list every member.
      ...(Array.isArray(league.draftOrder) ? { draftOrder: [...league.draftOrder, uid] } : {}),
    });
    tx.set(teamRef, {
      ownerId: uid,
      teamName,
      ...owner,
      joinedAt: FieldValue.serverTimestamp(),
      players: []
    });
  });
  return { leagueId: leagueRef.id, teamId: teamRef.id, leagueName };
}

/**
 * Deletes a league and everything under it: teams (and their daily_lineups), matchups,
 * draft, waivers, waiver_claims, trades and any other subcollection. Only the league's
 * commissioner or an admin may do it. A browser delete removed only the league document
 * and left every subcollection behind.
 */
async function deleteLeagueForUser(db, auth, data, { isAdmin }) {
  const leagueId = typeof data.leagueId === "string" ? data.leagueId.trim() : "";
  if (!leagueId || leagueId.includes("/")) throw new HttpsError("invalid-argument", "League id is required.");
  const leagueRef = db.collection("fantasy_leagues").doc(leagueId);
  const snap = await leagueRef.get();
  if (!snap.exists) throw new HttpsError("not-found", "League not found.");
  const league = snap.data();
  const commissionerId = league.commissionerId || league.ownerId || null;
  if (commissionerId !== auth.uid && !(await isAdmin(auth))) {
    throw new HttpsError("permission-denied", "Only the commissioner or an admin can delete this league.");
  }
  await db.recursiveDelete(leagueRef);
  return { leagueId, deleted: true };
}

function requireSignedIn(request) {
  if (!request.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  return request.auth.uid;
}

module.exports = {
  INVITE_CODE_LENGTH,
  generateInviteCode,
  normalizeInviteCode,
  createLeagueForUser,
  joinLeagueForUser,
  deleteLeagueForUser,
  requireSignedIn,
};
