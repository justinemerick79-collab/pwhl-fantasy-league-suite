import { db, auth, functions } from '../firebase.js';
import { httpsCallable } from 'firebase/functions';
import { track } from './analytics';
import { 
  collection, 
  doc, 
  runTransaction,
  serverTimestamp,
  getDocs,
  Timestamp,
  getDoc,
  updateDoc,
  query,
  where,
  orderBy,
  limit
} from 'firebase/firestore';
import { normalizePosition } from './pwhlService';

// Safe date parser: avoids UTC midnight shift for bare "YYYY-MM-DD" strings
function parseDateSafe(dateStr) {
  if (!dateStr) return new Date();
  const s = String(dateStr);
  if (s.includes('T') || s.includes(' ')) return new Date(s);
  const parts = s.split('-').map(Number);
  if (parts.length === 3) return new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0);
  return new Date(s);
}

export const INVITE_CODE_LENGTH = 6;

/**
 * Normalizes a typed invite code: removes spaces and dashes, upper-cases letters.
 * New codes are 6 digits; leagues created before 2026-11-30 keep 6-character
 * letter-and-digit codes, which still join. Same rule as functions/leagueMembership.js.
 */
export function normalizeInviteCode(code) {
  return String(code || '').replace(/[^0-9a-z]/gi, '').toUpperCase();
}

/**
 * Creates a fantasy league and the commissioner's team — the one creation path
 * (the Get Started screen and the beta rehearsal test both call it). Runs on the
 * server (`createLeague` callable, functions/leagueMembership.js): it makes a unique
 * 6-digit invite code and writes the league with its PWHL season (`season_id`) —
 * every server job keys off it. `waiverOrder` holds TEAM ids.
 *
 * @param {string} name
 * @param {number} maxTeams 4-10
 * @param {string} userId the commissioner's uid (must be the signed-in user)
 * @param {string} teamName
 * @param {string} [seasonId] the PWHL season; omitted → the server uses app_settings/active_season
 * @param {{firstName: string, lastName: string}} owner the manager's real name, shown with the team (required)
 * @returns {Promise<{leagueId: string, teamId: string, inviteCode: string, seasonId: string, name: string}>}
 */
export async function createLeague(name, maxTeams, userId, teamName, seasonId, owner = {}) {
  assertSignedInAs(userId);
  const { data } = await httpsCallable(functions, 'createLeague')({
    name, maxTeams, teamName, seasonId: seasonId ?? null,
    ownerFirstName: owner.firstName, ownerLastName: owner.lastName, // required by the server (CEO, 2026-12-04)
  });
  return data;
}

/**
 * Joins a league by invite code — the one join path. Runs on the server
 * (`joinLeague` callable): a non-member cannot read a league under firestore.rules.
 * Errors keep their old messages: "League not found.", "League full.", "Already joined.".
 *
 * @returns {Promise<{leagueId: string, teamId: string, leagueName: string}>}
 */
export async function joinLeague(inviteCode, userId, teamName, owner = {}) {
  if (!normalizeInviteCode(inviteCode)) {
    throw new Error("Invite code is required.");
  }
  assertSignedInAs(userId);
  const { data } = await httpsCallable(functions, 'joinLeague')({
    inviteCode, teamName, ownerFirstName: owner.firstName, ownerLastName: owner.lastName,
  });
  return data;
}

/**
 * Calls a server action (functions/rosterActions.js, functions/leagueMembership.js)
 * and returns its data. Errors keep the server's message, which the screens show.
 */
async function callServer(name, payload) {
  const { data } = await httpsCallable(functions, name)(payload);
  return data;
}

// The callables act for the signed-in user; a different userId would be ignored silently.
function assertSignedInAs(userId) {
  const uid = auth.currentUser?.uid;
  if (!uid || uid !== userId) {
    throw new Error("Sign in first.");
  }
}

