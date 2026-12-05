// The season reference file (players, PWHL teams, games, projections) from the CDN: functions/seasonBundle.js.
// Phase 2 speed plan, 2026-12-04. One cached download per season instead of ~1,000 document reads per visit.
// Any failure throws, and the caller falls back to reading Firestore directly.
import { loadBundle, namedQuery, getDocsFromCache } from 'firebase/firestore';
import { app, db, usingFullEmulator } from '../firebase';

const PRODUCTION_ORIGIN = 'https://pwhl-fantasy-mobile-26.web.app';

/**
 * Where the file is: the Hosting rewrite in production, the Functions emulator in `?emulator` mode.
 * `version` (pwhl_seasons/{S}.dataVersion) changes with every sync, so the CDN can keep each version a day.
 */
export function seasonBundleUrl(seasonId, version) {
  const v = version ? `?v=${encodeURIComponent(version)}` : '';
  const path = `/bundles/season/${encodeURIComponent(seasonId)}${v}`;
  if (usingFullEmulator) return `http://127.0.0.1:5001/${app.options.projectId}/us-central1/seasonBundle${path}`;
  const host = typeof window !== 'undefined' ? window.location.hostname : '';
  // `npm run dev` without the emulator reads production data, but Vite has no /bundles rewrite.
  if (host === 'localhost' || host === '127.0.0.1') return `${PRODUCTION_ORIGIN}${path}`;
  return path;
}

// Named queries in the file (keep in step with functions/seasonBundle.js#seasonQueries).
const PARTS = ['players', 'teams', 'games', 'projections'];

/**
 * Downloads and loads one season's file, then reads its named queries from the local cache.
 * @returns {Promise<{ resolvedSeasonId: string, isFallback: boolean, players, teams, games, projections }>}
 *   each part is a QuerySnapshot
 */
export async function loadSeasonBundle(seasonId, { version } = {}) {
  const sId = String(seasonId);
  const res = await fetch(seasonBundleUrl(sId, version));
  if (!res.ok) throw new Error(`Season file ${sId}: HTTP ${res.status}`);
  const resolvedSeasonId = res.headers.get('X-Resolved-Season') || sId;
  const isFallback = res.headers.get('X-Fallback-Season') === '1';
  await loadBundle(db, await res.arrayBuffer());
  const snaps = await Promise.all(PARTS.map(async (part) => {
    const q = await namedQuery(db, `season-${sId}-${part}`);
    if (!q) throw new Error(`Season file ${sId}: no "${part}" query`);
    return getDocsFromCache(q);
  }));
  const [players, teams, games, projections] = snaps;
  return { resolvedSeasonId, isFallback, players, teams, games, projections };
}
