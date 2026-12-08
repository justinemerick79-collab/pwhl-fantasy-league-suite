/**
 * One cached file per season with the PWHL reference data every screen needs: players, PWHL teams, games and
 * projections (Phase 2 speed plan; CEO 2026-12-04: PWHL reference data may be read by anyone).
 *
 * Served at /bundles/season/<seasonId>?v=<dataVersion> through a Hosting rewrite (firebase.json). The sync and
 * each projections run write pwhl_seasons/{S}.dataVersion, so a change gives the file a new URL, and the CDN and
 * browser keep each version a day (VERSIONED_SECONDS). Without ?v (seasons list not loaded yet) the CDN keeps it
 * CDN_SECONDS and a browser BROWSER_SECONDS. The browser loads it with `loadBundle` and reads the named queries from its
 * cache (src/contexts/DataContext.jsx). A Firestore bundle skips security rules, so it holds only public data.
 *
 * The player list uses the season fallback rule (functions/universeSeason.js, one rule each side): an upcoming
 * season with no players yet serves the latest earlier regular season. The header X-Resolved-Season says which.
 *
 * Named queries (keep in step with DataContext.SEASON_BUNDLE_QUERIES):
 *   season-<S>-players, season-<S>-teams, season-<S>-games, season-<S>-projections
 */
const zlib = require("zlib");
const { loadSeasonPlayerPool } = require("./universeSeason");

const CDN_SECONDS = 1800;
const BROWSER_SECONDS = 300;
// With ?v=<pwhl_seasons/{S}.dataVersion> the URL changes whenever the sync or a projections run changes the data,
// so the file can be kept a day: a new version is a new URL and the CDN fetches it at once.
const VERSIONED_SECONDS = 86400;
const SEASON_ID_RE = /^\d{1,4}$/;
const VERSION_RE = /^\d{1,15}$/;

function seasonQueries(db, requested, resolved) {
  const inSeason = (col, sId) => db.collection(col).where("season_id", "in", [String(sId), Number(sId)]);
  return {
    [`season-${requested}-players`]: inSeason("pwhl_players", resolved),
    [`season-${requested}-teams`]: inSeason("pwhl_teams", resolved),
    [`season-${requested}-games`]: inSeason("pwhl_games", resolved),
    // Projections belong to the requested season, as in the browser before (DataContext).
    [`season-${requested}-projections`]: db.collection(`pwhl_projections/${requested}/player_projections`),
  };
}

/** Builds the bundle bytes for a season. Returns { bytes, resolvedSeasonId, isFallback }. */
async function buildSeasonBundle(db, seasonId) {
  const requested = String(seasonId);
  // Same fallback rule as the browser: one read here decides which season's players, teams and games to bundle.
  const pool = await loadSeasonPlayerPool(db, requested);
  const resolved = pool.seasonId;
  const bundle = db.bundle(`season-${requested}`);
  const queries = seasonQueries(db, requested, resolved);
  const snaps = await Promise.all(Object.values(queries).map(q => q.get()));
  Object.keys(queries).forEach((name, i) => bundle.add(name, snaps[i]));
  return { bytes: bundle.build(), resolvedSeasonId: resolved, isFallback: pool.isFallback };
}

/** HTTP handler: GET /bundles/season/<id>. */
async function handleSeasonBundle(db, req, res) {
  // Public data: any origin may read it (the emulator's dev server is on another origin).
  res.set("Access-Control-Allow-Origin", "*");
  res.set("Access-Control-Expose-Headers", "X-Resolved-Season, X-Fallback-Season");
  if (req.method === "OPTIONS") { res.status(204).send(""); return; }
  if (req.method !== "GET" && req.method !== "HEAD") { res.status(405).send("Method not allowed"); return; }

  const match = /\/bundles\/season\/([^/?#]+)/.exec(req.path || "");
  const seasonId = match ? decodeURIComponent(match[1]) : String(req.query.season || "");
  if (!SEASON_ID_RE.test(seasonId)) { res.status(400).send("Unknown season"); return; }

  try {
    const { bytes, resolvedSeasonId, isFallback } = await buildSeasonBundle(db, seasonId);
    const versioned = VERSION_RE.test(String(req.query.v || ""));
    res.set("Cache-Control", versioned
      ? `public, max-age=${VERSIONED_SECONDS}, s-maxage=${VERSIONED_SECONDS}`
      : `public, max-age=${BROWSER_SECONDS}, s-maxage=${CDN_SECONDS}`);
    res.set("Content-Type", "application/octet-stream");
    res.set("X-Resolved-Season", resolvedSeasonId);
    res.set("X-Fallback-Season", isFallback ? "1" : "0");
    res.set("Vary", "Accept-Encoding");
    if (/\bgzip\b/.test(String(req.get("accept-encoding") || ""))) {
      res.set("Content-Encoding", "gzip");
      res.status(200).send(zlib.gzipSync(bytes));
    } else {
      res.status(200).send(bytes);
    }
  } catch (err) {
    console.error(`[seasonBundle] Season ${seasonId} failed:`, err);
    // Never cache a failure: the browser falls back to direct reads.
    res.set("Cache-Control", "no-store");
    res.status(500).send("Bundle failed");
  }
}

module.exports = { buildSeasonBundle, handleSeasonBundle, seasonQueries, CDN_SECONDS };