/**
 * Deletes a league and everything under it (teams, lineups, matchups, draft, waivers, claims,
 * trades). Runs on the server (`deleteLeague` callable, functions/leagueMembership.js), which
 * checks the caller is the commissioner or an admin.
 *
 * @param {string} leagueId
 */
export async function deleteLeague(leagueId) {
  return callServer('deleteLeague', { leagueId });
}

/** League manager: 4–12 team slots, before the draft is scheduled (functions/leagueManager.js). */
export async function setLeagueTeamCount(leagueId, maxTeams) {
  return callServer('setLeagueTeamCount', { leagueId, maxTeams });
}

/** League manager: a team owner's first and last name (functions/teamNames.js#setTeamOwnerName). */
export async function setTeamOwnerName(leagueId, teamId, firstName, lastName) {
  return callServer('setTeamOwnerName', { leagueId, teamId, firstName, lastName });
}

/** League manager: removes a team and its manager from the league, before the draft is scheduled. */
export async function removeLeagueTeam(leagueId, teamId) {
  return callServer('removeLeagueTeam', { leagueId, teamId });
}

/** League manager: 0 (no playoffs) or 2 … min(8, team slots), until the draft is done. */
export async function setPlayoffTeams(leagueId, playoffTeams) {
  return callServer('setPlayoffTeams', { leagueId, playoffTeams });
}

/**
 * Reassigns the ownership of a team to a new user securely via transaction.
 * 
 * @param {string} leagueId 
 * @param {string} teamId 
 * @param {string} oldOwnerId 
 * @param {string} newOwnerId 
 */
export async function reassignTeamOwner(leagueId, teamId, oldOwnerId, newOwnerId) {
  const leagueRef = doc(db, "fantasy_leagues", leagueId);
  const teamRef = doc(db, `fantasy_leagues/${leagueId}/teams`, teamId);

  await runTransaction(db, async (transaction) => {
    const leagueSnap = await transaction.get(leagueRef);
    const teamSnap = await transaction.get(teamRef);

    if (!leagueSnap.exists() || !teamSnap.exists()) {
      throw new Error("League or team not found.");
    }

    const leagueData = leagueSnap.data();
    const currentMembers = leagueData.members || leagueData.userIds || [];

    const updatedMembers = currentMembers
      .filter(uid => uid !== oldOwnerId)
      .concat(newOwnerId);

    transaction.update(leagueRef, {
      members: updatedMembers,
      userIds: updatedMembers
    });

    transaction.update(teamRef, {
      ownerId: newOwnerId
    });
  });
}

/**
 * Randomizes the draft order for the league.
 * Can only be done if the draft is not scheduled yet.
 * 
 * @param {string} leagueId 
 */
export async function randomizeDraftOrder(leagueId) {
  const leagueRef = doc(db, "fantasy_leagues", leagueId);
  await runTransaction(db, async (transaction) => {
    const snap = await transaction.get(leagueRef);
    if (!snap.exists()) {
      throw new Error("League does not exist.");
    }
    const data = snap.data();
    if (data.draftDate) {
      throw new Error("Draft order is locked because the draft is already scheduled.");
    }
    
    const order = [...(data.draftOrder || data.members || [])];
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    
    transaction.update(leagueRef, {
      draftOrder: order
    });
  });
}

/**
 * Initializes a new snake draft for a fantasy league.
 * Creates the initial draft/state subcollection document.
 * 
 * @param {string} leagueId 
 * @param {Array<string>} draftOrder - Array of userIds representing draft order
 */
