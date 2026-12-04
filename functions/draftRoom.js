/**
 * Draft room helpers on the server (CEO, 2026-12-03).
 *
 * - removeDraftedFromQueues: when a pick lands (any path: a manager's pick, an auto-pick, a bot), the player
 *   leaves every team's queue (`fantasy_leagues/{id}/draft_queues/{uid}`). Called from onDraftWritten.
 * - startDueDraft (callable): any member may start the draft once its time has passed. Before this only the
 *   commissioner's browser could create `draft/state` (firestore.rules), so a draft did not start while the
 *   commissioner was away from the room.
 */
const { HttpsError } = require("firebase-functions/v2/https");
const { FieldValue, Timestamp } = require("firebase-admin/firestore");

const fail = (code, message) => new HttpsError(code, message);
const IN_SEASON = new Set(["active", "active_full"]);

function pickedIds(draftData) {
  const ids = new Set();
  (draftData?.picks || []).forEach(p => {
    if (p.playerId != null) ids.add(String(p.playerId));
    if (p.player_id != null) ids.add(String(p.player_id));
  });
  return ids;
}

/** Removes players drafted between `before` and `after` from every queue in the league. Returns the count updated. */
async function removeDraftedFromQueues(leagueRef, before, after) {
  const was = pickedIds(before);
  const added = [...pickedIds(after)].filter(id => !was.has(id));
  if (added.length === 0) return 0;
  const queues = await leagueRef.collection("draft_queues").get();
  let updated = 0;
  await Promise.all(queues.docs.map(async d => {
    const list = (d.data().playerIds || []).map(String);
    if (!list.some(id => added.includes(id))) return;
    await d.ref.update({ playerIds: FieldValue.arrayRemove(...added), updatedAt: FieldValue.serverTimestamp() });
    updated++;
  }));
  return updated;
}

/**
 * Starts a league's draft once its time has passed. Any member may call it; it does nothing when the draft
 * already exists. The draft document has the same shape as leagueService.initializeDraft writes.
 * @param {object} deps { loadLeagueForMember, leagueNow }
 */
async function startDueDraft(db, auth, data, { loadLeagueForMember, leagueNow }) {
  const { ref: leagueRef, league } = await loadLeagueForMember(db, auth, data.leagueId);
  if (IN_SEASON.has(league.status)) return { started: false, reason: "drafted" };
  const draftMs = Date.parse(league.draftDate);
  if (Number.isNaN(draftMs)) throw fail("failed-precondition", "The draft has no start time.");
  const now = await leagueNow(db, league);
  if (now.getTime() < draftMs) throw fail("failed-precondition", "The draft has not started yet.");
  const order = league.draftOrder || league.members || league.userIds || [];
  if (order.length === 0) throw fail("failed-precondition", "No teams in the draft order.");

  const teams = await leagueRef.collection("teams").get();
  const botOwners = new Set();
  teams.forEach(t => { if (t.data().isBot) botOwners.add(t.data().ownerId); });

  const draftRef = leagueRef.collection("draft").doc("state");
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(draftRef);
    if (snap.exists) return { started: false, reason: "exists" };
    const activeRosters = {};
    const autoDraftUsers = {};
    order.forEach(uid => {
      activeRosters[uid] = [];
      if (botOwners.has(uid)) autoDraftUsers[uid] = true;
    });
    tx.set(draftRef, {
      status: "active",
      draftOrder: order,
      currentRound: 1,
      currentPickIndex: 0,
      currentTeamOnClock: order[0],
      pickDeadline: Timestamp.fromMillis(Date.now() + 60000),
      picks: [],
      activeRosters,
      autoDraftUsers,
      createdAt: FieldValue.serverTimestamp(),
    });
    tx.update(leagueRef, { status: "drafting" });
    return { started: true };
  });
}

module.exports = { removeDraftedFromQueues, startDueDraft, pickedIds };
