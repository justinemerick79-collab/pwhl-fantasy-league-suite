/**
 * Player-name matching across sources (PWHL feed, College Hockey Inc., Olympedia,
 * swehockey, draft files). Moved here from scripts/importDraftData.js so every matcher
 * uses one set of rules.
 */

/** Lower case, accents removed, punctuation → space, single spaces. "Müller-Bélanger" → "muller belanger". */
function normName(s) {
  return String(s || "")
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/ø/gi, "o").replace(/æ/gi, "ae").replace(/ß/g, "ss").replace(/ł/gi, "l")
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** "Last, First" (swehockey) → "First Last". Other forms unchanged. */
function firstLast(s) {
  const str = String(s || "").trim();
  const m = str.match(/^([^,]+),\s*(.+)$/);
  return m ? `${m[2]} ${m[1]}` : str;
}

/** { first, last } of a normalized "first last" name. Last = everything after the first word. */
function splitName(norm) {
  const parts = normName(norm).split(" ").filter(Boolean);
  return { first: parts[0] || "", last: parts.slice(1).join(" ") };
}

/**
 * Do two names mean the same player?
 *  - exact normalized match, or
 *  - same last name and first names agree on a prefix (Jenn / Jennifer, Abby / Abbey: 3 letters), or
 *  - first names agree and one last name contains the other (Curl / Curl-Salemme).
 */
function isNameMatch(a, b) {
  const na = normName(a), nb = normName(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  const A = splitName(na), B = splitName(nb);
  if (!A.last || !B.last) return false;
  const firstClose = A.first.startsWith(B.first) || B.first.startsWith(A.first) || A.first.slice(0, 3) === B.first.slice(0, 3);
  if (A.last === B.last && firstClose) return true;
  const lastWords = (x) => x.last.split(" ");
  const lastOverlap = lastWords(A).some(w => w.length > 2 && lastWords(B).includes(w));
  return (A.first === B.first || A.first.slice(0, 3) === B.first.slice(0, 3)) && lastOverlap;
}

/** F / D / G family of a position label from any source. */
function posFamily(p) {
  const s = String(p || "").toUpperCase();
  if (s.startsWith("G")) return "G";
  if (s.startsWith("D") || s === "LD" || s === "RD" || s.includes("DEFEN")) return "D";
  return "F";
}

module.exports = { normName, firstLast, splitName, isNameMatch, posFamily };
