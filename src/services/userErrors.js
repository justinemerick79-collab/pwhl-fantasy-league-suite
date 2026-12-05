// Turn a server/service error into short text a manager can act on (minimal-copy rule: ≤ 12 words,
// no ids, no Firebase codes). Known reasons get their own line; anything else gets `fallback`.
// The raw error should still go to console.error at the call site.

const RULES = [
  [/on waivers/i, 'On waivers. Submit a claim instead.'],
  [/already owned by another team/i, 'Already on another team.'],
  [/roster is full|max roster size/i, 'Roster full. Choose a player to drop.'],
  [/undroppable/i, "This player can't be dropped."],
  [/already cast a veto/i, 'You already vetoed this trade.'],
  [/veto a trade involving your own team/i, "You can't veto your own trade."],
  [/only trades currently under review/i, 'This trade is no longer in review.'],
  [/not in a pending state/i, 'This trade is no longer open.'],
  [/not on (your|the right) roster/i, 'A player has moved. Refresh and try again.'],
  [/not your turn to pick/i, 'Not your pick.'],
  [/already selected in this draft/i, 'Already drafted.'],
  [/roster limit exceeded for position/i, 'That position is full.'],
  [/helps fill your remaining starter/i, 'Draft a position you still need.'],
  [/clock has not run out/i, 'Wait for the clock to run out.'],
  [/draft is not active/i, 'The draft is not running.'],
  [/league full/i, 'This league is full.'],
  // Owner names (functions/teamNames.js#cleanOwnerName)
  [/enter your real first and last name/i, 'Enter your real first and last name.'],
  [/enter a first name/i, 'Enter a first name.'],
  [/enter a last name/i, 'Enter a last name.'],
  [/characters or fewer for the (first|last) name/i, 'Use 30 characters or fewer for each name.'],
  // League manager tools (functions/leagueManager.js)
  [/unschedule the draft to change teams/i, 'Unschedule the draft first.'],
  [/teams are locked once the draft starts/i, 'Teams are locked once the draft starts.'],
  [/remove a team first/i, 'Remove a team first.'],
  [/own team can't be removed/i, "You can't remove your own team."],
  [/playoffs are locked/i, 'Playoffs lock when the draft is done.'],
  // Lineup saves (functions/lineups.js)
  [/game has already started/i, 'Locked — that game has started.'],
  [/lineup for a past date/i, "Past days can't be changed."],
  [/master franchise roster/i, 'A player has moved. Refresh and try again.'],
  [/only forwards fit/i, 'Only forwards fit F slots.'],
  [/only defenders fit/i, 'Only defenders fit D slots.'],
  [/only goalies fit/i, 'Only goalies fit G slots.'],
  [/limit exceeded\. Max active/i, 'Too many starters at that position.'],
];

export function userErrorMessage(err, fallback) {
  const text = String(err?.message || err || '');
  for (const [pattern, message] of RULES) {
    if (pattern.test(text)) return message;
  }
  return fallback;
}
