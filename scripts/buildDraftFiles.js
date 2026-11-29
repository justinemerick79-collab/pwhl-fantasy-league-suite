/**
 * Builds functions/data/drafts/{year}.json — the PWHL draft order (round, overall pick, team,
 * player, position, former team and league) — from the Wikipedia "{year} PWHL Draft" pages.
 *
 * Why a repo file: the PWHL feed has no draft data (`draftinfo` is empty for every player) and
 * thepwhl.com renders its draft table with JavaScript. The draft happens once a year, so the
 * file is rebuilt once a year (June) and reviewed in a pull request like any other data change.
 *
 *   node scripts/buildDraftFiles.js 2026          # one year
 *   node scripts/buildDraftFiles.js 2023 2024 2025 2026
 *
 * Read-only on the web; writes only the JSON files. Facts only (who was picked where).
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const OUT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../functions/data/drafts");
const ROUND_WORDS = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen"];

/** Wikitext → plain text: links, templates and references removed. */
export function plain(s) {
  return String(s)
    .replace(/<ref[^>]*\/>/g, "")
    .replace(/<ref[^>]*>[\s\S]*?<\/ref>/g, "")
    .replace(/\{\{refn[\s\S]*?\}\}(?=\s*$|\s*\n)/g, "")
    .replace(/\{\{(?:refn|efn)[^{}]*(?:\{\{[^{}]*\}\}[^{}]*)*\}\}/g, "")
    .replace(/\{\{([A-Z]{3})\}\}/g, "$1")
    .replace(/\{\{[^{}]*\}\}/g, "")
    .replace(/\[\[(?:[^|\]]*\|)?([^\]]*)\]\]/g, "$1")
    .replace(/'''?/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Every pick in the "Selections by round" tables of one page's wikitext. */
export function parseDraftWikitext(wikitext) {
  const picks = [];
  const sections = wikitext.split(/^===\s*Round\s+/m).slice(1);
  for (const sec of sections) {
    const word = sec.match(/^(\w+)/)?.[1]?.toLowerCase();
    const round = ROUND_WORDS.indexOf(word) + 1;
    if (round < 1) continue;
    const table = sec.split(/^\|\}/m)[0];
    for (const row of table.split(/^\|-/m)) {
      const head = row.match(/!\s*scope="row"\s*\|\s*(.+)/);
      if (!head) continue;
      const pick = Number(plain(head[1]).replace(/\D/g, ""));
      const cells = row.split("\n").filter(l => /^\|(?!-|\})/.test(l)).map(l => l.slice(1));
      if (!pick || cells.length < 4) continue;
      const [playerCell, natCell, teamCell, formerCell] = cells;
      const player = plain(playerCell);
      const pm = player.match(/^(.*?)\s*\(([A-Z]{1,2})\)\s*$/);
      const former = plain(formerCell);
      const fm = former.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
      picks.push({
        round, pick,
        name: (pm ? pm[1] : player).trim(),
        position: pm ? pm[2] : "",
        nationality: plain(natCell),
        team: plain(teamCell).replace(/\s*\(from .*$/, "").trim(),
        formerTeam: (fm ? fm[1] : former).trim(),
        formerLeague: fm ? fm[2].trim() : "",
      });
    }
  }
  return picks.sort((a, b) => a.pick - b.pick);
}

async function fetchWikitext(year) {
  const url = `https://en.wikipedia.org/w/api.php?action=parse&page=${year}_PWHL_Draft&prop=wikitext&format=json&formatversion=2&redirects=1`;
  const res = await fetch(url, { headers: { "User-Agent": "pwhl-fantasy-draft-import/1.0" } });
  const json = await res.json();
  if (!json.parse) throw new Error(`${year}: ${json.error?.info || "no page"}`);
  return json.parse.wikitext;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const years = process.argv.slice(2);
  if (!years.length) { console.error("Usage: node scripts/buildDraftFiles.js <year> [year...]"); process.exit(1); }
  fs.mkdirSync(OUT_DIR, { recursive: true });
  for (const year of years) {
    const picks = parseDraftWikitext(await fetchWikitext(year));
    const out = { year: Number(year), source: `https://en.wikipedia.org/wiki/${year}_PWHL_Draft`, retrieved: new Date().toISOString().slice(0, 10), picks };
    fs.writeFileSync(path.join(OUT_DIR, `${year}.json`), JSON.stringify(out, null, 2) + "\n");
    console.log(`${year}: ${picks.length} picks, rounds 1–${Math.max(...picks.map(p => p.round))} → functions/data/drafts/${year}.json`);
  }
}
