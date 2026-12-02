// League lifecycle, one rule for every screen.
//
// status: 'pending' (created, filling, draft not started) → 'drafting' (initializeDraft)
//         → 'active' (draft completed; set by the client or server last pick)
// Simulation leagues are created as 'active_full'.
// Legacy (2026-05): 'active_not_full' (pre-draft) and 'active_full' (league full). 'active_full' counts as
// in season here because every server job (waivers, live scoring, settlement) already treats it that way.
//
// Screens used to guess "pre-draft" from `members.length < maxTeams || !draftDate`, which
// kept a drafted league locked forever when it had no draftDate. Use the status instead.

const IN_SEASON = new Set(['active', 'active_full']);

/** True once the league's draft has completed (rosters exist, adds/lineups/matchups apply). */
export function isLeagueInSeason(league) {
  return !!league && IN_SEASON.has(league.status);
}

/** True before the draft has completed: filling, waiting for a draft time, or drafting. */
export function isLeaguePreDraft(league) {
  return !!league && !IN_SEASON.has(league.status);
}

/** Member uids, falling back to the legacy `userIds` field. Never throws. */
export function leagueMemberIds(league) {
  return league?.members ?? league?.userIds ?? [];
}
