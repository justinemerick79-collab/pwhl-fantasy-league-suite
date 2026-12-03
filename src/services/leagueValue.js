/**
 * Value over replacement (VORP) for one league (CEO, 2026-12-02).
 *
 * The replacement player at a position is the best one nobody in this league would roster: the league drafts
 * teams × (starters + a share of the bench) at each position, the bench shared in proportion to the starters.
 * With 8 teams and 6 F / 4 D / 1 G starters + 4 bench, that is 65 forwards, 44 defenders and 11 goalies,
 * so replacement is the 66th forward, the 45th defender and the 12th goalie. VORP = points − that player's points.
 * Points are the league's own scoring of the projection, so the value follows each league's settings.
 *
 * The projection engine still stores a fixed-size `vorpScore`/`overallRank` (Data Hub); managers' screens use this.
 */

const DEFAULT_ROSTER = { forwards: { starters: 6 }, defense: { starters: 4 }, goalies: { starters: 1 }, bench: 4 };

/** Players each position needs league-wide: { F, D, G }. */
export function rosteredCounts(league, teamCount) {
  const rs = league?.rosterSettings || DEFAULT_ROSTER;
  const starters = {
    F: rs.forwards?.starters ?? 6,
    D: rs.defense?.starters ?? 4,
    G: rs.goalies?.starters ?? 1,
  };
  const bench = rs.bench ?? 4;
  const total = starters.F + starters.D + starters.G;
  const teams = Math.max(1, Number(teamCount) || Number(league?.maxTeams) || 8);
  const out = {};
  for (const pos of ['F', 'D', 'G']) out[pos] = Math.round(teams * (starters[pos] + (total ? (bench * starters[pos]) / total : 0)));
  return out;
}

/**
 * @param {{id: string, pos: 'F'|'D'|'G', points: number}[]} entries every player who can be drafted
 * @param {object} league the league doc (rosterSettings, maxTeams)
 * @param {number} [teamCount] teams in the league (else league.maxTeams)
 * @returns {Map<string, {points: number, vorp: number, rank: number, replacement: number}>}
 */
export function leagueValues(entries, league, teamCount) {
  const counts = rosteredCounts(league, teamCount);
  const byPos = { F: [], D: [], G: [] };
  for (const e of entries) if (byPos[e.pos]) byPos[e.pos].push(e);
  const replacement = {};
  for (const pos of Object.keys(byPos)) {
    const list = byPos[pos].sort((a, b) => b.points - a.points);
    replacement[pos] = list.length ? (list[Math.min(counts[pos], list.length - 1)]?.points || 0) : 0;
  }
  const valued = entries
    .filter(e => byPos[e.pos])
    .map(e => ({ ...e, vorp: Math.round((e.points - replacement[e.pos]) * 10) / 10 }))
    .sort((a, b) => b.vorp - a.vorp || b.points - a.points || String(a.id).localeCompare(String(b.id)));
  const out = new Map();
  valued.forEach((e, i) => out.set(String(e.id), { points: e.points, vorp: e.vorp, rank: i + 1, replacement: replacement[e.pos] }));
  return out;
}
