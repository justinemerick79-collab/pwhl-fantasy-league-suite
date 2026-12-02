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

const signed = (n) => (n > 0 ? `+${n}` : String(n).replace('-', '\u2212'));

/**
 * A player's stat line for one day, from a daily_game_stats entry.
 * Skater: "1G · 2A · +1 · 3SOG". Goalie: "W · 30 SV · 2 GA". '' when there is nothing to show.
 */
export function dayStatLine(pos, stats) {
  if (!stats) return '';
  const parts = [];
  if (pos === 'G') {
    if (stats.wins > 0) parts.push('W');
    else if (stats.overtimeLosses > 0) parts.push('OTL');
    else if (stats.losses > 0) parts.push('L');
    if (stats.saves !== undefined) parts.push(`${stats.saves} SV`);
    if (stats.goalsAgainst !== undefined) parts.push(`${stats.goalsAgainst} GA`);
    if (stats.shutouts > 0) parts.push('SO');
    return parts.join(' · ');
  }
  if (stats.goals > 0) parts.push(`${stats.goals}G`);
  if (stats.assists > 0) parts.push(`${stats.assists}A`);
  if (stats.plusMinus) parts.push(signed(stats.plusMinus));
  if (stats.sog > 0) parts.push(`${stats.sog}SOG`);
  if (stats.hits > 0) parts.push(`${stats.hits}HIT`);
  if (stats.blocks > 0) parts.push(`${stats.blocks}BLK`);
  return parts.join(' · ');
}
