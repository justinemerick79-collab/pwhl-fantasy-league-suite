/**
 * Season projections: one credibility blend for every player.
 *
 * Each piece of evidence gives a PWHL-equivalent per-game rate and a weight in "effective games":
 *   - PWHL regular seasons: weight = GP × DECAY^lag (last season lag 0); playoffs count half.
 *   - Outside seasons (NCAA, SDHL, Olympics), last two seasons only: the rate × the learned
 *     conversion factor; weight = GP × RELIABILITY[source] × DECAY^lag.
 *   - A prior: rookies get their draft-pick band's rookie rate (undrafted band if none); veterans
 *     get the veteran average. Weight PRIOR_GAMES.
 * Projected rate = weighted mean per stat (a stat a source does not have is not informed by it); a veteran's goal
 * rate then comes from shots × regressed shooting % (shootingAdjust). Goalies' rates get the age steps; skaters' do not. Goalies blend save percentage by shots, and per-game W/L/OTL/SO/shots
 * against from PWHL seasons and the prior.
 *
 * Output keeps the fields every reader uses (draftRanking.js, fetchDraftEligiblePlayers, DraftRoom,
 * DataHub): playerId, playerName, position, seasonId, age, expectedGamesPlayed,
 * projected_season_stats, projectedFPP, vorpScore, overallRank, positionalRank.
 */
const { rowId } = require("../external/parsers");
const { posFamily } = require("../external/names");
const { pickBand, SKATER_STATS, GOALIE_STATS } = require("./model");
const { labelYear } = require("./inputs");
const { goalieGames, skaterGames } = require("./playingTime");

const DEFAULTS = {
  DECAY: 0.65,
  RELIABILITY: { ncaa: 0.5, sdhl: 0.5, olympics: 0.35, worlds: 0.35 },
  PRIOR_GAMES: 8,
  PRIOR_SHOTS: 400,      // goalie save-percentage prior, in shots
  PLAYOFF_WEIGHT: 0.5,
  OUTSIDE_LOOKBACK: 2,   // outside seasons used: the last N before the target
  GAMES_PER_TEAM: 30,
  TOI_PRIOR: 1.5,        // exponent of the ice-time scaling of a veteran's prior (0 = league average; backtest 2025-26)
  SKATER_AGING: false,   // apply the age steps to skaters' rates (off: backtest 2026-12-02)
  FILL_AGE: true,        // order the roster fill with the age steps: coaches give young players ice time
  SH_WEIGHT: 1,          // share of the goal rate taken from shots × regressed shooting % (shootingAdjust; 0 = off)
  SH_PRIOR_SHOTS: 150,   // shots of prior in the shooting percentage (backtest 2026-12-02)
  SH_ROOKIES: false,     // rookies too (their shooting would come only from the prior: worse)
};
const SCORING = {
  skaters: { goals: 2, assists: 1, plusMinus: 0.5, ppp: 0.5, shp: 0.5, sog: 0.1, hits: 0.1, blocks: 0.5, defensePoints: 0.5 },
  goalies: { wins: 4, otl: 1, ga: -2, saves: 0.2, shutouts: 3 },
};
const r2 = (x) => Math.round(x * 100) / 100;
const TOI_SCALED = ["g", "a", "ppp", "sog"];

/**
 * Age at the target season's start, and the old aging steps (×1.05 under 24, ×0.97 from 29). Goalies' rates use the
 * steps. Skaters' rates do not (backtest 2026-12-02: no age curve beat none); skaters use them only to order the roster fill.
 */
function ageMultiplier(birthdate, targetStart) {
  let age = null;
  const b = birthdate ? new Date(birthdate) : null;
  const t = new Date(targetStart);
  if (b && !Number.isNaN(b.getTime())) {
    age = t.getFullYear() - b.getFullYear();
    const m = t.getMonth() - b.getMonth();
    if (m < 0 || (m === 0 && t.getDate() < b.getDate())) age--;
  }
  const a = age ?? 26;
  return { age, multiplier: a < 24 ? 1.05 : a >= 29 ? 0.97 : 1.0 };
}

