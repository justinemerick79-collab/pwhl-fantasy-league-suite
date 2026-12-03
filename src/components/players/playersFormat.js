// Display helpers for the Players screen (kept in a .js file so Fast Refresh stays happy).

// Availability filter values are the ones the filter has always compared against.
export const AVAILABILITY_OPTIONS = [
  { value: 'all', label: 'All' },
  { value: 'available', label: 'Available' },
  { value: 'rostered', label: 'Taken' },
  { value: 'mine', label: 'Mine' },
];

/** "2026-27" from a season doc's name ("2026-27 Regular Season"); else its name; '' when there is no season. */
export function seasonYears(season) {
  if (!season) return '';
  const name = String(season.season_name || '');
  return name.match(/\d{4}-\d{2}/)?.[0] || name || `Season ${season.season_id}`;
}

const MINUS = '−';

/** A number with a true minus sign: -3 → "−3". */
export function num(n) {
  return String(n).replace('-', MINUS);
}

/** Signed number: 2 → "+2", -1 → "−1", 0 → "0". */
export function signed(n) {
  const v = Number(n) || 0;
  return v > 0 ? `+${v}` : num(v);
}

/** Fantasy points, one decimal, true minus. */
export function pts(n) {
  return num((Number(n) || 0).toFixed(1));
}

/** Draft/projection rank, or a dash when there is none (999 = unranked). */
export function rank(n) {
  return n && n !== 999 ? String(n) : '—';
}

/** Short stat line for the phone row: skaters "5G · 8A", goalies "9W · 2SO". */
export function keyStat(player) {
  if (player.pos === 'G') return `${player.g_w}W · ${player.blk_so}SO`;
  return `${player.g_w}G · ${player.a_otl}A`;
}

const SKATER_COLUMNS = [
  { key: 'gp', label: 'GP', title: 'Games played' },
  { key: 'g_w', label: 'G', title: 'Goals' },
  { key: 'a_otl', label: 'A', title: 'Assists' },
  { key: 'pm_ga', label: '+/-', title: 'Plus-minus', format: (v) => signed(v) },
  { key: 'sog_sv', label: 'SOG', title: 'Shots on goal' },
  { key: 'blk_so', label: 'BLK', title: 'Blocked shots' },
  { key: 'hits', label: 'HIT', title: 'Hits' },
];

const GOALIE_COLUMNS = [
  { key: 'gp', label: 'GP', title: 'Games played' },
  { key: 'g_w', label: 'W', title: 'Wins' },
  { key: 'a_otl', label: 'OTL', title: 'Overtime losses' },
  { key: 'pm_ga', label: 'GA', title: 'Goals against' },
  { key: 'sog_sv', label: 'SV', title: 'Saves' },
  { key: 'blk_so', label: 'SO', title: 'Shutouts' },
];

const MIXED_COLUMNS = [
  { key: 'gp', label: 'GP', title: 'Games played' },
];

const RANK_COLUMN = { key: 'overallRank', label: 'Rank', title: 'Rank by value over replacement in this league', format: (v) => rank(v) };
const POINTS_COLUMN = { key: 'points', label: 'PTS', title: 'Points', format: (v) => pts(v) };
// Points a game: compares a projection with a past season fairly when the games differ.
const PER_GAME_COLUMN = { key: 'ppg', label: 'PTS/G', title: 'Points a game', format: (v) => (Number(v) || 0).toFixed(2).replace('-', MINUS) };
const VORP_COLUMN = {
  key: 'vorp', label: 'VORP', title: 'Points above the best player nobody in this league would roster',
  format: (v) => (v == null ? '—' : signed(Number(v).toFixed(1))),
};

/**
 * StatTable columns for a position filter (PL-13): skaters (all, F, D) get skater stats, goalies get goalie
 * stats, a mixed list gets GP + PTS/G + PTS only. Projections add the league rank (the default sort there) and VORP.
 */
export function columnsFor(filterPosition, statViewMode) {
  let base = MIXED_COLUMNS;
  if (filterPosition === 'G') base = GOALIE_COLUMNS;
  else if (filterPosition === 'F' || filterPosition === 'D' || filterPosition === 'skaters') base = SKATER_COLUMNS;
  const lead = statViewMode === 'projections' ? [RANK_COLUMN] : [];
  const tail = statViewMode === 'projections' ? [VORP_COLUMN] : [];
  return [...lead, ...base, PER_GAME_COLUMN, POINTS_COLUMN, ...tail];
}
