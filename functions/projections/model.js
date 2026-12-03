/**
 * Learns, from past data only (labels before the target season):
 *  - conversion factors: outside-league per-game rate → PWHL per-game rate, by source, position
 *    family and stat (pooled ratio over players seen in both, shrunk toward a prior);
 *  - goalie save-percentage shifts by source;
 *  - priors: what a rookie produces by draft-pick band (and undrafted), and a veteran average.
 * Pure: every input is an array; nothing here reads Firestore.
 */
const { posFamily } = require("../external/names");
const { rowId } = require("../external/parsers");
const { nextLabel } = require("./inputs");
const { learnGoalieDepth } = require("./playingTime");

/** Skater stats each source can inform, and what PWHL stat each maps to. */
const SOURCE_STATS = {
  ncaa: { g: "g", a: "a", sog: "sog", pim: "pim", blocks: "blocks", ppg: "ppp", shg: "shp" },
  sdhl: { g: "g", a: "a", sog: "sog", pim: "pim", ppg: "ppp", shg: "shp" },
  olympics: { g: "g", a: "a", sog: "sog", pim: "pim" },
  worlds: { g: "g", a: "a", sog: "sog", pim: "pim" },
};
/** Prior factor (before any data), per PWHL stat: college/club scoring runs higher than the PWHL. */
const FACTOR_PRIOR = {
  ncaa: { g: 0.6, a: 0.6, sog: 0.75, pim: 1.0, blocks: 0.9, ppp: 1.5, shp: 1.0 },
  sdhl: { g: 0.6, a: 0.6, sog: 0.75, pim: 1.0, ppp: 1.5, shp: 1.0 },
  olympics: { g: 0.8, a: 0.8, sog: 0.9, pim: 1.0 },
  worlds: { g: 0.8, a: 0.8, sog: 0.9, pim: 1.0 },
};
const FACTOR_K = 8;          // pairs needed to trust the data as much as the prior
const FACTOR_BOUNDS = [0.15, 3];
const MIN_SRC_GP = { ncaa: 10, sdhl: 10, olympics: 3, worlds: 3 };
const MIN_PWHL_GP = 10;
const SV_PRIOR = { ncaa: -0.012, sdhl: -0.005, olympics: 0, worlds: 0 };
const SV_K = 5;
const PRIOR_K_GAMES = 60;     // band rate pulled toward the pooled rookie rate
const PICK_BANDS = [[1, 6, "1-6"], [7, 12, "7-12"], [13, 24, "13-24"], [25, 999, "25+"]];
const SKATER_STATS = ["g", "a", "plusMinus", "ppp", "shp", "pim", "sog", "blocks", "hits", "toi"];
const GOALIE_STATS = ["wins", "losses", "otl", "shutouts", "shotsAgainst"];

const pickBand = (pick) => (PICK_BANDS.find(([lo, hi]) => pick >= lo && pick <= hi) || PICK_BANDS[3])[2];
/** Which PWHL season an outside season predicts: the next one (college, SDHL) or the same (Olympics). */
const pairLabel = (source, label) => (source === "olympics" || source === "worlds" ? label : nextLabel(label));

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const round4 = (x) => Math.round(x * 1e4) / 1e4;

/** Regular-season PWHL lines by player → label → line (sum if a player has two). */
function regularByPlayer(lines, beforeLabel) {
  const out = new Map();
  for (const l of lines) {
    if (l.type !== "regular" || l.label >= beforeLabel) continue;
    if (!out.has(l.playerId)) out.set(l.playerId, new Map());
    const m = out.get(l.playerId);
    if (!m.has(l.label)) m.set(l.label, { ...l });
    else { const t = m.get(l.label); for (const k of Object.keys(l)) if (typeof l[k] === "number") t[k] = (t[k] || 0) + l[k]; }
  }
  return out;
}

/**
 * @param {{lines, rows, links: Map, targetLabel: string}} input  (draft picks arrive through links[pid].draft)
 */
