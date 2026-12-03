/**
 * Backtest scoreboard: how far a season's projections were from what happened.
 *
 * Pure: takes the projections and the PWHL lines, returns numbers. Used by
 * scripts/backtestProjections.js, which compares them with scoreboard-baseline.json. A change to the
 * projection model must not make any line of the scoreboard worse (CEO, 2026-12-02).
 *
 * Two pools are scored:
 *   - "roster": the season's player pool as stored (final rosters, for a past season);
 *   - "camp":   the same players placed on their training-camp (preseason) teams, as the pool looks
 *               before the opener. Players who were at camp but never played count with 0 games.
 * Fantasy points use the default scoring (engine.SCORING).
 */
const { SCORING } = require("./engine");

const fam = (pos) => (pos === "G" ? "G" : pos === "D" ? "D" : "F");

/** Fantasy points of a season line under the default scoring. */
function linePoints(l) {
  if (l.position === "G") {
    const m = SCORING.goalies;
    return l.wins * m.wins + l.otl * m.otl + l.ga * m.ga + l.saves * m.saves + l.shutouts * m.shutouts;
  }
  const m = SCORING.skaters;
  let f = l.g * m.goals + l.a * m.assists + l.plusMinus * m.plusMinus + l.ppp * m.ppp + l.shp * m.shp
    + l.sog * m.sog + l.hits * m.hits + l.blocks * m.blocks;
  if (l.position === "D") f += (l.g + l.a) * m.defensePoints;
  return f;
}

/** One regular-season line per player for a label (summed when a player has two). */
function actualLines(lines, label) {
  const out = new Map();
  for (const l of lines) {
    if (l.label !== label || l.type !== "regular") continue;
    const t = out.get(l.playerId);
    if (!t) { out.set(l.playerId, { ...l }); continue; }
    for (const k of Object.keys(l)) if (typeof l[k] === "number") t[k] = (t[k] || 0) + l[k];
  }
  return out;
}

function spearman(pairs) {
  const n = pairs.length;
  if (n < 3) return null;
  const rank = (xs) => {
    const order = xs.map((x, i) => [x, i]).sort((a, b) => a[0] - b[0]);
    const r = new Array(n);
    for (let k = 0; k < n;) { // average ranks for ties
      let j = k;
      while (j + 1 < n && order[j + 1][0] === order[k][0]) j++;
      for (let m = k; m <= j; m++) r[order[m][1]] = (k + j) / 2;
      k = j + 1;
    }
    return r;
  };
  const a = rank(pairs.map(p => p[0])), b = rank(pairs.map(p => p[1]));
  const ma = a.reduce((s, x) => s + x, 0) / n, mb = b.reduce((s, x) => s + x, 0) / n;
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < n; i++) { num += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; db += (b[i] - mb) ** 2; }
  return da && db ? num / Math.sqrt(da * db) : null;
}

const r3 = (x) => (x === null || !Number.isFinite(x) ? null : Math.round(x * 1000) / 1000);
const mean = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);

/**
 * @param {{ projections: object[], lines: object[], label: string, priorLabel?: string }} input
 * @returns {object} metrics; every value is a number rounded to 3 places (or null)
 */
