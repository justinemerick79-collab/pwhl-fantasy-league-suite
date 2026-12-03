/**
 * Playing time: how many games a player is expected to play, apart from how well she plays.
 *
 * Industry projections (Marcel, ZiPS, Steamer) project a rate and playing time separately; a season
 * total is rate × games. This module holds the games half.
 *
 * Goalies — a depth chart per PWHL team. From past regular seasons we learn the average share of team
 * games played by each depth rank (starter, backup, third…). Each team's goalies are ordered by their
 * recent share of team games; each gets her rank's share, blended with her proportional share (a
 * tandem splits starts). A goalie with no team plays 0 games.
 *
 * Pure: arrays in, numbers out. Used by engine.js.
 */
const ZERO_TEAMS = new Set(["", "FA", "null", "undefined"]);
const hasTeam = (teamId) => teamId != null && !ZERO_TEAMS.has(String(teamId));
const labelYear = (label) => Number(String(label).slice(0, 4));

const GOALIE_DEFAULTS = {
  RANK_SHARES: [0.72, 0.3, 0.04, 0.01], // used only when the history has no team-seasons
  RANK_WEIGHT: 0.5,      // depth-chart share vs proportional share (best on the 2024-25 and 2025-26 backtests)
  STRENGTH_FLOOR: 0.02,  // a goalie with no PWHL games: about half a game's share
  RECENT: 3,             // past regular seasons that count
  DECAY: 0.65,
};

/** Regular-season games each PWHL team played: label → teamId → games (the most any of its players played). */
function teamGamesByLabel(lines) {
  const out = new Map();
  for (const l of lines) {
    if (l.type !== "regular" || !hasTeam(l.teamId) || !(l.gp > 0)) continue;
    if (!out.has(l.label)) out.set(l.label, new Map());
    const m = out.get(l.label);
    m.set(String(l.teamId), Math.max(m.get(String(l.teamId)) || 0, l.gp));
  }
  return out;
}

/** Share of her team's games each player played: pid → label → share (summed over teams if traded). */
function sharesByPlayer(lines, beforeLabel, teamGames = teamGamesByLabel(lines)) {
  const out = new Map();
  for (const l of lines) {
    if (l.type !== "regular" || l.label >= beforeLabel || !(l.gp > 0)) continue;
    const tg = teamGames.get(l.label)?.get(String(l.teamId)) || Math.max(...(teamGames.get(l.label)?.values() || [l.gp]));
    if (!out.has(l.playerId)) out.set(l.playerId, new Map());
    const m = out.get(l.playerId);
    m.set(l.label, Math.min(1, (m.get(l.label) || 0) + l.gp / tg));
  }
  return out;
}

/** Average share of team games by goalie depth rank, from past regular seasons. */
function learnGoalieDepth(lines, beforeLabel) {
  const teamGames = teamGamesByLabel(lines);
  const byTeamSeason = new Map();
  for (const l of lines) {
    if (l.type !== "regular" || l.position !== "G" || l.label >= beforeLabel || !hasTeam(l.teamId) || !(l.gp > 0)) continue;
    const key = `${l.label}|${l.teamId}`;
    if (!byTeamSeason.has(key)) byTeamSeason.set(key, []);
    byTeamSeason.get(key).push(l.gp / (teamGames.get(l.label)?.get(String(l.teamId)) || l.gp));
  }
  const sums = [], counts = [];
  for (const shares of byTeamSeason.values()) {
    shares.sort((a, b) => b - a);
    for (let k = 0; k < GOALIE_DEFAULTS.RANK_SHARES.length; k++) {
      sums[k] = (sums[k] || 0) + (shares[k] || 0);
      counts[k] = (counts[k] || 0) + 1;
    }
  }
  const n = byTeamSeason.size;
  const shares = n ? sums.map((s, k) => Math.round((s / counts[k]) * 1e4) / 1e4) : GOALIE_DEFAULTS.RANK_SHARES.slice();
  return { shares, n };
}

/** Recent share of team games, weighted DECAY^lag over the league's last RECENT regular seasons (0 when absent). */
function recentShare(byLabel, recentLabels, targetLabel, decay) {
  let num = 0, den = 0;
  for (const label of recentLabels) {
    const w = Math.pow(decay, Math.max(0, labelYear(targetLabel) - labelYear(label) - 1));
    num += w * (byLabel?.get(label) || 0);
    den += w;
  }
  return den ? num / den : 0;
}

/**
 * Expected games for each goalie in the pool.
 * @param {{ goalies: {playerId, teamId}[], lines: object[], targetLabel: string, depth: {shares:number[]},
 *           teamGames: number, constants?: object }} input
 * @returns {Map<string, {games: number, share: number, depthRank: number|null, recentShare: number}>}
 */
function goalieGames({ goalies, lines, targetLabel, depth, teamGames, constants = {} }) {
  const C = { ...GOALIE_DEFAULTS, ...constants };
  const recentLabels = [...new Set(lines.filter(l => l.type === "regular" && l.label < targetLabel).map(l => l.label))].sort().slice(-C.RECENT);
  const shares = sharesByPlayer(lines, targetLabel);
  const rankShares = depth?.shares?.length ? depth.shares : C.RANK_SHARES;
  const out = new Map();

  const byTeam = new Map();
  for (const g of goalies) {
    const recent = recentShare(shares.get(g.playerId), recentLabels, targetLabel, C.DECAY);
    if (!hasTeam(g.teamId)) { out.set(g.playerId, { games: 0, share: 0, depthRank: null, recentShare: recent }); continue; }
    const key = String(g.teamId);
    if (!byTeam.has(key)) byTeam.set(key, []);
    byTeam.get(key).push({ id: g.playerId, strength: Math.max(recent, C.STRENGTH_FLOOR), recent });
  }

  for (const team of byTeam.values()) {
    team.sort((a, b) => b.strength - a.strength || a.id.localeCompare(b.id));
    const rs = team.map((_, k) => rankShares[k] ?? 0);
    const total = rs.reduce((s, x) => s + x, 0);
    const sumStrength = team.reduce((s, g) => s + g.strength, 0);
    // Tied goalies (e.g. three with no PWHL games) share the average of the ranks they occupy.
    for (let k = 0; k < team.length;) {
      let j = k;
      while (j + 1 < team.length && Math.abs(team[j + 1].strength - team[k].strength) < 1e-9) j++;
      const avg = rs.slice(k, j + 1).reduce((s, x) => s + x, 0) / (j - k + 1);
      for (let m = k; m <= j; m++) {
        const g = team[m];
        const share = C.RANK_WEIGHT * avg + (1 - C.RANK_WEIGHT) * (g.strength / sumStrength) * total;
        out.set(g.id, { games: Math.min(teamGames, share * teamGames), share, depthRank: k + 1, recentShare: g.recent });
      }
      k = j + 1;
    }
  }
  return out;
}

module.exports = { goalieGames, learnGoalieDepth, teamGamesByLabel, sharesByPlayer, recentShare, hasTeam, GOALIE_DEFAULTS };