/** priorWeight: games of prior, one number or one per stat. */
function blend(evidence, prior, stats, priorWeight) {
  const out = {};
  for (const s of stats) {
    const pw = typeof priorWeight === "number" ? priorWeight : priorWeight[s];
    let num = prior ? (prior[s] || 0) * pw : 0, den = prior ? pw : 0;
    for (const e of evidence) if (s in e.rates) { num += e.weight * e.rates[s]; den += e.weight; }
    out[s] = den ? num / den : 0;
  }
  return out;
}

/**
 * @param {{ pool: object[], lines: object[], rows: object[], links: Map, model: object,
 *           target: {id, label, start}, options?: {external?: boolean, draftPrior?: boolean, constants?: object} }} input
 * @returns {{ projections: object[], baselines: {forward, defense, goalie} }}
 */
function projectSeason({ pool, lines, rows, links, model, target, options = {} }) {
  const C = { ...DEFAULTS, ...(options.constants || {}) };
  const useExternal = options.external !== false;
  const useDraft = options.draftPrior !== false;
  const tYear = labelYear(target.label);
  const lag = (label) => Math.max(0, tYear - labelYear(label) - 1);
  const rowById = new Map(rows.map(r => [rowId(r), r]));

  const linesByPid = new Map();
  for (const l of lines) {
    if (l.label >= target.label || l.type === "preseason" || l.gp <= 0) continue;
    if (!linesByPid.has(l.playerId)) linesByPid.set(l.playerId, []);
    linesByPid.get(l.playerId).push(l);
  }

  // Goalie games: a depth chart per PWHL team (playingTime.js).
  const goalieGP = goalieGames({
    goalies: pool.filter(p => p.position === "G" && p.universeSource !== "draft"),
    lines, targetLabel: target.label, depth: model.goalieDepth, teamGames: C.GAMES_PER_TEAM, constants: options.goalieConstants,
  });

  // Camp rosters are out once any player is on a preseason or regular roster. From then on, a drafted
  // player who is on no roster (did not report, retired, unsigned) is projected to play 0 games.
  const rostersOut = pool.some(p => p.universeSource === "roster" || p.universeSource === "preseason");

  const projections = [];
  const skaters = []; // rate known; games come after the loop (the roster fill ranks players by rate)
  for (const p of pool) {
    if (rostersOut && p.universeSource === "draft") {
      const fam = p.position === "G" ? "G" : p.position === "D" ? "D" : "F";
      const zero = fam === "G"
        ? { gamesPlayed: 0, wins: 0, losses: 0, overtimeLosses: 0, shotsSaved: 0, goalsAgainst: 0, shutouts: 0, timeOnIce: 0, savePct: 0 }
        : { gamesPlayed: 0, goals: 0, assists: 0, plusMinus: 0, powerPlayPoints: 0, powerPlayGoals: 0, powerPlayAssists: 0, shortHandedPoints: 0, shortHandedGoals: 0, shortHandedAssists: 0, pim: 0, shotsOnGoal: 0, blockedShots: 0, hits: 0, timeOnIce: 0 };
      const out = finish(p, fam, ageMultiplier(p.birthdate, target.start).age, 0, zero, 0, [], true, "not_on_roster", target);
      out.notOnRoster = true;
      projections.push(out);
      continue;
    }
    const fam = p.position === "G" ? "G" : p.position === "D" ? "D" : "F";
    const link = links.get(p.playerId) || {};
    const own = linesByPid.get(p.playerId) || [];
    const isRookie = !own.some(l => l.type === "regular");
    const { age, multiplier: steps } = ageMultiplier(p.birthdate, target.start);
    const multiplier = fam === "G" || C.SKATER_AGING ? steps : 1;
    const evidenceLog = [];

    // Prior
    const band = useDraft && link.draft ? pickBand(link.draft.pick) : "undrafted";
    const prior = isRookie ? model.priors.rookie[fam]?.[band] : model.priors.veteran[fam];
    let priorRates = prior?.rates || {};
    // A veteran regresses toward players with her ice time, not toward the league average: the prior's scoring
    // rates are scaled by (her ice time a game ÷ the veteran average)^TOI_PRIOR. Ice time is the most stable
    // skater stat (r 0.82–0.87 year to year), so it says what role she will have.
    if (!isRookie && fam !== "G" && C.TOI_PRIOR && priorRates.toi > 0) {
      let tw = 0, tt = 0;
      for (const l of own) if (l.type === "regular" && l.toi > 0) { const w = l.gp * Math.pow(C.DECAY, lag(l.label)); tw += w; tt += w * (l.toi / l.gp); }
      if (tw > 0) {
        const ratio = Math.min(1.6, Math.max(0.5, tt / tw / priorRates.toi));
        priorRates = { ...priorRates };
        for (const s of TOI_SCALED) priorRates[s] = (priorRates[s] || 0) * Math.pow(ratio, C.TOI_PRIOR);
      }
    }

    // Outside rows usable for this target
    const outside = [];
    if (useExternal) {
      for (const source of ["ncaa", "sdhl", "olympics", "worlds"]) {
        for (const id of link[source] || []) {
          const r = rowById.get(id);
          if (!r || r.season >= target.label || lag(r.season) >= C.OUTSIDE_LOOKBACK || r.gp < 3) continue;
          outside.push(r);
        }
      }
    }

    let stats, fpp;
    if (fam === "G") {
      const pg = own.filter(l => l.type === "regular").map(l => ({
        weight: l.gp * Math.pow(C.DECAY, lag(l.label)),
        rates: Object.fromEntries(GOALIE_STATS.map(s => [s, (s === "shotsAgainst" ? l.saves + l.ga : l[s] || 0) / l.gp])),
      }));
      const perGame = blend(pg, priorRates, GOALIE_STATS, C.PRIOR_GAMES);
      // save percentage, weighted by shots
      let num = (model.priors.veteran.G?.sv || 0.91) * C.PRIOR_SHOTS, den = C.PRIOR_SHOTS;
      for (const l of own) {
        const sa = l.saves + l.ga;
        if (!sa) continue;
        const w = sa * Math.pow(C.DECAY, lag(l.label)) * (l.type === "playoff" ? C.PLAYOFF_WEIGHT : 1);
        num += w * (l.saves / sa); den += w;
        evidenceLog.push({ source: "pwhl", season: l.label, type: l.type, gp: l.gp, weight: r2(w) });
      }
      for (const r of outside) {
        if (r.position !== "G" || !r.shotsAgainst) continue;
        const w = r.shotsAgainst * C.RELIABILITY[r.source] * Math.pow(C.DECAY, lag(r.season));
        num += w * (r.saves / r.shotsAgainst + (model.svShift[r.source]?.value || 0)); den += w;
        evidenceLog.push({ source: r.source, season: r.season, gp: r.gp, weight: r2(w) });
      }
      const svPct = num / den;
      const egp = goalieGP.get(p.playerId)?.games ?? 0;
      const sa = perGame.shotsAgainst;
      const build = (games, rd = r2) => ({
        gamesPlayed: Math.round(games),
        wins: rd(perGame.wins * multiplier * games),
        losses: rd((perGame.losses / multiplier) * games),
        overtimeLosses: rd(perGame.otl * games),
        shotsSaved: rd(sa * svPct * multiplier * games),
        goalsAgainst: rd((sa * (1 - svPct) / multiplier) * games),
        shutouts: rd(perGame.shutouts * multiplier * games),
        timeOnIce: Math.round(60 * 60 * games),
        savePct: Math.round(svPct * 10000) / 10000,
      });
      const m = SCORING.goalies;
      const pts = (x) => x.wins * m.wins + x.overtimeLosses * m.otl + x.goalsAgainst * m.ga + x.shotsSaved * m.saves + x.shutouts * m.shutouts;
      stats = build(egp);
      fpp = pts(stats);
      const perGameFpp = pts(build(1, (x) => x));
      projections.push(finish(p, fam, age, egp, stats, fpp, evidenceLog, isRookie, band, target, perGameFpp));
      continue;
    }

    const evidence = [];
    for (const l of own) {
      if (l.position === "G") continue;
      const w = l.gp * Math.pow(C.DECAY, lag(l.label)) * (l.type === "playoff" ? C.PLAYOFF_WEIGHT : 1);
      evidence.push({ weight: w, rates: Object.fromEntries(SKATER_STATS.map(s => [s, (l[s] || 0) / l.gp])) });
      evidenceLog.push({ source: "pwhl", season: l.label, type: l.type, gp: l.gp, weight: r2(w) });
    }
    for (const r of outside) {
      if (r.position === "G") continue;
      const rowFam = posFamily(r.position) === "D" ? "D" : "F";
      const f = model.factors[r.source]?.[rowFam];
      if (!f) continue;
      const rates = {};
      for (const [srcStat, info] of Object.entries(f)) {
        if (srcStat === "n" || !info?.to) continue;
        rates[info.to] = ((r[srcStat] || 0) / r.gp) * info.value;
      }
      const w = r.gp * C.RELIABILITY[r.source] * Math.pow(C.DECAY, lag(r.season));
      evidence.push({ weight: w, rates });
      evidenceLog.push({ source: r.source, season: r.season, gp: r.gp, weight: r2(w) });
    }
    // Games of prior per stat (model.statPriorGames, by stat stability); else one PRIOR_GAMES for all.
    const learned = options.perStatPrior !== false ? model.statPriorGames?.weights : null;
    const priorGames = learned && !(isRookie && options.perStatPrior === "veterans")
      ? Object.fromEntries(SKATER_STATS.map(s => [s, learned[s] ?? C.PRIOR_GAMES])) : C.PRIOR_GAMES;
    const rate = blend(evidence, priorRates, SKATER_STATS, priorGames);
    shootingAdjust(rate, own, priorRates, isRookie, C, lag);

    // power-play / short-handed goal–assist split from her PWHL seasons, else 40/60
    const sum = (k) => own.reduce((t, l) => t + (l[k] || 0), 0);
    const ppGoalShare = sum("ppp") > 0 ? sum("ppg") / sum("ppp") : 0.4;
    const shGoalShare = sum("shp") > 0 ? sum("shg") / sum("shp") : 0.4;
    const build = (games, rd = r2) => {
      const tot = (s) => rd(rate[s] * (s === "toi" ? 1 : multiplier) * games);
      return {
        gamesPlayed: Math.round(games),
        goals: tot("g"), assists: tot("a"), plusMinus: tot("plusMinus"),
        powerPlayPoints: tot("ppp"), powerPlayGoals: r2(tot("ppp") * ppGoalShare), powerPlayAssists: r2(tot("ppp") * (1 - ppGoalShare)),
        shortHandedPoints: tot("shp"), shortHandedGoals: r2(tot("shp") * shGoalShare), shortHandedAssists: r2(tot("shp") * (1 - shGoalShare)),
        pim: tot("pim"), shotsOnGoal: tot("sog"), blockedShots: tot("blocks"), hits: tot("hits"),
        timeOnIce: Math.round(rate.toi * games),
      };
    };
    const m = SCORING.skaters;
    const pts = (x) => x.goals * m.goals + x.assists * m.assists + x.plusMinus * m.plusMinus + x.powerPlayPoints * m.ppp
      + x.shortHandedPoints * m.shp + x.shotsOnGoal * m.sog + x.hits * m.hits + x.blockedShots * m.blocks
      + (fam === "D" ? (x.goals + x.assists) * m.defensePoints : 0);
    // Roster-fill order: coaches give young players ice time, so the old age steps still order the fill.
    const fillAge = steps / multiplier;
    skaters.push({ p, fam, age, build, pts, evidenceLog, isRookie, band, perGameFpp: pts(build(1, (x) => x)), fillAge });
  }

  // Skater games: availability from her history, then each team's roster capacity, best players first (playingTime.js).
  const skaterGP = skaterGames({
    skaters: skaters.map(s => ({
      playerId: s.p.playerId, teamId: s.p.teamId, position: s.p.position, rookie: s.isRookie, band: s.band, priority: s.perGameFpp * (C.FILL_AGE ? s.fillAge : 1),
    })),
    lines, targetLabel: target.label, availability: model.skaterAvailability, teamGames: C.GAMES_PER_TEAM, rostersOut,
    constants: options.skaterConstants,
  });
  for (const s of skaters) {
    const egp = skaterGP.get(s.p.playerId)?.games ?? C.GAMES_PER_TEAM;
    const stats = s.build(egp);
    projections.push(finish(s.p, s.fam, s.age, egp, stats, s.pts(stats), s.evidenceLog, s.isRookie, s.band, target, s.perGameFpp));
  }

  return rankProjections(projections);
}

