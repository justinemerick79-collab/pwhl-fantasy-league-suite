/**
 * Team and league name safety (issue #130). One filter for every place a name is saved on the server: setTeamName,
 * setLeagueName, createLeague and joinLeague. The browser cannot write a name directly (firestore.rules).
 *
 * A name is refused when it contains a term from functions/data/blockedNames.json, or looks like contact details
 * (an email address, a web link, or 7+ digits as in a phone number). To catch tricks, it is compared after:
 * lower case, accents removed, digit and symbol swaps ("sh1t", "@ss"), and spacing removed ("f.u.c.k", "c u n t").
 * "anywhere" terms match inside the squashed name; "word" terms match whole words only, so normal words that
 * contain them ("Scunthorpe", "Hancock", "Penalty Kill") stay allowed.
 */
const LIST = require("./data/blockedNames.json");

const LEET = { 0: "o", 1: "i", 3: "e", 4: "a", 5: "s", 7: "t", 8: "b", "@": "a", "$": "s", "!": "i", "|": "i" };
const stripAccents = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");
const fold = (s) => stripAccents(String(s || "").toLowerCase());
const leet = (s) => s.replace(/[0134578@$!|]/g, c => LEET[c]);

const ANYWHERE = [...new Set(LIST.anywhere.map(fold))];
const WORDS = new Set(LIST.word.map(fold));

/** Words of the name, with runs of single letters joined ("c u n t" → "cunt"). */
function tokens(text) {
  const raw = text.split(/[^a-z]+/).filter(Boolean);
  const out = [];
  let run = "";
  for (const t of raw) {
    if (t.length === 1) { run += t; continue; }
    if (run) { out.push(run); run = ""; }
    out.push(t);
  }
  if (run) out.push(run);
  return out;
}

/** Why a name may not be used ("blocked" | "contact"), or null when it is fine. */
function nameProblem(name) {
  const text = String(name || "");
  if (/[^\s@]+@[^\s@]+\.[a-z]{2,}/i.test(text) || /https?:|www\.|\.(com|net|org|ca|io|gg|ly)\b/i.test(text)) return "contact";
  if ((text.replace(/[\s().+-]/g, "").match(/\d/g) || []).length >= 7) return "contact";

  const folded = fold(text);
  const swapped = leet(folded);
  const squashedDigits = folded.replace(/[^a-z0-9]/g, ""); // keeps numeric terms such as "1488"
  const squashed = swapped.replace(/[^a-z]/g, "");
  if (ANYWHERE.some(t => squashed.includes(t) || squashedDigits.includes(t))) return "blocked";
  for (const t of tokens(swapped)) {
    if (WORDS.has(t) || (t.endsWith("s") && WORDS.has(t.slice(0, -1)))) return "blocked";
  }
  return null;
}

const NAME_REFUSED = "Choose a different name.";

/**
 * Longer text other members see (suggestions). Contact details as for names, but the blocked lists are checked word
 * by word: squashing a whole sentence joins words ("push it" → "pushit"), which a name never does.
 */
function textProblem(text) {
  const raw = String(text || "");
  if (/[^\s@]+@[^\s@]+\.[a-z]{2,}/i.test(raw) || /https?:|www\./i.test(raw)) return "contact";
  if (/\d[\d\s().-]{8,}\d/.test(raw) && (raw.replace(/[\s().+-]/g, "").match(/\d{7,}/))) return "contact";
  for (const t of tokens(leet(fold(raw)))) {
    if (WORDS.has(t) || (t.endsWith("s") && WORDS.has(t.slice(0, -1)))) return "blocked";
    if (ANYWHERE.some(a => t.includes(a))) return "blocked";
  }
  return null;
}
const TEXT_REFUSED = "Remove links, contact details or offensive words, then try again.";

/**
 * A person's first or last name (team owners; CEO, 2026-12-04). Real names hit the team-name lists ("Dick" is a word
 * term, "Shitara" contains an anywhere term), so names are checked as whole words only, against both lists, and a few
 * real names the word list holds are allowed. Letters (any alphabet), spaces, hyphens, apostrophes and periods
 * only, so no links, numbers or contact details.
 */
const REAL_NAMES = new Set(["dick", "dyke"]); // a given name and a surname ("Van Dyke") the word list blocks
function personNameProblem(name) {
  const raw = String(name || "").trim();
  if (!raw) return "empty";
  if (!/^[\p{L}\p{M}][\p{L}\p{M} .'’-]*$/u.test(raw)) return "characters";
  for (const t of fold(raw).split(/[^a-z]+/).filter(Boolean)) {
    if (REAL_NAMES.has(t)) continue;
    if (WORDS.has(t) || ANYWHERE.includes(t)) return "blocked";
  }
  return null;
}
const PERSON_NAME_REFUSED = "Enter your real first and last name.";

module.exports = { nameProblem, NAME_REFUSED, textProblem, TEXT_REFUSED, personNameProblem, PERSON_NAME_REFUSED };
