// Display helpers for the Matchup screen (kept in a .js file so Fast Refresh stays happy).

/** Fantasy points, 1 decimal ("12.0"). A missing value counts as 0. */
export function formatPoints(value) {
  // True minus sign for negative points (design tokens, Numbers).
  return Number(value ?? 0).toFixed(1).replace('-', '\u2212');
}

/** W-L-T record of a fantasy team doc ("5-2-1"). */
export function formatRecord(team) {
  if (!team) return '0-0-0';
  return `${team.wins || 0}-${team.losses || 0}-${team.ties || 0}`;
}

/** A 6-digit invite code shows as "123 456"; an old letter code shows as stored. */
export function formatInviteCode(code) {
  const s = String(code || '');
  return /^\d{6}$/.test(s) ? `${s.slice(0, 3)} ${s.slice(3)}` : s;
}

/** "Sat, Dec 6" in the reader's locale. */
export function formatShortDate(date) {
  if (!date) return '';
  return new Date(date).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
}

/** "7:00 PM" in the reader's locale. */
export function formatTime(date) {
  if (!date) return '';
  return new Date(date).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

/** One player's stat line for the day: "1G · 2A · 3SOG" (skater) or "58:12 TOI · W · 30 SV · 2 GA" (goalie). */
export function getActiveStatsText(player, stats) {
  if (!stats) return '';
  const isGoalie = player.position === 'G' || player.pos === 'G';

  if (isGoalie) {
    const parts = [];
    if (stats.timeOnIce !== undefined) {
      const m = Math.floor(stats.timeOnIce / 60);
      const s = stats.timeOnIce % 60;
      parts.push(`${m}:${String(s).padStart(2, '0')} TOI`);
    }
    if (stats.wins > 0) parts.push('W');
    else if (stats.losses > 0) parts.push('L');
    else if (stats.overtimeLosses > 0) parts.push('OTL');

    if (stats.saves !== undefined) parts.push(`${stats.saves} SV`);
    if (stats.goalsAgainst !== undefined) parts.push(`${stats.goalsAgainst} GA`);
    if (stats.shutouts > 0) parts.push('SO');
    return parts.join(' · ');
  }
  const parts = [];
  if (stats.goals > 0) parts.push(`${stats.goals}G`);
  if (stats.assists > 0) parts.push(`${stats.assists}A`);
  if (stats.shotsOnGoal > 0) parts.push(`${stats.shotsOnGoal}SOG`);
  if (stats.hits > 0) parts.push(`${stats.hits}HIT`);
  if (stats.blockedShots > 0) parts.push(`${stats.blockedShots}BLK`);
  return parts.join(' · ');
}