/**
 * Shooting-percentage regression: goals = projected shots × her shooting percentage regressed toward her prior's
 * (SH_PRIOR_SHOTS shots of prior). Shots are stable from season to season; goals per shot are mostly luck, so a
 * player who scored on many of her shots is projected lower. The goal rate becomes SH_WEIGHT × this + the rest × the
 * blended goal rate. Only PWHL seasons count (outside leagues' shot counts are not comparable).
 */
function shootingAdjust(rate, own, priorRates, isRookie, C, lag) {
  if (!(C.SH_WEIGHT > 0) || !(rate.sog > 0) || !(priorRates.sog > 0)) return;
  if (isRookie && !C.SH_ROOKIES) return;
  const priorSh = (priorRates.g || 0) / priorRates.sog;
  let num = priorSh * C.SH_PRIOR_SHOTS, den = C.SH_PRIOR_SHOTS;
  for (const l of own) {
    if (l.position === "G" || !(l.sog > 0)) continue;
    const w = l.sog * Math.pow(C.DECAY, lag(l.label)) * (l.type === "playoff" ? C.PLAYOFF_WEIGHT : 1);
    num += w * ((l.g || 0) / l.sog); den += w;
  }
  rate.g = C.SH_WEIGHT * rate.sog * (num / den) + (1 - C.SH_WEIGHT) * rate.g;
}

