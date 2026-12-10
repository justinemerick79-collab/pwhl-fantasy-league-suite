import { db } from '../firebase.js';
import { collection, doc, documentId, getDoc, getDocs, limit, orderBy, query, where } from 'firebase/firestore';
import { resolveUniverseSeason } from './pwhlService';
import { withRetry } from './retry';
import { pwhlTeamLogo } from './pwhlTeamLogo';

// Matchup reads only what it shows (mobile speed plan C1, 2026-12-05), the same way Roster does since Phase 1:
// the two teams' players, the season's PWHL teams (once per season), the viewed day's games, and the lineups of the
// viewed week plus the last one saved before it. Before, Matchup waited for the whole season file (every player,
// projection and game of the season, about 2.25 MB at season end) and read every lineup either team had saved.

/** Every player id a team doc names: its roster, starters and bench (ids as strings). */
export function teamPlayerIds(team) {
  const ids = [];
  const add = (p) => {
    const id = typeof p === 'object' && p !== null ? (p.id || p.player_id) : p;
    if (id !== undefined && id !== null && id !== '') ids.push(String(id));
  };
  (team?.players || []).forEach(add);
  (team?.activePlayers || []).forEach(add);
  (team?.benchPlayers || []).forEach(add);
  return ids;
}

/** Every player id a set of daily_lineups docs names (starters and bench). */
export function lineupPlayerIds(lineups) {
  const ids = [];
  Object.values(lineups || {}).forEach(l => {
    Object.values(l?.activeLineup || {}).forEach(id => { if (id) ids.push(String(id)); });
    (l?.bench || []).forEach(id => { if (id) ids.push(String(id)); });
  });
  return ids;
}

/**
 * Raw pwhl_players docs for these ids, into `cache` ({ [id]: doc | null }), read once per season.
 * Each id is read from the league season's doc (`<season>_<id>`). An id with none there uses the newest doc of any
 * season, marked `otherSeason` (shown with team FA): a rostered player must never vanish (CLAUDE.md, "Season player
 * universe"). Ids found nowhere stay null and show as "Player {id}".
 */
export async function loadPlayerDocs(seasonId, ids, cache) {
  const missing = [...new Set(ids)].filter(id => !(id in cache));
  if (missing.length === 0) return;
  const snaps = await Promise.all(missing.map(id => getDoc(doc(db, 'pwhl_players', `${seasonId}_${id}`))));
  snaps.forEach((snap, i) => { cache[missing[i]] = snap.exists() ? snap.data() : null; });
  const none = missing.filter(id => cache[id] === null);
  // player_id is stored as string or number: query both (an `in` takes at most 30 values → 15 ids a query).
  for (let i = 0; i < none.length; i += 15) {
    const chunk = none.slice(i, i + 15);
    const values = chunk.flatMap(id => (/^\d+$/.test(id) ? [id, Number(id)] : [id]));
    const snap = await getDocs(query(collection(db, 'pwhl_players'), where('player_id', 'in', values)));
    snap.forEach(d => {
      const x = d.data();
      const id = String(x.player_id);
      const prev = cache[id];
      if (!prev || Number(x.season_id) > Number(prev.season_id)) {
        cache[id] = { ...x, current_team_id: '', team_id: '', team_name: '', otherSeason: true };
      }
    });
  }
}

/**
 * The season's PWHL teams → { [teamId]: { code, logo } }, the same shape as DataContext's pwhlTeams.
 * An upcoming season with no teams yet uses the season the app falls back to (pwhlService.resolveUniverseSeason).
 */
export async function loadSeasonPwhlTeams(seasonId, seasons) {
  const teamsFor = (sId) => withRetry(() => getDocs(query(collection(db, 'pwhl_teams'),
    where('season_id', 'in', [String(sId), Number(sId)]))), { label: 'PWHL teams' });
  let snap = await teamsFor(seasonId);
  if (snap.empty) {
    const universe = resolveUniverseSeason(seasonId, seasons, false);
    if (universe.isFallback) snap = await teamsFor(universe.seasonId);
  }
  const teams = {};
  snap.docs.forEach(d => {
    const t = d.data();
    teams[String(t.id)] = { code: t.code || t.name || t.id, name: t.name || '', logo: pwhlTeamLogo(t) };
  });
  return teams;
}

/** One day's PWHL games ("YYYY-MM-DD"; `date_played` may carry a time after the date). */
export async function loadDayGames(day) {
  const snap = await withRetry(() => getDocs(query(collection(db, 'pwhl_games'),
    where('date_played', '>=', day), where('date_played', '<=', `${day}`), limit(50))), { label: 'Day games' });
  return snap.docs
    .map(d => ({ id: d.id, ...d.data() }))
    .filter(g => String(g.date_played || g.date || '').split('T')[0].split(' ')[0] === day);
}

/**
 * A team's daily_lineups docs from `startDay` to `endDay` (doc ids are the days), plus the last one saved before
 * `startDay` — what `matchupScore.lineupForDay` needs for every day of the range ("the day's lineup, else the last
 * saved"). The range is by doc id, so a lineup saved before the `date` field existed is still found; the one before
 * uses `date`, as settlement does (Firestore cannot read doc ids newest first).
 * → { "YYYY-MM-DD": doc }
 */
export async function loadLineupsForRange(leagueId, teamId, startDay, endDay) {
  const ref = collection(db, `fantasy_leagues/${leagueId}/teams/${teamId}/daily_lineups`);
  const [inRange, before] = await Promise.all([
    getDocs(query(ref, where(documentId(), '>=', startDay), where(documentId(), '<=', endDay))),
    // The same "last saved before" query as settlement (functions/dailyGameStats.js) and leagueService.getDailyLineup.
    getDocs(query(ref, where('date', '<', startDay), orderBy('date', 'desc'), limit(1))),
  ]);
  const out = {};
  before.docs.forEach(d => { out[d.id] = d.data(); });
  inRange.docs.forEach(d => { out[d.id] = d.data(); });
  return out;
}
