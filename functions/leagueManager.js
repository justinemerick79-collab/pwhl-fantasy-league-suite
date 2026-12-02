/**
 * League manager (commissioner) tools that change who is in a league or how its playoffs run
 * (CEO, 2026-12-02). They run on the server so the limits hold for every caller:
 *
 *  - setLeagueTeamCount: 4–12 team slots, never fewer than the teams already joined.
 *  - removeLeagueTeam:   removes a manager and their team (for someone who joined by mistake).
 *  - setPlayoffTeams:    0 (no playoffs) or 2 up to min(8, team slots). Playoffs are at most 3 rounds
 *                        (playoffs.js#MAX_PLAYOFF_TEAMS), so a bracket holds at most 8 teams (CEO, 2026-12-02).
 *
 * Team slots and removals are allowed only before the draft is scheduled — "rules lock when you set it",
 * and a scheduled draft needs a full league. Playoff teams can change until the draft completes, because the
 * schedule (schedule.js) reserves the playoff weeks when the draft completes.
 *
 * Callers: the commissioner (commissionerId, else ownerId) or an admin.
 */
const { HttpsError } = require("firebase-functions/v2/https");
const { MAX_PLAYOFF_TEAMS } = require("./playoffs");

const MIN_TEAMS = 4;
const MAX_TEAMS = 12;
const IN_SEASON = new Set(["active", "active_full"]);

const fail = (code, message) => new HttpsError(code, message);

function leagueIdOf(data) {
  const id = typeof data?.leagueId === "string" ? data.leagueId.trim() : "";
  if (!id || id.includes("/")) throw fail("invalid-argument", "League id is required.");
  return id;
}

const membersOf = (league) => league.members || league.userIds || [];
const commissionerOf = (league) => league.commissionerId || league.ownerId || null;

async function assertCommissioner(league, auth, isAdmin) {
  if (commissionerOf(league) !== auth.uid && !(await isAdmin(auth))) {
    throw fail("permission-denied", "Only the league manager can do this.");
  }
}

/** Team slots and members may change only before the draft is scheduled or started. */
function assertTeamsOpen(league) {
  if (IN_SEASON.has(league.status) || league.status === "drafting") {
    throw fail("failed-precondition", "Teams are locked once the draft starts.");
  }
  if (league.draftDate) {
    throw fail("failed-precondition", "Unschedule the draft to change teams.");
  }
}

/** Highest playoff team count a league with `maxTeams` slots may choose. */
function maxPlayoffTeams(maxTeams) {
  return Math.min(MAX_PLAYOFF_TEAMS, Number(maxTeams) || 0);
}

/** A stored playoff count that still fits after the slot count changes (0 = no playoffs stays 0). */
function clampPlayoffTeams(current, maxTeams) {
  const n = Number(current);
  if (n === 0) return 0;
  return Math.max(2, Math.min(Number.isFinite(n) && n > 0 ? n : 4, maxPlayoffTeams(maxTeams)));
}

/** @returns {Promise<{maxTeams: number, playoffTeams: number}>} */
async function setLeagueTeamCount(db, auth, data, { isAdmin }) {
  const leagueRef = db.collection("fantasy_leagues").doc(leagueIdOf(data));
  const maxTeams = Number(data.maxTeams);
  if (!Number.isInteger(maxTeams) || maxTeams < MIN_TEAMS || maxTeams > MAX_TEAMS) {
    throw fail("invalid-argument", `A league has ${MIN_TEAMS} to ${MAX_TEAMS} teams.`);
  }
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(leagueRef);
    if (!snap.exists) throw fail("not-found", "League not found.");
    const league = snap.data();
    await assertCommissioner(league, auth, isAdmin);
    assertTeamsOpen(league);
    const joined = membersOf(league).length;
    if (maxTeams < joined) {
      throw fail("failed-precondition", `${joined} teams have joined. Remove a team first.`);
    }
    const playoffTeams = clampPlayoffTeams(league.scheduleSettings?.playoffTeams, maxTeams);
    tx.update(leagueRef, { maxTeams, "scheduleSettings.playoffTeams": playoffTeams });
    return { maxTeams, playoffTeams };
  });
}

/**
 * Removes a team and its manager. The manager leaves `members` (so the league disappears from their list),
 * the draft order and the waiver order. The commissioner's own team cannot be removed.
 * onTeamLogoChanged deletes the team's uploaded logo, if any.
 */
async function removeLeagueTeam(db, auth, data, { isAdmin }) {
  const leagueRef = db.collection("fantasy_leagues").doc(leagueIdOf(data));
  const teamId = typeof data.teamId === "string" ? data.teamId.trim() : "";
  if (!teamId || teamId.includes("/")) throw fail("invalid-argument", "Team id is required.");
  const teamRef = leagueRef.collection("teams").doc(teamId);
  return db.runTransaction(async (tx) => {
    const [snap, teamSnap] = await Promise.all([tx.get(leagueRef), tx.get(teamRef)]);
    if (!snap.exists) throw fail("not-found", "League not found.");
    if (!teamSnap.exists) throw fail("not-found", "Team not found.");
    const league = snap.data();
    await assertCommissioner(league, auth, isAdmin);
    assertTeamsOpen(league);
    const ownerId = teamSnap.data().ownerId || null;
    if (ownerId && ownerId === commissionerOf(league)) {
      throw fail("failed-precondition", "The league manager's own team can't be removed.");
    }
    const members = membersOf(league).filter(uid => uid !== ownerId);
    const update = {
      members,
      userIds: members,
      waiverOrder: (league.waiverOrder || []).filter(id => id !== teamId),
    };
    if (Array.isArray(league.draftOrder)) update.draftOrder = league.draftOrder.filter(uid => uid !== ownerId);
    tx.update(leagueRef, update);
    tx.delete(teamRef);
    return { teamId, removedUserId: ownerId };
  });
}

/** @returns {Promise<{playoffTeams: number}>} */
async function setPlayoffTeams(db, auth, data, { isAdmin }) {
  const leagueRef = db.collection("fantasy_leagues").doc(leagueIdOf(data));
  const playoffTeams = Number(data.playoffTeams);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(leagueRef);
    if (!snap.exists) throw fail("not-found", "League not found.");
    const league = snap.data();
    await assertCommissioner(league, auth, isAdmin);
    if (IN_SEASON.has(league.status) || league.schedule?.playoffWeeks) {
      throw fail("failed-precondition", "Playoffs are locked once the draft is done.");
    }
    const max = maxPlayoffTeams(league.maxTeams);
    if (!Number.isInteger(playoffTeams) || !(playoffTeams === 0 || (playoffTeams >= 2 && playoffTeams <= max))) {
      throw fail("invalid-argument", `Choose no playoffs or 2 to ${max} teams.`);
    }
    tx.update(leagueRef, { "scheduleSettings.playoffTeams": playoffTeams });
    return { playoffTeams };
  });
}

module.exports = {
  MIN_TEAMS, MAX_TEAMS, maxPlayoffTeams, clampPlayoffTeams,
  setLeagueTeamCount, removeLeagueTeam, setPlayoffTeams,
};