function learnModel({ lines, rows, links, targetLabel }) {
  const regular = regularByPlayer(lines, targetLabel);
  const rowById = new Map(rows.map(r => [rowId(r), r]));

  // ── Conversion factors ────────────────────────────────────────────────────────
  const acc = {}; // source → fam → {n, srcGP, pwGP, src:{}, pw:{}}
  const sv = {};  // source → {n, sum, w}
  for (const [pid, link] of links) {
    const byLabel = regular.get(pid);
    if (!byLabel) continue;
    for (const source of Object.keys(SOURCE_STATS)) {
      for (const id of link[source] || []) {
        const r = rowById.get(id);
        if (!r) continue;
        const pw = byLabel.get(pairLabel(source, r.season));
        if (!pw || pw.label >= targetLabel) continue;
        if (r.position === "G") {
          if (pw.position !== "G" || r.gp < 3 || pw.gp < 5 || !r.shotsAgainst || !(pw.saves + pw.ga)) continue;
          const d = pw.saves / (pw.saves + pw.ga) - r.saves / r.shotsAgainst;
          const w = Math.min(r.shotsAgainst, pw.saves + pw.ga);
          sv[source] ||= { n: 0, sum: 0, w: 0 };
          sv[source].n++; sv[source].sum += d * w; sv[source].w += w;
          continue;
        }
        if (pw.position === "G" || r.gp < MIN_SRC_GP[source] || pw.gp < MIN_PWHL_GP) continue;
        const fam = posFamily(r.position) === "D" ? "D" : "F";
        acc[source] ||= {};
        const a = (acc[source][fam] ||= { n: 0, srcGP: 0, pwGP: 0, src: {}, pw: {} });
        a.n++; a.srcGP += r.gp; a.pwGP += pw.gp;
        for (const [s, p] of Object.entries(SOURCE_STATS[source])) {
          a.src[s] = (a.src[s] || 0) + (r[s] || 0);
          a.pw[p] = (a.pw[p] || 0) + (pw[p] || 0);
        }
      }
    }
  }
  const factors = {};
  for (const source of Object.keys(SOURCE_STATS)) {
    factors[source] = {};
    for (const fam of ["F", "D"]) {
      const a = acc[source]?.[fam];
      const f = { n: a?.n || 0 };
      for (const [s, p] of Object.entries(SOURCE_STATS[source])) {
        const prior = FACTOR_PRIOR[source][p];
        let raw = null;
        if (a && a.src[s] > 0 && a.srcGP > 0 && a.pwGP > 0) raw = (a.pw[p] / a.pwGP) / (a.src[s] / a.srcGP);
        const value = raw === null ? prior : (a.n * raw + FACTOR_K * prior) / (a.n + FACTOR_K);
        f[s] = { to: p, value: round4(clamp(value, ...FACTOR_BOUNDS)), raw: raw === null ? null : round4(raw), prior };
      }
      factors[source][fam] = f;
    }
  }
  const svShift = {};
  for (const source of Object.keys(SV_PRIOR)) {
    const s = sv[source];
    const raw = s && s.w > 0 ? s.sum / s.w : null;
    svShift[source] = { n: s?.n || 0, raw: raw === null ? null : round4(raw), value: round4(raw === null ? SV_PRIOR[source] : (s.n * raw + SV_K * SV_PRIOR[source]) / (s.n + SV_K)) };
  }

  // ── Priors ───────────────────────────────────────────────────────────────────
  const firstRegular = new Map(); // pid → label of first regular season with games
  for (const [pid, m] of regular) for (const [label, l] of m) if (l.gp > 0 && (!firstRegular.has(pid) || label < firstRegular.get(pid))) firstRegular.set(pid, label);

  const sums = () => ({ gp: 0, n: 0, stats: {} });
  const add = (b, l, stats) => { b.n++; b.gp += l.gp; for (const s of stats) b.stats[s] = (b.stats[s] || 0) + (l[s] || 0); };
  const withSA = (l) => ({ ...l, shotsAgainst: l.saves + l.ga });
  const bands = {};      // fam → band → sums
  const rookiesAll = {}; // fam → sums
  const pickOfPid = new Map();
  for (const [pid, l] of links) if (l.draft) pickOfPid.set(pid, l.draft);

  for (const [pid, label] of firstRegular) {
    if (label < "2024-25") continue; // 2023-24 was the inaugural season: its "rookies" were established pros
    const l = regular.get(pid).get(label);
    if (l.gp < 5) continue;
    const fam = l.position === "G" ? "G" : (l.position === "D" ? "D" : "F");
    const stats = fam === "G" ? GOALIE_STATS : SKATER_STATS;
    const line = fam === "G" ? withSA(l) : l;
    add((rookiesAll[fam] ||= sums()), line, stats);
    const pick = pickOfPid.get(pid);
    const band = pick && pick.year <= Number(label.slice(0, 4)) ? pickBand(pick.pick) : "undrafted";
    add(((bands[fam] ||= {})[band] ||= sums()), line, stats);
  }

  const veteran = {}; // fam → per-game average of regular lines (≥10 GP) in the two seasons before the target
  const recent = [...new Set(lines.filter(l => l.type === "regular" && l.label < targetLabel).map(l => l.label))].sort().slice(-2);
  for (const [, m] of regular) for (const [label, l] of m) {
    if (!recent.includes(label) || l.gp < 10) continue;
    const fam = l.position === "G" ? "G" : (l.position === "D" ? "D" : "F");
    add((veteran[fam] ||= sums()), fam === "G" ? withSA(l) : l, fam === "G" ? [...GOALIE_STATS, "saves", "ga"] : SKATER_STATS);
  }

  const rate = (b, stats) => Object.fromEntries(stats.map(s => [s, b && b.gp ? (b.stats[s] || 0) / b.gp : 0]));
  const priors = { veteran: {}, rookie: {} };
  for (const fam of ["F", "D", "G"]) {
    const stats = fam === "G" ? GOALIE_STATS : SKATER_STATS;
    priors.veteran[fam] = { rates: rate(veteran[fam], stats), gp: veteran[fam]?.gp || 0, n: veteran[fam]?.n || 0 };
    if (fam === "G") {
      const v = veteran.G;
      priors.veteran.G.sv = v && (v.stats.saves + v.stats.ga) ? v.stats.saves / (v.stats.saves + v.stats.ga) : 0.91;
    }
    const pooled = rate(rookiesAll[fam], stats);
    const pooledGp = rookiesAll[fam]?.gp || 0;
    // with no rookie data at all, fall back to the veteran average scaled down
    const base = pooledGp ? pooled : Object.fromEntries(stats.map(s => [s, priors.veteran[fam].rates[s] * 0.7]));
    priors.rookie[fam] = {};
    for (const band of [...PICK_BANDS.map(b => b[2]), "undrafted"]) {
      const b = bands[fam]?.[band];
      const r = rate(b, stats);
      const gp = b?.gp || 0;
      priors.rookie[fam][band] = {
        n: b?.n || 0, gp,
        rates: Object.fromEntries(stats.map(s => [s, round4((gp * r[s] + PRIOR_K_GAMES * base[s]) / (gp + PRIOR_K_GAMES))])),
      };
    }
  }

  const goalieDepth = learnGoalieDepth(lines, targetLabel);
  return { targetLabel, factors, svShift, priors, goalieDepth, constants: { FACTOR_K, SV_K, PRIOR_K_GAMES, MIN_SRC_GP, MIN_PWHL_GP } };
}

module.exports = { learnModel, pickBand, pairLabel, SOURCE_STATS, SKATER_STATS, GOALIE_STATS, PICK_BANDS, regularByPlayer };
