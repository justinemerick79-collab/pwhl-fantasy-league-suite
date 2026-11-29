/**
 * Minimal HTML table reading for the outside stat pages (College Hockey Inc., Olympedia,
 * swehockey). No dependency: the pages are plain server-rendered tables.
 */
const ENTITIES = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", ndash: "–", mdash: "—", minus: "-" };

function decode(s) {
  return String(s)
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);
}

/** Visible text of an HTML fragment, whitespace collapsed. */
function text(fragment) {
  return decode(String(fragment).replace(/<script[\s\S]*?<\/script>/gi, "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

/**
 * Every <tr> in document order: { header, cells: [text], raw: [cell html], html }.
 * header = the row has <th> cells and no <td> cells.
 */
function tableRows(html) {
  const rows = [];
  for (const m of String(html).matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const raw = [...m[1].matchAll(/<(td|th)\b[^>]*>([\s\S]*?)<\/\1>/gi)];
    const tags = raw.map(c => c[1].toLowerCase());
    rows.push({
      header: tags.length > 0 && tags.every(t => t === "th"),
      cells: raw.map(c => text(c[2])),
      raw: raw.map(c => c[2]),
      html: m[0],
    });
  }
  return rows;
}

/** A number from a stat cell ("12", "+7", "–", "0.984", "1-07:49" → NaN-safe). */
function num(v) {
  const s = String(v ?? "").replace(/[−–]/g, "-").replace(/^\+/, "").trim();
  if (!s || s === "-") return 0;
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

module.exports = { decode, text, tableRows, num };
