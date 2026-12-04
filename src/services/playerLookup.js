import { db } from '../firebase.js';
import { collection, doc, getDoc, getDocs, query, where } from 'firebase/firestore';

/**
 * Name / position / PWHL team for a known set of player ids, without reading all of `pwhl_players`.
 *
 * pwhl_players doc ids are "<seasonId>_<playerId>" while rosters, trades and claims hold the bare id. Each id
 * is read from the league season's doc; ids with no doc there fall back to any season's doc by `player_id`
 * (the newest season wins), the same rule as `functions/rosterActions.js#resolvePosition`. Ids found nowhere
 * are left out — `playerInfo()` then shows "Player {id}".
 *
 * Returns { [id]: { id, name, pos, teamCode, image } }. `teamCode` maps the doc's PWHL team id through `pwhl_teams`;
 * a player with no team gets 'FA' (shown as the dashed chip by PwhlTeamLabel).
 */
export async function loadPlayersById(seasonId, playerIds) {
  const ids = [...new Set((playerIds || []).filter(id => id !== undefined && id !== null && id !== '').map(String))];
  if (ids.length === 0) return {};

  const found = {};
  if (seasonId) {
    const snaps = await Promise.all(ids.map(id => getDoc(doc(db, 'pwhl_players', `${seasonId}_${id}`))));
    snaps.forEach((snap, i) => { if (snap.exists()) found[ids[i]] = snap.data(); });
  }

  // Not in the league season: any season's doc. `player_id` is stored as string or number, so query both
  // (an `in` takes at most 30 values → 15 ids per query).
  const missing = ids.filter(id => !found[id]);
  for (let i = 0; i < missing.length; i += 15) {
    const chunk = missing.slice(i, i + 15);
    const values = chunk.flatMap(id => (/^\d+$/.test(id) ? [id, Number(id)] : [id]));
    const snap = await getDocs(query(collection(db, 'pwhl_players'), where('player_id', 'in', values)));
    snap.forEach(d => {
      const data = d.data();
      const id = String(data.player_id);
      const prev = found[id];
      if (!prev || Number(data.season_id) > Number(prev.season_id)) found[id] = data;
    });
  }

  // PWHL team ids are stable across seasons, so the small team list maps any season's doc.
  const teamsSnap = await getDocs(collection(db, 'pwhl_teams'));
  const teamCodeById = {};
  teamsSnap.forEach(tDoc => {
    const t = tDoc.data();
    const tid = String(t.id ?? t.team_id ?? tDoc.id.split('_').pop());
    if (t.code) teamCodeById[tid] = t.code;
  });

  const map = {};
  Object.entries(found).forEach(([id, p]) => {
    const teamId = p.current_team_id ?? p.team_id;
    map[id] = {
      id,
      name: p.name || `${p.first_name || ''} ${p.last_name || ''}`.trim(),
      pos: p.position || 'F',
      image: typeof p.player_image === 'string' ? p.player_image : '',
      teamCode: p.team_code || (teamId != null ? teamCodeById[String(teamId)] : '') || 'FA'
    };
  });
  return map;
}
