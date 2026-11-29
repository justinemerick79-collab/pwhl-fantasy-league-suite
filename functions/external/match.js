/**
 * Links PWHL players to their outside-league rows and to their draft pick.
 *
 * Keys: name (names.js#isNameMatch), age plausibility from the PWHL birthdate, timing (no college
 * season after a player's first PWHL season), then the draft file's former team and the position
 * family to break ties. Anything still ambiguous is reported, not guessed.
 *
 * Manual overrides (functions/data/playerLinks.json) always win:
 *   { "<pwhlPlayerId>": { "ncaa": "<CHI career id>" | null, "olympics": "<Olympedia id>" | null,
 *                         "sdhl": "<normalized name>" | null, "draft": "2026:4" | null, "note": "..." } }
 * A list of ids joins one player's name variants (e.g. "sdhl": ["gabriela ann jones", "gabriela jones"]).
 * null = "this player has no row in that source" (stops a wrong automatic link).
 */
const { normName, isNameMatch, posFamily, splitName } = require("./names");
const { rowId } = require("./parsers");

const AGE_RANGE = { ncaa: [17, 26], sdhl: [15, 42], olympics: [15, 45], worlds: [15, 45] };
const SOURCES = ["ncaa", "olympics", "sdhl", "worlds"];

const identityOf = (row) => (row.sourcePlayerId ? String(row.sourcePlayerId) : row.normName);
const endYear = (label) => Number(String(label).slice(0, 4)) + 1;
const lastWords = (norm) => norm.split(" ").slice(1).filter(w => w.length > 1);

function teamMatches(a, b) {
  const x = normName(a), y = normName(b);
  return !!x && !!y && (x.includes(y) || y.includes(x));
}

/** source → { identities: Map(id → {name, rows}), byLast: Map(word → Set(id)) } */
function indexRows(rows) {
  const idx = {};
  for (const s of SOURCES) idx[s] = { identities: new Map(), byLast: new Map() };
  for (const r of rows) {
    const s = idx[r.source];
    if (!s) continue;
    const id = identityOf(r);
    if (!s.identities.has(id)) s.identities.set(id, { id, name: r.name, norm: r.normName, rows: [] });
    s.identities.get(id).rows.push(r);
    for (const w of lastWords(r.normName)) {
      if (!s.byLast.has(w)) s.byLast.set(w, new Set());
      s.byLast.get(w).add(id);
    }
  }
  return idx;
}

/**
 * @param {{ bios: {playerId,name,birthdate,position,firstPwhlLabel}[], rows: object[],
 *           drafts: {year:number,picks:object[]}[], overrides?: object }} input
 * @returns {{ links: Map<string, object>, report: { ambiguous: object[], unmatchedDraftees: object[] } }}
 */