function scoreSeason({ projections, lines, label, priorLabel }) {
  const actual = actualLines(lines, label);
  const prior = priorLabel ? actualLines(lines, priorLabel) : new Map();
  const rows = projections.map(p => {
    const a = actual.get(p.playerId);
    const gp = a?.gp || 0;
    return {
      p, fam: fam(p.position), a, gp,
      projGp: p.expectedGamesPlayed || 0, projTot: p.projectedFPP || 0,
      // The rate, apart from games (a player projected to 0 games still has a per-game projection).
      projRate: p.projectedFPPPerGame ?? (p.expectedGamesPlayed ? p.projectedFPP / p.expectedGamesPlayed : 0),
      actTot: a ? linePoints(a) : 0, actRate: gp ? linePoints(a) / gp : 0,
    };
  });

  // Skaters who played 10+ games: rate and season-total accuracy.
  const sk = rows.filter(r => r.fam !== "G" && r.gp >= 10);
  const w = sk.reduce((s, r) => s + r.gp, 0);
  // Top 30 forwards by the season before: projected minus actual points per game.
  const topF = sk.filter(r => r.fam === "F" && prior.get(r.p.playerId)?.gp >= 10)
    .sort((x, y) => linePoints(prior.get(y.p.playerId)) / prior.get(y.p.playerId).gp - linePoints(prior.get(x.p.playerId)) / prior.get(x.p.playerId).gp)
    .slice(0, 30);
  // Every skater in the pool (0 games and 0 points if she never played).
  const all = rows.filter(r => r.fam !== "G");
  const g = rows.filter(r => r.fam === "G");

  return {
    skaters: {
      n: sk.length,
      perGameMAE: r3(w ? sk.reduce((s, r) => s + Math.abs(r.projRate - r.actRate) * r.gp, 0) / w : null),
      perGameSpearman: r3(spearman(sk.map(r => [r.projRate, r.actRate]))),
      totalMAE: r3(mean(sk.map(r => Math.abs(r.projTot - r.actTot)))),
      totalRMSE: r3(Math.sqrt(mean(sk.map(r => (r.projTot - r.actTot) ** 2)))),
      totalSpearman: r3(spearman(sk.map(r => [r.projTot, r.actTot]))),
      top30ForwardBias: r3(mean(topF.map(r => r.projRate - r.actRate))),
    },
    pool: {
      n: all.length,
      gpMAE: r3(mean(all.map(r => Math.abs(r.projGp - r.gp)))),
      totalMAE: r3(mean(all.map(r => Math.abs(r.projTot - r.actTot)))),
      totalSpearman: r3(spearman(all.map(r => [r.projTot, r.actTot]))),
    },
    goalies: {
      n: g.length,
      gpMAE: r3(mean(g.map(r => Math.abs(r.projGp - r.gp)))),
      totalMAE: r3(mean(g.map(r => Math.abs(r.projTot - r.actTot)))),
      totalSpearman: r3(spearman(g.map(r => [r.projTot, r.actTot]))),
    },
  };
}

/**
 * The pool as it looked at training camp: every pool player who has a line in the paired preseason
 * is placed on that preseason team and marked "preseason"; the others keep their entry.
 */
function campPool(pool, lines, preseasonSeasonId) {
  const team = new Map();
  for (const l of lines) if (l.seasonId === String(preseasonSeasonId) && l.teamId) team.set(l.playerId, l.teamId);
  return pool.map(p => (team.has(p.playerId) ? { ...p, teamId: team.get(p.playerId), universeSource: "preseason" } : p));
}

/** The preseason that starts latest before the target (the target's training camp), or null. */
function pairedPreseason(seasons, target) {
  return seasons.filter(s => s.type === "preseason" && s.start < target.start)
    .sort((a, b) => (a.start < b.start ? 1 : -1))[0] || null;
}

/**
 * Lower is better, except the Spearman lines (higher) and the bias (closer to 0). Changes within 0.25 % (at least
 * 0.0005) are rounding, not a change: a rate taken from rounded season totals differs in the third decimal.
 */
function isWorse(key, before, now, minTol = 0.0005) {
  if (before === null || now === null || before === undefined) return false;
  const tol = Math.max(minTol, Math.abs(before) * 0.0025);
  if (/Spearman/.test(key)) return now < before - tol;
  if (/Bias/.test(key)) return Math.abs(now) > Math.abs(before) + tol;
  return now > before + tol;
}

/** Flat list of {season, pool, group, key, before, now, worse} for printing and for the gate. */
function compareBoards(baseline, current) {
  const out = [];
  for (const [season, pools] of Object.entries(current)) {
    for (const [poolName, groups] of Object.entries(pools)) {
      for (const [group, metrics] of Object.entries(groups)) {
        for (const [key, now] of Object.entries(metrics)) {
          if (key === "n") continue;
          const before = baseline?.[season]?.[poolName]?.[group]?.[key] ?? null;
          out.push({ season, pool: poolName, group, key, before, now, worse: isWorse(key, before, now) });
        }
      }
    }
  }
  return out;
}

module.exports = { scoreSeason, linePoints, actualLines, spearman, campPool, pairedPreseason, compareBoards, isWorse };
