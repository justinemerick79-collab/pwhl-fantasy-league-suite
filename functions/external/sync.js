/**
 * Outside-league stats sync: NCAA (College Hockey Inc.), Olympics (Olympedia), SDHL (swehockey).
 * Writes season-total rows to external_player_seasons/{rowId} and one summary per page to
 * external_sources/{pageKey}. Used by the admin callable runExternalSync and by the weekly
 * scheduled job; the projection engine (functions/projections) reads the rows.
 *
 * Terms practice (see plan, 2026-11-28): facts only (season totals), one request at a time with a
 * delay (Olympedia asks for 10 s), weekly at most, credit kept with every page summary.
 *
 * Sanity guard: a page that parses to fewer than half the rows it had last time (or to none) is
 * not written. A changed page layout must never wipe good data.
 */
const { Timestamp } = require("firebase-admin/firestore");
const P = require("./parsers");

const CREDITS = {
  ncaa: "College Hockey Inc. (collegehockeyinc.com)",
  olympics: "Olympedia (olympedia.org)",
  sdhl: "Swedish Ice Hockey Association (stats.swehockey.se)",
};
const DELAY_MS = { "collegehockeyinc.com": 2000, "www.olympedia.org": 10000, "stats.swehockey.se": 2000 };

/** Hockey season label of the season in progress on `date` (Aug → next July). */
function seasonLabelFor(date = new Date()) {
  const y = date.getUTCFullYear(), m = date.getUTCMonth() + 1;
  const start = m >= 8 ? y : y - 1;
  return `${start}-${String(start + 1).slice(2)}`;
}
const endYY = (label) => Number(label.slice(0, 4)) + 1 - 2000;

/** SDHL competition ids on swehockey, by season (from its season selector). */
const SDHL_COMPETITIONS = { "2021-22": 13334, "2022-23": 14636, "2023-24": 15692, "2024-25": 17265, "2025-26": 18267, "2026-27": 20960 };
/** Olympedia result ids of the women's tournament. */
const OLYMPICS = [{ games: "2022", season: "2021-22", id: 19020240 }, { games: "2026", season: "2025-26", id: 15000740 }];
const NCAA_FIRST_SEASON = "2021-22"; // College Hockey Inc. national pages start here

/**
 * The pages to fetch.
 * @param {'current'|'all'} scope  current = the season in progress (NCAA and SDHL only; weekly job);
 *   all = every season back to 2021-22 plus both Olympics (first run / backfill).
 */
function pagesFor(scope = "current", now = new Date()) {
  const current = seasonLabelFor(now);
  const labels = [];
  for (let y = Number(NCAA_FIRST_SEASON.slice(0, 4)); y <= Number(current.slice(0, 4)); y++) labels.push(`${y}-${String(y + 1).slice(2)}`);
  const seasons = scope === "all" ? labels : [current];
  const pages = [];
  for (const s of seasons) {
    const yy = String(endYY(s)).padStart(2, "0");
    pages.push({ key: `ncaa_skaters_${s}`, source: "ncaa", season: s, url: `https://collegehockeyinc.com/women/national/natplayer${yy}.php`, parse: (h) => P.parseChiSkaters(h, s) });
    pages.push({ key: `ncaa_goalies_${s}`, source: "ncaa", season: s, url: `https://collegehockeyinc.com/women/national/natgoalie${yy}.php`, parse: (h) => P.parseChiGoalies(h, s) });
    if (SDHL_COMPETITIONS[s]) pages.push({ key: `sdhl_${s}`, source: "sdhl", season: s, url: `https://stats.swehockey.se/Teams/Info/PlayersByTeam/${SDHL_COMPETITIONS[s]}`, parse: (h) => P.parseSwehockeyTeams(h, s) });
  }
  if (scope === "all") {
    for (const o of OLYMPICS) pages.push({ key: `olympics_${o.games}`, source: "olympics", season: o.season, url: `https://www.olympedia.org/results/${o.id}`, parse: (h) => P.parseOlympedia(h, o.season, o.games) });
  }
  return pages;
}

async function defaultFetchHtml(url) {
  const res = await fetch(url, { headers: { "User-Agent": "pwhl-fantasy-stats/1.0 (season totals; weekly)" } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

async function commitInChunks(db, writes) {
  for (let i = 0; i < writes.length; i += 450) {
    const batch = db.batch();
    for (const [ref, data] of writes.slice(i, i + 450)) batch.set(ref, data, { merge: true });
    await batch.commit();
  }
}

/**
 * @param {FirebaseFirestore.Firestore} db
 * @param {{scope?: 'current'|'all', pages?: object[], fetchHtml?: (url:string)=>Promise<string>, log?: Function, sleepMs?: number|null, now?: Date}} [opts]
 *   sleepMs null = the per-host delays above; a number overrides them (tests pass 0).
 * @returns {Promise<{pages: object[], rows: number, errors: number}>}
 */
async function runExternalSync(db, { scope = "current", pages, fetchHtml = defaultFetchHtml, log = console.log, sleepMs = null, now = new Date() } = {}) {
  const list = pages || pagesFor(scope, now);
  const results = [];
  let total = 0, errors = 0, first = true;
  for (const page of list) {
    const host = new URL(page.url).host;
    if (!first) await new Promise(r => setTimeout(r, sleepMs ?? DELAY_MS[host] ?? 2000));
    first = false;
    const metaRef = db.collection("external_sources").doc(page.key);
    try {
      const rows = page.parse(await fetchHtml(page.url));
      const prev = (await metaRef.get()).data();
      if (rows.length === 0 || (prev?.rows && rows.length < prev.rows * 0.5)) {
        errors++;
        const msg = `${page.key}: parsed ${rows.length} rows (last time ${prev?.rows ?? 0}) — page layout may have changed; kept the old data`;
        log(`[External] ${msg}`);
        await metaRef.set({ lastError: msg, lastErrorAt: Timestamp.now() }, { merge: true });
        results.push({ key: page.key, rows: rows.length, kept: true });
        continue;
      }
      const fetchedAt = Timestamp.now();
      await commitInChunks(db, rows.map(r => [db.collection("external_player_seasons").doc(P.rowId(r)), { ...r, pageKey: page.key, fetchedAt }]));
      await metaRef.set({ source: page.source, season: page.season, url: page.url, credit: CREDITS[page.source], rows: rows.length, fetchedAt, lastError: null }, { merge: true });
      total += rows.length;
      results.push({ key: page.key, rows: rows.length });
      log(`[External] ${page.key}: ${rows.length} rows`);
    } catch (err) {
      errors++;
      log(`[External] ${page.key} failed: ${err.message || err}`);
      await metaRef.set({ lastError: String(err.message || err), lastErrorAt: Timestamp.now() }, { merge: true });
      results.push({ key: page.key, error: String(err.message || err) });
    }
  }
  return { pages: results, rows: total, errors };
}

module.exports = { runExternalSync, pagesFor, seasonLabelFor, SDHL_COMPETITIONS, OLYMPICS, CREDITS };
