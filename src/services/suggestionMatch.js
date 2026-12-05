// Browser copy of functions/suggestionMatch.js — keep the two in step (test-customer-support.js compares them).
/**
 * Suggestion matching: finds ideas that say the same thing as a new one, so a manager votes for the idea that
 * exists instead of posting a copy (the UserVoice "is this your idea?" step).
 *
 * The browser has a copy in src/services/suggestionMatch.js (the "similar ideas" list while typing). Keep the two
 * in step: test-customer-support.js runs both over the same cases.
 *
 * Method: words → lower case, accents and punctuation removed, common words dropped, synonyms mapped to one word
 * (goaltender → goalie), simple endings cut (trades → trade). The score blends the title overlap (Jaccard, or the
 * overlap of the shorter title, so "Dark mode" matches "Please add a dark mode theme") with the overlap of title plus
 * details. 0 = nothing shared, 1 = the same words.
 */

const STOP = new Set(`a an the and or but if then so to of in on at for from by with without into onto about as is are
was were be been being it its this that these those there here i me my we our you your they them their he she her his
do does did doing can could would should will shall may might must have has had having not no yes please thanks thank
add adding added allow allowing able ability option options feature features app jailbreak want wish need needs like
would love make makes making get gets let lets new more some any all just also really very way ways when where which
what who how why than too use using used see show shows showing`.split(/\s+/).filter(Boolean));

// Words that mean the same thing in this app → one word. Keys are compared after folding, before endings are cut.
const SYNONYMS = {
  goaltender: "goalie", goaltenders: "goalie", netminder: "goalie", netminders: "goalie", goalies: "goalie", goalkeeper: "goalie",
  defence: "defense", defenceman: "defense", defenseman: "defense", defencemen: "defense", defensemen: "defense", dman: "defense",
  forwards: "forward", skaters: "skater",
  notification: "notify", notifications: "notify", alert: "notify", alerts: "notify", push: "notify", reminder: "notify", reminders: "notify",
  darkmode: "dark", night: "dark",
  stats: "stat", statistics: "stat", statistic: "stat",
  trades: "trade", trading: "trade", traded: "trade",
  waivers: "waiver", faab: "waiver",
  iphone: "mobile", android: "mobile", ios: "mobile", phone: "mobile", native: "mobile",
  chat: "chat", message: "chat", messages: "chat", messaging: "chat", dm: "chat", dms: "chat", trash: "chat", talk: "chat",
  dynasty: "keeper", keepers: "keeper",
  mock: "mock", mocks: "mock", practice: "mock",
  turn: "pick", picks: "pick", picking: "pick",
  playoffs: "playoff", postseason: "playoff",
  lineups: "lineup", roster: "lineup", rosters: "lineup",
  projections: "projection", rankings: "ranking", ranks: "ranking",
  colour: "color", colours: "color", colors: "color", theme: "color", themes: "color",
  email: "notify", emails: "notify",
};

const fold = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

function stem(w) {
  if (w.length > 5 && w.endsWith("ing")) return w.slice(0, -3);
  if (w.length > 4 && w.endsWith("ed")) return w.slice(0, -2);
  if (w.length > 4 && w.endsWith("es") && !w.endsWith("ses")) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1);
  return w;
}

/** The set of meaningful words in a text. "dark mode" is joined first, so it maps like "darkmode"; "on the clock" (a draft turn) is "pick". */
export function wordSet(text) {
  const words = fold(text).replace(/dark\s+mode/g, "darkmode").replace(/on\s+the\s+clock/g, "pick").split(/[^a-z0-9]+/).filter(Boolean);
  const out = new Set();
  for (const raw of words) {
    if (STOP.has(raw)) continue;
    const w = SYNONYMS[raw] || stem(raw);
    if (w.length < 2 || STOP.has(w)) continue;
    out.add(SYNONYMS[w] || w);
  }
  return out;
}

function overlap(a, b) {
  if (!a.size || !b.size) return { jaccard: 0, coef: 0 };
  let shared = 0;
  for (const w of a) if (b.has(w)) shared++;
  return { jaccard: shared / (a.size + b.size - shared), coef: shared / Math.min(a.size, b.size), shared };
}

/** 0–1: how much idea `a` and idea `b` ({ title, details }) say the same thing. */
export function similarity(a, b) {
  const ta = wordSet(a.title);
  const tb = wordSet(b.title);
  const t = overlap(ta, tb);
  // One shared word between two one-word titles is not enough to call it the same idea.
  const titleScore = t.shared >= 2 || (t.shared === 1 && Math.min(ta.size, tb.size) === 1 && Math.max(ta.size, tb.size) <= 2)
    ? Math.max(t.jaccard, 0.85 * t.coef)
    : t.jaccard;
  const all = overlap(wordSet(`${a.title} ${a.details || ""}`), wordSet(`${b.title} ${b.details || ""}`));
  return Math.round((0.75 * titleScore + 0.25 * Math.max(all.jaccard, 0.6 * all.coef)) * 1000) / 1000;
}

/** Score at which the "similar ideas" list shows an idea. */
export const SHOW_SIMILAR_AT = 0.3;
/** Score at which posting stops and asks "Is your idea one of these?". */
export const ASK_BEFORE_POSTING_AT = 0.5;

/**
 * The ideas in `list` most like `idea`, best first: [{ id, score }]. Merged and removed ideas are skipped.
 * @param {{ title: string, details?: string }} idea
 * @param {Array<{ id: string, title: string, details?: string, status?: string }>} list
 */
export function findSimilar(idea, list, { min = SHOW_SIMILAR_AT, limit = 5 } = {}) {
  return list
    .filter(s => s.status !== "merged" && s.status !== "removed")
    .map(s => ({ id: s.id, score: similarity(idea, s) }))
    .filter(r => r.score >= min)
    .sort((x, y) => y.score - x.score || String(x.id).localeCompare(String(y.id)))
    .slice(0, limit);
}