export async function initializeDraft(leagueId, draftOrder) {
  if (!draftOrder || draftOrder.length === 0) {
    throw new Error("Draft order must contain at least one participant.");
  }

  const leagueRef = doc(db, "fantasy_leagues", leagueId);
  const draftStateRef = doc(db, `fantasy_leagues/${leagueId}/draft`, "state");

  // Who drafts automatically (bots exist only in simulations). The team docs carry
  // `isBot` and any league member can read them. users/{uid} is readable only by its
  // owner or an admin, so reading other managers' user docs inside the transaction
  // made a non-admin commissioner's draft start fail with PERMISSION_DENIED.
  const botOwners = new Set();
  const teamsSnap = await getDocs(collection(db, `fantasy_leagues/${leagueId}/teams`));
  teamsSnap.forEach(t => { if (t.data().isBot) botOwners.add(t.data().ownerId); });
  await Promise.all(draftOrder.map(async uid => {
    try {
      const u = await getDoc(doc(db, "users", uid));
      if (u.exists() && u.data().isBot) botOwners.add(uid);
    } catch { /* not readable for this user: rely on the team flag */ }
  }));

  await runTransaction(db, async (transaction) => {
    const leagueSnap = await transaction.get(leagueRef);
    if (!leagueSnap.exists()) {
      throw new Error("League does not exist.");
    }

    const activeRosters = {};
    const autoDraftUsers = {};
    draftOrder.forEach(uid => {
      activeRosters[uid] = [];
      if (botOwners.has(uid)) autoDraftUsers[uid] = true;
    });

    const nowMs = Date.now();
    const pickDeadline = Timestamp.fromMillis(nowMs + 60000); // 60 seconds from now

    transaction.set(draftStateRef, {
      status: 'active',
      draftOrder: draftOrder,
      currentRound: 1,
      currentPickIndex: 0,
      currentTeamOnClock: draftOrder[0],
      pickDeadline: pickDeadline,
      picks: [],
      activeRosters: activeRosters,
      autoDraftUsers: autoDraftUsers,
      createdAt: serverTimestamp()
    });

    transaction.update(leagueRef, {
      status: 'drafting'
    });
  });
}

/**
 * Atomic transaction to submit a draft pick.
 * Computes traditional snake format sequencing, assigns player to roster,
 * pulls them from available pool, and updates/advances turns.
 * Supports auto-pick timeouts if isAutoPick is true.
 * 
 * @param {string} leagueId 
 * @param {string} userId - The user making the pick (or currently on the clock)
 * @param {string} playerId - The player ID being drafted
 * @param {boolean} isAutoPick - Set true to trigger timeout auto-assignment
 * @param {boolean} timedOut - Set true if the pick was forced due to time expiration, putting the user on auto-draft
 */
export async function submitDraftPick(leagueId, userId, playerId, isAutoPick = false, timedOut = false, expectedPickIndex = null) {
  // The server picks for the team on the clock; `userId` is only used for analytics. For an auto-pick the
  // server chooses the player (queue, roster needs, value: functions/draftChoice.js) and returns its id.
  const payload = { leagueId, playerId, isAutoPick, timedOut };
  if (Number.isInteger(expectedPickIndex)) payload.expectedPickIndex = expectedPickIndex;
  const result = await callServer('submitDraftPick', payload);
  track('draft_pick', { league_id: leagueId, auto: Boolean(isAutoPick), timed_out: Boolean(timedOut), own_pick: userId === auth.currentUser?.uid });
  return result;
}

/** Starts the draft once its time has passed (any member; does nothing if it already started). */
export async function startDueDraft(leagueId) {
  return callServer('startDueDraft', { leagueId });
}

/**
 * Toggles the auto-draft status for a user in the draft.
 * 
 * @param {string} leagueId 
 * @param {string} userId 
 * @param {boolean} isAutoDraft 
 */
export async function toggleAutoDraftStatus(leagueId, userId, isAutoDraft) {
  assertSignedInAs(userId);
  await callServer('toggleAutoDraftStatus', { leagueId, isAutoDraft: Boolean(isAutoDraft) });
}

let testDateOverride = null;

/**
 * Sets a temporary simulated date override for testing transactions without modifying DB rules.
 * @param {Date|null} date 
 */
export function setTestDateOverride(date) {
  testDateOverride = date;
}

/**
 * Helper to fetch the active simulated time travel date or current system date.
 */
