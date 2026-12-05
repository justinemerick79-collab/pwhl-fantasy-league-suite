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
  setDoc,
  updateDoc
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

/**
 * Atomic transaction to save daily lineup for a team.
 * Enforces roster rules and time-based slot locking.
 */
export async function saveDailyLineup(leagueId, teamId, dateStr, activeLineup, bench) {
  const leagueRef = doc(db, "fantasy_leagues", leagueId);
  const teamRef = doc(db, `fantasy_leagues/${leagueId}/teams`, teamId);
  const dailyLineupRef = doc(db, `fantasy_leagues/${leagueId}/teams/${teamId}/daily_lineups`, dateStr);

  const simSnap = await getDoc(doc(db, "admin_settings", "simulation_state"));
  let simDateStr = "";
  let simDateObj = new Date();
  if (simSnap.exists()) {
    const simData = simSnap.data();
    if (simData.testModeActive === true && simData.current_simulated_date) {
      simDateStr = simData.current_simulated_date.split('T')[0];
      simDateObj = simData.current_simulated_date.includes('T')
        ? new Date(simData.current_simulated_date)
        : new Date(`${simData.current_simulated_date}T08:00:00-08:00`);
    }
  }
  if (!simDateStr) {
    simDateStr = getLocalDateStr(new Date());
    simDateObj = new Date();
  }

  // Reject if dateStr is in the past
  if (dateStr < simDateStr) {
    throw new Error("Cannot modify a roster lineup for a past date.");
  }

  // Fetch games for dateStr outside the transaction
  const gamesSnap = await getDocs(collection(db, "pwhl_games"));
  const dailyGames = gamesSnap.docs.map(d => d.data()).filter(g => {
    const gDateStr = g.date_played || g.date;
    if (!gDateStr) return false;
    return (gDateStr || '').split('T')[0].split(' ')[0] === dateStr;
  });

  await runTransaction(db, async (transaction) => {
    const leagueSnap = await transaction.get(leagueRef);
    const teamSnap = await transaction.get(teamRef);

    if (!leagueSnap.exists() || !teamSnap.exists()) {
      throw new Error("League or team not found.");
    }

    const teamData = teamSnap.data();
    const ownedPlayers = (teamData.players || []).map(p => String(typeof p === 'object' && p !== null ? (p.id || p.player_id || p) : p));

    // Validate that all players in activeLineup and bench are owned by this team
    const newActiveIds = Object.values(activeLineup).filter(Boolean).map(String);
    const newBenchIds = bench.filter(Boolean).map(String);

    for (const pId of [...newActiveIds, ...newBenchIds]) {
      if (!ownedPlayers.includes(pId)) {
        throw new Error(`Player ${pId} is not on your master franchise roster.`);
      }
    }

    const seasonId = leagueSnap.data().season_id || "1";
    // Load all owned player documents to check positions & team IDs
    const playerSnaps = await Promise.all(
      ownedPlayers.map(pId => transaction.get(doc(db, "pwhl_players", `${seasonId}_${pId}`)))
    );

    const playersInfo = {};
    ownedPlayers.forEach((pId, idx) => {
      const pSnap = playerSnaps[idx];
      let pos = 'F';
      let teamId = '';
      let name = pId;
      if (pSnap && pSnap.exists()) {
        const pData = pSnap.data();
        pos = normalizePosition(pData.position);
        teamId = String(pData.current_team_id || pData.team_id || '');
        name = pData.name || `${pData.first_name || ''} ${pData.last_name || ''}`.trim() || pId;
      } else {
        const numId = parseInt(String(pId).replace(/^\D+/g, ''), 10);
        if (!isNaN(numId)) {
          if (numId >= 12 && numId <= 14) pos = "G";
          else if (numId >= 8 && numId <= 11) pos = "D";
        }
      }
      playersInfo[String(pId)] = { pos, teamId, name };
    });

    // Validate active lineup limits
    const rosterSettings = leagueSnap.data().rosterSettings || { bench: 4, forwards: { starters: 6 }, defense: { starters: 4 }, goalies: { starters: 1 } };
    const fLimit = rosterSettings.forwards?.starters ?? 6;
    const dLimit = rosterSettings.defense?.starters ?? 4;
    const gLimit = rosterSettings.goalies?.starters ?? 1;

    let fCount = 0, dCount = 0, gCount = 0;
    for (const [slot, pId] of Object.entries(activeLineup)) {
      if (!pId) continue;
      const info = playersInfo[String(pId)];
      if (!info) continue;
      if (slot.startsWith('F')) fCount++;
      else if (slot.startsWith('D')) dCount++;
      else if (slot.startsWith('G')) gCount++;

      // Verify player fits the slot position
      if (slot.startsWith('F') && info.pos !== 'F') throw new Error(`Cannot place non-Forward ${info.name} in slot ${slot}.`);
      if (slot.startsWith('D') && info.pos !== 'D') throw new Error(`Cannot place non-Defenseman ${info.name} in slot ${slot}.`);
      if (slot.startsWith('G') && info.pos !== 'G') throw new Error(`Cannot place non-Goalie ${info.name} in slot ${slot}.`);
    }

    if (fCount > fLimit) throw new Error(`Forwards limit exceeded. Max active forwards: ${fLimit}.`);
    if (dCount > dLimit) throw new Error(`Defensemen limit exceeded. Max active defensemen: ${dLimit}.`);
    if (gCount > gLimit) throw new Error(`Goalies limit exceeded. Max active goalies: ${gLimit}.`);

    // Fetch existing lineup
    const dailyLineupSnap = await transaction.get(dailyLineupRef);
    let existingActive = {};
    let existingBench = [];

    if (dailyLineupSnap.exists()) {
      const dData = dailyLineupSnap.data();
      existingActive = dData.activeLineup || {};
      existingBench = dData.bench || [];
    } else {
      // Fallback: build default lineup
      let fc = 0, dc = 0, gc = 0;
      const activeIds = (teamData.activePlayers || []).map(String);
      const benchIds = (teamData.benchPlayers || []).map(String);

      activeIds.forEach(pId => {
        const info = playersInfo[String(pId)];
        if (!info) return;
        if (info.pos === 'F' && fc < fLimit) { fc++; existingActive[`F${fc}`] = pId; }
        else if (info.pos === 'D' && dc < dLimit) { dc++; existingActive[`D${dc}`] = pId; }
        else if (info.pos === 'G' && gc < gLimit) { gc++; existingActive[`G${gc}`] = pId; }
        else { existingBench.push(pId); }
      });
      benchIds.forEach(pId => {
        existingBench.push(pId);
      });
    }

    // Detect moved players
    const movedPlayerIds = new Set();
    const allPlayerIds = new Set([...ownedPlayers]);

    allPlayerIds.forEach(pId => {
      let currentSlot = 'none';
      if (existingBench.includes(pId)) {
        currentSlot = 'bench';
      } else {
        const slotKey = Object.keys(existingActive).find(k => existingActive[k] === pId);
        if (slotKey) currentSlot = slotKey;
      }

      let newSlot = 'none';
      if (newBenchIds.includes(pId)) {
        newSlot = 'bench';
      } else {
        const slotKey = Object.keys(activeLineup).find(k => activeLineup[k] === pId);
        if (slotKey) newSlot = slotKey;
      }

      if (currentSlot !== newSlot) {
        movedPlayerIds.add(pId);
      }
    });

    // Enforce lock checking for current day writes
    if (dateStr === simDateStr && movedPlayerIds.size > 0) {
      for (const pId of movedPlayerIds) {
        const info = playersInfo[pId];
        if (!info) continue;

        // Find game for player's team today
        const playerGame = dailyGames.find(g => {
          return String(g.home_team) === info.teamId || String(g.visiting_team) === info.teamId;
        });

        if (playerGame) {
          const gameStart = parseDateSafe(playerGame.GameDateISO8601 || playerGame.date_time_played || playerGame.date_played || playerGame.date);
          if (simDateObj >= gameStart) {
            throw new Error(`Cannot swap ${info.name}. Their game has already started.`);
          }
        }
      }
    }

    // If validation passes, write the lineup
    transaction.set(dailyLineupRef, {
      date: dateStr,
      activeLineup,
      bench: newBenchIds,
      source: "user"
    });
  });
  track('lineup_change', { league_id: leagueId, lineup_date: dateStr });
}