function linkPlayers({ bios, rows, drafts = [], overrides = {} }) {
  const idx = indexRows(rows);
  const links = new Map();
  const ambiguous = [];
  const blank = () => ({ draft: null, ncaa: [], olympics: [], sdhl: [], worlds: [], method: {} });
  const get = (pid) => { if (!links.has(pid)) links.set(pid, blank()); return links.get(pid); };

  // 1. Draft picks → PWHL player
  const unmatchedDraftees = [];
  const draftByPid = new Map();
  for (const d of drafts) {
    for (const p of d.picks) {
      const fam = posFamily(p.position);
      let cands = bios.filter(b => isNameMatch(b.name, p.name));
      if (cands.length > 1) cands = cands.filter(b => posFamily(b.position) === fam);
      if (cands.length === 0) {
        // Nickname listings ("KK Harvey" for Caroline Harvey): the one rookie with the same last name
        // and position. Rookie = no PWHL regular season before the draft year.
        const last = splitName(p.name).last;
        cands = bios.filter(b => last && splitName(b.name).last === last && posFamily(b.position) === fam
          && (!b.firstPwhlLabel || Number(b.firstPwhlLabel.slice(0, 4)) >= d.year));
        if (cands.length !== 1) cands = [];
      }
      if (cands.length === 1) {
        const prev = draftByPid.get(cands[0].playerId);
        if (!prev || prev.year < d.year) draftByPid.set(cands[0].playerId, { year: d.year, ...p });
      } else if (cands.length === 0) unmatchedDraftees.push({ year: d.year, pick: p.pick, name: p.name });
      else ambiguous.push({ source: "draft", name: p.name, candidates: cands.map(c => c.playerId) });
    }
  }
  for (const [pid, pick] of draftByPid) { get(pid).draft = pick; get(pid).method.draft = "auto"; }

  // 2. Outside rows → PWHL player
  for (const bio of bios) {
    const pid = String(bio.playerId);
    const norm = normName(bio.name);
    const birthYear = bio.birthdate ? Number(String(bio.birthdate).slice(0, 4)) : null;
    const draft = draftByPid.get(pid);
    // Names to look for: her PWHL name, and her draft-list name when it differs (nicknames).
    const names = [bio.name, ...(draft && normName(draft.name) !== norm ? [draft.name] : [])];
    for (const source of SOURCES) {
      const ids = new Set();
      for (const nm of names) for (const w of lastWords(normName(nm))) for (const id of idx[source].byLast.get(w) || []) ids.add(id);
      let cands = [];
      for (const id of ids) {
        const ident = idx[source].identities.get(id);
        if (!names.some(nm => isNameMatch(nm, ident.name))) continue;
        const okRows = ident.rows.filter(r => {
          if (birthYear) {
            const age = endYear(r.season) - birthYear;
            if (age < AGE_RANGE[source][0] || age > AGE_RANGE[source][1]) return false;
          }
          if (source === "ncaa" && bio.firstPwhlLabel && r.season >= bio.firstPwhlLabel) return false;
          return true;
        });
        if (okRows.length) cands.push({ ...ident, rows: okRows });
      }
      if (cands.length > 1 && draft?.formerTeam) {
        const byTeam = cands.filter(c => c.rows.some(r => teamMatches(r.team, draft.formerTeam)));
        if (byTeam.length) cands = byTeam;
      }
      if (cands.length > 1) {
        const fam = posFamily(bio.position);
        const byPos = cands.filter(c => c.rows.some(r => (fam === "G") === (r.position === "G")));
        if (byPos.length) cands = byPos;
      }
      if (cands.length > 1) {
        const exact = cands.filter(c => c.norm === norm);
        if (exact.length === 1) cands = exact;
      }
      if (cands.length === 1) {
        const l = get(pid);
        l[source] = cands[0].rows.map(rowId);
        l.method[source] = "auto";
      } else if (cands.length > 1) {
        ambiguous.push({ source, playerId: pid, name: bio.name, candidates: cands.map(c => `${c.name} (${c.rows.map(r => `${r.team} ${r.season}`).join(", ")})`) });
      }
    }
  }

  // 3. Manual overrides win
  for (const [pid, o] of Object.entries(overrides)) {
    const l = get(String(pid));
    for (const source of SOURCES) {
      if (!(source in o)) continue;
      if (o[source] === null) { l[source] = []; l.method[source] = "manual-none"; continue; }
      const ids = Array.isArray(o[source]) ? o[source] : [o[source]]; // a list joins name variants
      l[source] = ids.flatMap(id => idx[source].identities.get(String(id))?.rows.map(rowId) || []);
      l.method[source] = "manual";
    }
    if ("draft" in o) {
      if (o.draft === null) l.draft = null;
      else {
        const [year, pick] = String(o.draft).split(":").map(Number);
        const p = drafts.find(d => d.year === year)?.picks.find(x => x.pick === pick);
        l.draft = p ? { year, ...p } : null;
      }
      l.method.draft = "manual";
    }
  }

  // Draftees with no PWHL player, and players whose ambiguity an override resolved, drop out of the report.
  const resolved = (a) => a.playerId && overrides[a.playerId] && (a.source in overrides[a.playerId]);
  return { links, report: { ambiguous: ambiguous.filter(a => !resolved(a)), unmatchedDraftees } };
}

module.exports = { linkPlayers, indexRows, teamMatches };