export async function getSimulatedSystemDate() {
  if (testDateOverride) {
    return testDateOverride;
  }
  try {
    const simSnap = await getDoc(doc(db, "admin_settings", "simulation_state"));
    if (simSnap.exists()) {
      const simData = simSnap.data();
      if (simData.testModeActive === true && simData.current_simulated_date) {
        return new Date(`${simData.current_simulated_date}T08:00:00-08:00`);
      }
    }
  } catch (err) {
    console.error("Error reading admin_settings/simulation_state:", err);
  }

  return new Date();
}

/**
 * Performs an atomic Add/Drop Free Agency swap.
 * Validates roster limits and places dropped player on a 48-hour waiver.
/**
 * Calculates the top 50 athletes in the league based on total fantasy points
 * and updates the league's undroppable_players list in Firestore.
 */
export async function updateWeeklyTop50Undroppable(leagueId) {
  try {
    const leagueRef = doc(db, "fantasy_leagues", leagueId);
    const leagueSnap = await getDoc(leagueRef);
    if (!leagueSnap.exists()) return [];

    const leagueData = leagueSnap.data();
    const seasonId = leagueData.season_id ? String(leagueData.season_id) : '5';

    // Fetch all players for this season
    const playersSnap = await getDocs(collection(db, "pwhl_players"));
    const playersList = [];

    playersSnap.forEach(pDoc => {
      const pData = pDoc.data();
      const id = pData.player_id || pData.id || pDoc.id.split('_')[1];
      const stats = pData.stats?.[seasonId] || {};
      const fpts = pData.fpts || stats.points || stats.fpts || 0;
      playersList.push({
        id: String(id),
        name: pData.name || `${pData.first_name || ''} ${pData.last_name || ''}`.trim(),
        fpts: Number(fpts) || 0,
        rank: pData.overallRank || 999
      });
    });

    // Sort by FPTS descending (or overallRank ascending if FPTS is 0 during preseason)
    playersList.sort((a, b) => {
      if (b.fpts !== a.fpts) return b.fpts - a.fpts;
      return a.rank - b.rank;
    });

    const top50Ids = playersList.slice(0, 50).map(p => p.id);

    await updateDoc(leagueRef, {
      undroppable_players: top50Ids,
      undroppable_updated_at: serverTimestamp()
    });

    console.log(`Updated Top 50 Undroppable list for league ${leagueId}. Count: ${top50Ids.length}`);
    return top50Ids;
  } catch (err) {
    console.error(`Error updating undroppable list for league ${leagueId}:`, err);
    return [];
  }
}

/**
 * Performs an atomic Add/Drop Free Agency swap.
 * Validates roster limits, checks Undroppable Top 50 list, and places dropped player on a 48-hour waiver.
 */
export async function submitAddDrop(leagueId, teamId, userId, addPlayerId, dropPlayerId) {
  assertSignedInAs(userId);
  await callServer('submitAddDrop', { leagueId, teamId, addPlayerId: addPlayerId || null, dropPlayerId: dropPlayerId || null });
  track('add_drop', { league_id: leagueId, has_add: Boolean(addPlayerId), has_drop: Boolean(dropPlayerId) });
}

/**
 * Submits a waiver claim for a player currently on waivers.
 */
export async function submitWaiverClaim(leagueId, teamId, userId, playerId, dropPlayerId) {
  assertSignedInAs(userId);
  await callServer('submitWaiverClaim', { leagueId, teamId, playerId, dropPlayerId: dropPlayerId || null });
  track('waiver_claim', { league_id: leagueId, has_drop: Boolean(dropPlayerId) });
}

// Expired waivers are processed on the server: functions/transactions.js
// (processTransactionsScheduled, every 15 minutes, and on each simulated-date change).

/**
 * Submits a trade proposal between two teams.
 */