/**
 * Fetches a team's lineup for a given day, falling back to default if document not found.
 */
export async function getDailyLineup(leagueId, teamId, dateStr) {
  const teamRef = doc(db, `fantasy_leagues/${leagueId}/teams`, teamId);
  const dailyLineupRef = doc(db, `fantasy_leagues/${leagueId}/teams/${teamId}/daily_lineups`, dateStr);

  const teamSnap = await getDoc(teamRef);
  if (!teamSnap.exists()) {
    throw new Error("Team not found.");
  }
  const teamData = teamSnap.data();

  const dailyLineupSnap = await getDoc(dailyLineupRef);
  if (dailyLineupSnap.exists()) {
    const data = dailyLineupSnap.data();
    const activeLineup = data.activeLineup || {};
    const bench = data.bench || [];

    // Load league to get seasonId
    const leagueRef = doc(db, "fantasy_leagues", leagueId);
    let seasonId = "1";
    try {
      const leagueSnap = await getDoc(leagueRef);
      if (leagueSnap.exists()) {
        seasonId = leagueSnap.data().season_id || "1";
      }
    } catch (err) {
      console.warn("[getDailyLineup] Failed to fetch league details, defaulting to season 1:", err);
    }

    // Fetch player positions in parallel with try-catch blocks to prevent permission denied crashes
    const activeEntries = Object.entries(activeLineup).filter(([_, pId]) => !!pId);
    const playerPositions = {};
    
    await Promise.all(
      activeEntries.map(async ([_, pId]) => {
        let pos = 'F';
        try {
          const pSnap = await getDoc(doc(db, "pwhl_players", `${seasonId}_${pId}`));
          if (pSnap.exists()) {
            pos = normalizePosition(pSnap.data().position);
          } else {
            const numId = parseInt(String(pId).replace(/^\D+/g, ''), 10);
            if (!isNaN(numId)) {
              if (numId >= 12 && numId <= 14) pos = "G";
              else if (numId >= 8 && numId <= 11) pos = "D";
            }
          }
        } catch (err) {
          console.warn(`[getDailyLineup] Failed to fetch player ${pId} details, falling back:`, err);
          const numId = parseInt(String(pId).replace(/^\D+/g, ''), 10);
          if (!isNaN(numId)) {
            if (numId >= 12 && numId <= 14) pos = "G";
            else if (numId >= 8 && numId <= 11) pos = "D";
          }
        }
        playerPositions[String(pId)] = pos;
      })
    );

    let needsUpdate = false;
    const cleanedActive = {};
    const cleanedBench = [...bench];

    for (const [slot, pId] of Object.entries(activeLineup)) {
      if (!pId) continue;
      const pos = playerPositions[String(pId)] || 'F';

      const isEligible = (slot.startsWith('F') && pos === 'F') ||
                         (slot.startsWith('D') && pos === 'D') ||
                         (slot.startsWith('G') && pos === 'G');

      if (isEligible) {
        cleanedActive[slot] = pId;
      } else {
        needsUpdate = true;
        if (!cleanedBench.includes(String(pId))) {
          cleanedBench.push(String(pId));
        }
      }
    }

    if (needsUpdate) {
      console.log(`[Roster Migration] Stale lineup detected for team ${teamId} on ${dateStr}. Moving ineligible players to bench.`);
      try {
        await setDoc(dailyLineupRef, {
          activeLineup: cleanedActive,
          bench: cleanedBench
        }, { merge: true });
      } catch (err) {
        console.warn("Failed to auto-update daily lineup:", err);
      }
      return {
        date: dateStr,
        activeLineup: cleanedActive,
        bench: cleanedBench
      };
    }

    return {
      date: dateStr,
      activeLineup,
      bench
    };
  }

  // Fallback: build default lineup
  const leagueRef = doc(db, "fantasy_leagues", leagueId);
  const leagueSnap = await getDoc(leagueRef);
  const rosterSettings = leagueSnap.exists() ? (leagueSnap.data().rosterSettings || {}) : {};
  const fLimit = rosterSettings.forwards?.starters ?? 6;
  const dLimit = rosterSettings.defense?.starters ?? 4;
  const gLimit = rosterSettings.goalies?.starters ?? 1;

  const activeIds = (teamData.activePlayers || []).map(String);
  const benchIds = (teamData.benchPlayers || []).map(String);

  const seasonId = leagueSnap.exists() ? (leagueSnap.data().season_id || "1") : "1";
  // Fetch all owned player positions to build mapping
  const ownedPlayers = (teamData.players || []).map(p => String(typeof p === 'object' && p !== null ? (p.id || p.player_id || p) : p));
  const playersInfo = {};
  for (const pId of ownedPlayers) {
    const pSnap = await getDoc(doc(db, "pwhl_players", `${seasonId}_${pId}`));
    let pos = 'F';
    if (pSnap.exists()) {
      pos = normalizePosition(pSnap.data().position);
    } else {
      const numId = parseInt(String(pId).replace(/^\D+/g, ''), 10);
      if (!isNaN(numId)) {
        if (numId >= 12 && numId <= 14) pos = "G";
        else if (numId >= 8 && numId <= 11) pos = "D";
      }
    }
    playersInfo[String(pId)] = pos;
  }

  const activeLineup = {};
  const bench = [];
  let fc = 0, dc = 0, gc = 0;

  activeIds.forEach(pId => {
    const pos = playersInfo[String(pId)] || 'F';
    if (pos === 'F' && fc < fLimit) { fc++; activeLineup[`F${fc}`] = pId; }
    else if (pos === 'D' && dc < dLimit) { dc++; activeLineup[`D${dc}`] = pId; }
    else if (pos === 'G' && gc < gLimit) { gc++; activeLineup[`G${gc}`] = pId; }
    else { bench.push(pId); }
  });

  benchIds.forEach(pId => {
    bench.push(pId);
  });

  return {
    date: dateStr,
    activeLineup,
    bench
  };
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
