// Teams a member chose to hide on their own screens (issue #130). Stored in
// fantasy_leagues/{leagueId}/hidden_teams/{uid} { teamIds, updatedAt } — the member's own doc (firestore.rules).
// A hidden team shows as "Team N" (its place among the league's teams, ordered by id — the same rule the server
// uses for a reset name) with initials and no owner name, for this member only. Ids, owners and rosters are unchanged.
import { doc, setDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '../firebase';

export const MAX_HIDDEN_TEAMS = 20; // firestore.rules

/** The teams as this member sees them. Keeps `undefined` / `null` (still loading) as it is. */
export function maskTeams(teams, hiddenIds) {
  if (!Array.isArray(teams) || !hiddenIds?.length) return teams;
  const hidden = new Set(hiddenIds);
  const order = teams.map(t => t.id).sort();
  return teams.map(t => (hidden.has(t.id)
    ? { ...t, teamName: `Team ${order.indexOf(t.id) + 1}`, ownerFirstName: null, ownerLastName: null, logo: null, avatar: null, hiddenByMe: true }
    : t));
}

/** Hide or show one team for this member. */
export async function setTeamHidden(leagueId, uid, currentIds, teamId, hide) {
  const next = hide ? [...new Set([...currentIds, teamId])] : currentIds.filter(id => id !== teamId);
  if (next.length > MAX_HIDDEN_TEAMS) throw new Error(`You can hide up to ${MAX_HIDDEN_TEAMS} teams.`);
  await setDoc(doc(db, `fantasy_leagues/${leagueId}/hidden_teams`, uid), { teamIds: next, updatedAt: serverTimestamp() });
}