export async function submitTradeProposal(leagueId, proposerTeamId, receiverTeamId, proposerSends, receiverSends, proposerDrops = [], receiverDrops = []) {
  const { tradeId } = await callServer('submitTradeProposal', { leagueId, proposerTeamId, receiverTeamId, proposerSends, receiverSends, proposerDrops, receiverDrops });
  track('trade_propose', { league_id: leagueId, players_sent: proposerSends.length, players_received: receiverSends.length });

  return tradeId;
}

/**
 * Responds to a trade proposal (Accept or Reject).
 */
export async function respondToTrade(leagueId, tradeId, userId, response, receiverDrops = []) {
  assertSignedInAs(userId);
  await callServer('respondToTrade', { leagueId, tradeId, response, receiverDrops });
  track(response === 'accept' ? 'trade_accept' : 'trade_reject', { league_id: leagueId });

  // An 'accepted_immediate' trade is processed by the onTradeWritten trigger.
}

/**
 * Allows a non-involved league manager to cast a veto vote against an accepted trade.
 */
export async function vetoTrade(leagueId, tradeId, userId) {
  assertSignedInAs(userId);
  await callServer('vetoTrade', { leagueId, tradeId });
}

/**
 * Cancels an outgoing trade proposal.
 */
export async function cancelTradeProposal(leagueId, tradeId, userId) {
  assertSignedInAs(userId);
  await callServer('cancelTradeProposal', { leagueId, tradeId });
}

/**
 * Cancels a pending waiver claim.
 */
export async function cancelWaiverClaim(leagueId, teamId, userId, playerId) {
  assertSignedInAs(userId);
  await callServer('cancelWaiverClaim', { leagueId, teamId, playerId });
}

// Accepted trades are processed on the server: functions/transactions.js
// (processTransactionsScheduled, and onTradeWritten for 'accepted_immediate').

/**
 * securely moves a player between the active and bench arrays.
 */
// The server reads the league's own roster settings; `_rosterSettings` is kept for existing callers.
export async function moveRosterPlayer(leagueId, teamId, playerId, target, _rosterSettings) {
  await callServer('moveRosterPlayer', { leagueId, teamId, playerId, target });
}

/**
 * Helper to format a local date string (YYYY-MM-DD)
 */