function finish(p, fam, age, egp, stats, fpp, evidence, isRookie, band, target, perGameFpp = 0) {
  return {
    playerId: String(p.playerId), playerName: p.name, position: fam, seasonId: String(target.id), age,
    expectedGamesPlayed: r2(egp), projected_season_stats: stats, projectedFPP: r2(fpp), projectedFPPPerGame: r2(perGameFpp),
    evidence, rookie: isRookie, priorBand: isRookie ? band : "veteran",
  };
}

/** VORP against the 37th forward, 25th defender and 7th goalie; ranks as before. */
function rankProjections(projections) {
  const byPos = { F: [], D: [], G: [] };
  for (const p of projections) byPos[p.position].push(p);
  for (const k of Object.keys(byPos)) byPos[k].sort((a, b) => b.projectedFPP - a.projectedFPP);
  const base = (arr, i) => arr[Math.min(i, arr.length - 1)]?.projectedFPP || 0;
  const baselines = { forward: base(byPos.F, 36), defense: base(byPos.D, 24), goalie: base(byPos.G, 6) };
  const lineOf = { F: baselines.forward, D: baselines.defense, G: baselines.goalie };
  for (const p of projections) p.vorpScore = r2(p.projectedFPP - lineOf[p.position]);
  projections.sort((a, b) => b.vorpScore - a.vorpScore || a.playerId.localeCompare(b.playerId));
  projections.forEach((p, i) => { p.overallRank = i + 1; });
  for (const k of Object.keys(byPos)) byPos[k].forEach((p, i) => { p.positionalRank = i + 1; });
  return { projections, baselines };
}

module.exports = { projectSeason, rankProjections, ageMultiplier, DEFAULTS, SCORING };
