import { db } from '../firebase.js';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { withRetry } from './retry';

// One download of a season's games and saved box scores, shared by every caller for a short time (mobile speed
// plan A1, 2026-12-05). Before, the player card downloaded both lists twice per tap (season totals, then last 5
// games), and the Players screen once more on every open. Estimate: 180 games × ~40 KB box score ≈ 7 MB per list
// at season end.
//
// - Calls for the same season while a download runs share it.
// - A finished download is reused for CACHE_MS, then read again. Only one season is kept, to limit memory on phones.
// - Box scores keep only the fields the stat code reads (lineups, goalies, scoring plays), so the full feed
//   documents are not held in memory.
// - A failed download is not kept: the next call tries again.
//
// Server-made per-player records (plan B1) replace this download later.

const CACHE_MS = 2 * 60 * 1000;
// A full season is a large download on a slow phone link: wait longer than for small reads before a retry.
const READ_TIMEOUT_MS = 30000;

let entry = null; // { seasonId, at, promise }

const slimSummary = (id, s) => ({
  id,
  season_id: s.season_id,
  goals: Array.isArray(s.goals) ? s.goals : [],
  home_team_lineup: { players: s.home_team_lineup?.players || [] },
  visitor_team_lineup: { players: s.visitor_team_lineup?.players || [] },
  goalies: { home: s.goalies?.home || [], visitor: s.goalies?.visitor || [] },
});

async function download(sId) {
  const seasonValues = [sId, Number(sId)];
  const [gamesSnap, summariesSnap] = await Promise.all([
    withRetry(() => getDocs(query(collection(db, 'pwhl_games'), where('season_id', 'in', seasonValues))),
      { label: `Season ${sId} games`, timeoutMs: READ_TIMEOUT_MS }),
    withRetry(() => getDocs(query(collection(db, 'pwhl_game_summaries'), where('season_id', 'in', seasonValues))),
      { label: `Season ${sId} box scores`, timeoutMs: READ_TIMEOUT_MS }),
  ]);
  return {
    games: gamesSnap.docs.map(d => ({ id: d.id, ...d.data() })),
    summaries: summariesSnap.docs.map(d => slimSummary(d.id, d.data())),
  };
}

/**
 * The season's games and box scores. → { games: [{ id, ...game }], summaries: [{ id, goals, home_team_lineup,
 * visitor_team_lineup, goalies }] }. The arrays are shared between callers: do not change them.
 */
export function loadSeasonBoxScores(seasonId) {
  const sId = String(seasonId);
  const now = Date.now();
  if (entry && entry.seasonId === sId && (entry.at === null || now - entry.at < CACHE_MS)) return entry.promise;

  const mine = { seasonId: sId, at: null, promise: null };
  mine.promise = download(sId).then(
    (data) => { mine.at = Date.now(); return data; },
    (err) => { if (entry === mine) entry = null; throw err; },
  );
  entry = mine;
  return mine.promise;
}
