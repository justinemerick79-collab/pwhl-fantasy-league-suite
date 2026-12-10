// Display helpers for the Roster screen (kept in a .js file so Fast Refresh stays happy).

/** True when a feed date value carries a time of day (not a bare 'YYYY-MM-DD'). */
function hasTime(value) {
  const s = String(value || '');
  return s.includes('T') || (s.includes(' ') && /\d:\d/.test(s));
}

/** Start time of a PWHL game as "7:00 PM", or '' when the feed gives only a date. */
export function gameTimeText(game) {
  if (!game) return '';
  const raw = [game.GameDateISO8601, game.date_time_played, game.date_played, game.date].find(hasTime);
  if (!raw) return '';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

/** "vs BOS 7:00 PM" / "@ BOS 7:00 PM" for a player of team `teamId` in `game`. */
export function gameLineText(game, teamId, pwhlTeams = {}) {
  if (!game) return '';
  const isHome = String(game.home_team) === String(teamId);
  const oppId = isHome ? game.visiting_team : game.home_team;
  const oppCode = pwhlTeams[String(oppId)]?.code
    || (isHome ? game.visiting_team_code : game.home_team_code)
    || oppId;
  const time = gameTimeText(game);
  return `${isHome ? 'vs' : '@'} ${oppCode}${time ? ` ${time}` : ''}`;
}

// The day's stat line is services/scoring.js#scoringStatLine (only the stats the league scores).
