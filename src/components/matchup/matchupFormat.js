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

// A player's stat line for the day is services/scoring.js#scoringStatLine (only the stats the league scores).

/** "B. Beaulieu" from "Brooke Beaulieu" (phones, side-by-side lineups). One-word names stay as they are. */
export function shortName(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length < 2) return parts[0] || '';
  return `${parts[0].charAt(0)}. ${parts.slice(1).join(' ')}`;
}