export function getLocalDateStr(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Timezone-safe helper that formats an ISO date string or Date object
 * to a YYYY-MM-DD string in America/Los_Angeles (Pacific Time) timezone.
 */
export function getPSTDateStr(date) {
  if (!date) return '';
  const d = typeof date === 'string' ? new Date(date) : date;
  try {
    return new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'America/Los_Angeles',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(d);
  } catch {
    const s = typeof date === 'string' ? date : date.toISOString();
    return s.split('T')[0].split(' ')[0];
  }
}


// ── Daily lineups (Phase 1 speed plan, 2026-12-04) ─────────────────────────────────────────────────────────────────
// Before: a save downloaded every pwhl_games document of every season, then read ~17 documents one transaction get at
// a time; a read showed the draft-time default on a day with no saved lineup, while scoring uses the LAST SAVED lineup
// (functions/dailyGameStats.js#getTeamActiveLineup, src/services/matchupScore.js). So a move seemed to vanish the next
// day, and a lineup that still held a dropped player could not be saved at all. Now reads run in parallel, a save
// reads only the day's games, and the lineup shown is the one that scores: the day's, else the last saved, else the
// default — cleaned against the team's current players.

function teamPlayerIds(teamData) {
  return (teamData?.players || []).map(p => String(typeof p === 'object' && p !== null ? (p.id || p.player_id || p) : p));
}

// Position from the built-in scouting pool's id ranges (8–11 D, 12–14 G); only when a player has no doc.
function legacyPositionFromId(pId) {
  const numId = parseInt(String(pId).replace(/^\D+/g, ''), 10);
  if (!isNaN(numId)) {
    if (numId >= 12 && numId <= 14) return 'G';
    if (numId >= 8 && numId <= 11) return 'D';
  }
  return 'F';
}

/**
 * Positions ('F' | 'D' | 'G') and PWHL team ids of the given players, read in parallel from the league season's
 * `pwhl_players/<season>_<player>` docs. `positionOf(id)` (optional, e.g. from the screen's player list) skips the
 * read for a player it knows; it must return a position or a falsy value.
 */
async function readLineupPlayers(seasonId, ids, positionOf) {
  const info = {};
  await Promise.all(ids.map(async (pId) => {
    const known = positionOf ? positionOf(pId) : null;
    if (known && known.pos) { info[pId] = { pos: known.pos, teamId: known.teamId || '', name: known.name || pId }; return; }
    try {
      const snap = await getDoc(doc(db, 'pwhl_players', `${seasonId}_${pId}`));
      if (snap.exists()) {
        const d = snap.data();
        info[pId] = {
          pos: normalizePosition(d.position),
          teamId: String(d.current_team_id || d.team_id || ''),
          name: d.name || `${d.first_name || ''} ${d.last_name || ''}`.trim() || pId,
        };
        return;
      }
    } catch (err) {
      console.warn(`[lineup] Could not read player ${pId}; using the id range.`, err);
    }
    info[pId] = { pos: legacyPositionFromId(pId), teamId: '', name: pId };
  }));
  return info;
}

function rosterLimits(leagueData) {
  const rs = leagueData?.rosterSettings || {};
  return { F: rs.forwards?.starters ?? 6, D: rs.defense?.starters ?? 4, G: rs.goalies?.starters ?? 1 };
}

/**
 * The lineup that applies to a day, as scoring sees it: the day's saved lineup, else the last one saved before it,
 * else the default from the team's `activePlayers`. Then cleaned: players no longer on the team leave it, a starter
 * in a slot of another position goes to the bench, and every team player not placed goes to the bench.
 * Nothing is written. `source` says which lineup it came from: 'day' | 'previous' | 'default'.
 */
function resolveLineup({ dayData, prevData, teamData, leagueData, info }) {
  const owned = teamPlayerIds(teamData);
  const ownedSet = new Set(owned);
  const limits = rosterLimits(leagueData);
  const posOf = (id) => info[String(id)]?.pos || 'F';

  let rawActive = {};
  let rawBench = [];
  let source = 'default';
  const base = dayData || prevData;
  if (base) {
    source = dayData ? 'day' : 'previous';
    rawActive = base.activeLineup || {};
    rawBench = base.bench || [];
  } else {
    const counts = { F: 0, D: 0, G: 0 };
    (teamData?.activePlayers || []).map(String).forEach(pId => {
      const pos = posOf(pId);
      if (counts[pos] < limits[pos]) { counts[pos]++; rawActive[`${pos}${counts[pos]}`] = pId; }
      else rawBench.push(pId);
    });
    rawBench.push(...(teamData?.benchPlayers || []).map(String));
  }

  const activeLineup = {};
  const placed = new Set();
  Object.entries(rawActive).forEach(([slot, id]) => {
    if (!id) return;
    const pId = String(id);
    if (!ownedSet.has(pId) || placed.has(pId)) return;
    if (posOf(pId) !== slot.charAt(0)) return; // goes to the bench below
    activeLineup[slot] = pId;
    placed.add(pId);
  });
  const bench = [];
  [...rawBench.map(String), ...Object.values(rawActive).filter(Boolean).map(String), ...owned].forEach(pId => {
    if (ownedSet.has(pId) && !placed.has(pId)) { bench.push(pId); placed.add(pId); }
  });
  return { activeLineup, bench, source };
}

async function readLineupSources(leagueId, teamId, dateStr) {
  const lineups = collection(db, `fantasy_leagues/${leagueId}/teams/${teamId}/daily_lineups`);
  // Both at once (one round trip): the day's doc and the last saved one before it. Same query as the server's.
  const [daySnap, prevSnap] = await Promise.all([
    getDoc(doc(lineups, dateStr)),
    getDocs(query(lineups, where('date', '<', dateStr), orderBy('date', 'desc'), limit(1))),
  ]);
  return {
    dayData: daySnap.exists() ? daySnap.data() : null,
    prevData: prevSnap.empty ? null : prevSnap.docs[0].data(),
  };
}

/**
 * The team's lineup for a day (see resolveLineup). Pass `team` / `league` (doc data, with the team's id outside)
 * and `positionOf(id) → { pos, teamId?, name? }` when the screen has them, to skip those reads.
 */
export async function getDailyLineup(leagueId, teamId, dateStr, { team = null, league = null, positionOf = null } = {}) {
  const [teamData, leagueData, sources] = await Promise.all([
    team || getDoc(doc(db, `fantasy_leagues/${leagueId}/teams`, teamId)).then(s => {
      if (!s.exists()) throw new Error('Team not found.');
      return s.data();
    }),
    league || getDoc(doc(db, 'fantasy_leagues', leagueId)).then(s => (s.exists() ? s.data() : {})),
    readLineupSources(leagueId, teamId, dateStr),
  ]);
  const seasonId = leagueData?.season_id || '1';
  const info = await readLineupPlayers(String(seasonId), teamPlayerIds(teamData), positionOf);
  const { activeLineup, bench, source } = resolveLineup({ ...sources, teamData, leagueData, info });
  return { date: dateStr, activeLineup, bench, source };
}

/** "Now" for lineup rules: the league's simulation date, else the global one (test mode on), else the clock. */
function lineupNow(leagueData, simData) {
  const fromString = (s) => (String(s).includes('T') ? new Date(s) : new Date(`${s}T08:00:00-08:00`));
  if (leagueData?.isSimulation === true && typeof leagueData.simulatedDate === 'string' && leagueData.simulatedDate) {
    return { dateStr: leagueData.simulatedDate.slice(0, 10), at: fromString(leagueData.simulatedDate) };
  }
  if (simData?.testModeActive === true && typeof simData.current_simulated_date === 'string' && simData.current_simulated_date) {
    return { dateStr: simData.current_simulated_date.slice(0, 10), at: fromString(simData.current_simulated_date) };
  }
  const at = new Date();
  return { dateStr: getLocalDateStr(at), at };
}

/**
 * Saves a team's lineup for a day. Checks: not a past day, every player on the team, each starter in a slot of her
 * position, starter limits, and on today no moved player whose game has started.
 * `positionOf(id)` (optional): see getDailyLineup.
 */
export async function saveDailyLineup(leagueId, teamId, dateStr, activeLineup, bench, { positionOf = null } = {}) {
  const leagueRef = doc(db, 'fantasy_leagues', leagueId);
  const teamRef = doc(db, `fantasy_leagues/${leagueId}/teams`, teamId);
  const dailyLineupRef = doc(db, `fantasy_leagues/${leagueId}/teams/${teamId}/daily_lineups`, dateStr);

  // One round trip for everything outside the transaction. Games: only this day's (date_played may carry a time).
  const [simSnap, leagueSnap, teamSnap, gamesSnap, sources] = await Promise.all([
    getDoc(doc(db, 'admin_settings', 'simulation_state')),
    getDoc(leagueRef),
    getDoc(teamRef),
    getDocs(query(collection(db, 'pwhl_games'),
      where('date_played', '>=', dateStr), where('date_played', '<=', `${dateStr}`), limit(50))),
    readLineupSources(leagueId, teamId, dateStr),
  ]);
  if (!leagueSnap.exists() || !teamSnap.exists()) throw new Error('League or team not found.');
  const leagueData = leagueSnap.data();

  const now = lineupNow(leagueData, simSnap.exists() ? simSnap.data() : null);
  if (dateStr < now.dateStr) {
    throw new Error('Cannot modify a roster lineup for a past date.');
  }
  const dailyGames = gamesSnap.docs.map(d => d.data());

  const newActiveIds = Object.values(activeLineup).filter(Boolean).map(String);
  const newBenchIds = bench.filter(Boolean).map(String);
  const info = await readLineupPlayers(String(leagueData.season_id || '1'),
    [...new Set([...teamPlayerIds(teamSnap.data()), ...newActiveIds, ...newBenchIds])], positionOf);

  // Starter slots: right position, within limits.
  const limits = rosterLimits(leagueData);
  const counts = { F: 0, D: 0, G: 0 };
  for (const [slot, pId] of Object.entries(activeLineup)) {
    if (!pId) continue;
    const slotPos = slot.charAt(0);
    const p = info[String(pId)];
    if (p && p.pos !== slotPos) {
      throw new Error(`Cannot place ${p.name} in slot ${slot}: only ${slotPos === 'F' ? 'forwards' : slotPos === 'D' ? 'defenders' : 'goalies'} fit.`);
    }
    if (slotPos in counts) counts[slotPos]++;
  }
  if (counts.F > limits.F) throw new Error(`Forwards limit exceeded. Max active forwards: ${limits.F}.`);
  if (counts.D > limits.D) throw new Error(`Defensemen limit exceeded. Max active defensemen: ${limits.D}.`);
  if (counts.G > limits.G) throw new Error(`Goalies limit exceeded. Max active goalies: ${limits.G}.`);

  // Two transaction reads only: the team (who owns which players, now) and the day's lineup.
  await runTransaction(db, async (transaction) => {
    const [teamNow, dayNow] = await Promise.all([transaction.get(teamRef), transaction.get(dailyLineupRef)]);
    if (!teamNow.exists()) throw new Error('League or team not found.');
    const teamData = teamNow.data();
    const owned = teamPlayerIds(teamData);
    for (const pId of [...newActiveIds, ...newBenchIds]) {
      if (!owned.includes(pId)) throw new Error(`Player ${pId} is not on your master franchise roster.`);
    }

    // Lock check (today only): a player whose slot changes must not have a started game.
    if (dateStr === now.dateStr) {
      const existing = resolveLineup({
        dayData: dayNow.exists() ? dayNow.data() : null,
        prevData: sources.prevData,
        teamData, leagueData, info,
      });
      const slotOf = (lineup, benchIds, pId) => (benchIds.includes(pId) ? 'bench'
        : (Object.keys(lineup).find(k => String(lineup[k]) === pId) || 'none'));
      for (const pId of owned) {
        if (slotOf(existing.activeLineup, existing.bench, pId) === slotOf(activeLineup, newBenchIds, pId)) continue;
        const p = info[pId];
        if (!p?.teamId) continue;
        const game = dailyGames.find(g => String(g.home_team) === p.teamId || String(g.visiting_team) === p.teamId);
        if (!game) continue;
        const gameStart = parseDateSafe(game.GameDateISO8601 || game.date_time_played || game.date_played || game.date);
        if (now.at >= gameStart) throw new Error(`Cannot swap ${p.name}. Their game has already started.`);
      }
    }

    transaction.set(dailyLineupRef, {
      date: dateStr,
      activeLineup,
      bench: newBenchIds,
      source: 'user',
    });
  });
  track('lineup_change', { league_id: leagueId, lineup_date: dateStr });
}

/**
 * Commissioner sets (or changes) the draft time. Same write as League → Tools → "Set draft"
 * (`draftDate` as an ISO string); firestore.rules allow it for the commissioner only.
 * @param {string} leagueId
 * @param {string|Date} when  a date-time the browser can parse (e.g. a datetime-local value)
 * @returns {Promise<string>} the stored ISO string
 */
export async function scheduleLeagueDraft(leagueId, when) {
  const iso = new Date(when).toISOString();
  await updateDoc(doc(db, 'fantasy_leagues', leagueId), { draftDate: iso });
  return iso;
}
