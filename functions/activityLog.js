/**
 * League activity log: fantasy_leagues/{id}/activity/{autoId}, one doc per completed roster move.
 * Written only here, inside the transaction that changes the rosters, so a log entry exists exactly when
 * the move happened. Read by League → Activity (src/components/league/ActivityView.jsx).
 *
 *   type   'add' | 'drop' | 'add_drop' | 'waiver' | 'trade'
 *   at     the league's "now" (simulation-aware) when the move took effect
 *   teams  [{ teamId, added: [pid], dropped: [pid], sent: [pid] }]   (sent: traded away; trades only)
 *
 * Draft picks are not logged here; League → Draft recap reads draft/state.
 */
const { Timestamp, FieldValue } = require("firebase-admin/firestore");

const ids = (list) => (list || []).filter(id => id !== undefined && id !== null && id !== "").map(String);

function teamEntry({ teamId, added, dropped, sent }) {
  const entry = { teamId: String(teamId), added: ids(added), dropped: ids(dropped) };
  if (sent) entry.sent = ids(sent);
  return entry;
}

/**
 * Queue one activity entry in a transaction (or batch).
 * @param {FirebaseFirestore.Transaction} tx
 * @param {FirebaseFirestore.DocumentReference} leagueRef
 * @param {{ type: string, atMs: number, teams: object[] }} entry
 */
function logActivity(tx, leagueRef, { type, atMs, teams }) {
  tx.set(leagueRef.collection("activity").doc(), {
    type,
    at: Timestamp.fromMillis(atMs),
    teams: teams.map(teamEntry),
    teamIds: teams.map(t => String(t.teamId)),
    createdAt: FieldValue.serverTimestamp(),
  });
}

/** 'add' | 'drop' | 'add_drop' for a free-agent move. */
function addDropType(addId, dropId) {
  if (addId && dropId) return "add_drop";
  return addId ? "add" : "drop";
}

module.exports = { logActivity, addDropType };
