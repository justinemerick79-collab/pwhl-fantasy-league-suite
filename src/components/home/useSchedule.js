import { useEffect, useState } from 'react';
import { collection, doc, getDoc, limit, onSnapshot, orderBy, query, where } from 'firebase/firestore';
import { db } from '../../firebase.js';
import { useLiveGames } from '../../hooks/useLiveStats';
import { getPSTDateStr } from '../../services/leagueService';
import { scheduleGames } from '../../services/pwhlSchedule';
import { pwhlTeamLogo } from '../../services/pwhlTeamLogo';

// Home's PWHL schedule data. Public: works signed out (firestore.rules allows single docs and lists of 50 at most).
// Reads: one listener on pwhl_games from today (Pacific) on, live_state/current, and each team doc once for logos.
// State is set only in listener and promise callbacks, stamped with what it was loaded for.

const ROWS = 40;

export function useSchedule() {
  // The day is fixed when Home opens; a reload picks up a new day.
  const [todayPST] = useState(() => getPSTDateStr(new Date()));
  const [rows, setRows] = useState(undefined); // undefined = loading
  const live = useLiveGames();

  useEffect(() => onSnapshot(
    query(collection(db, 'pwhl_games'), where('date_played', '>=', todayPST), orderBy('date_played'), limit(ROWS)),
    (snap) => setRows({ at: Date.now(), list: snap.docs.map(d => ({ id: d.id, ...d.data() })) }),
    (err) => { console.error('Schedule listener failed:', err); setRows({ at: 0, list: [] }); },
  ), [todayPST]);

  // Team docs are `<season>_<team>`; read each once for its logo.
  const teamKeys = [...new Set((rows?.list || []).flatMap(g => [g.home_team, g.visiting_team]
    .filter(Boolean).map(t => `${g.season_id}_${t}`)))].sort().join(',');
  const [teams, setTeams] = useState({ key: '', byId: {} });
  useEffect(() => {
    if (!teamKeys) return undefined;
    let cancelled = false;
    Promise.all(teamKeys.split(',').map(k => getDoc(doc(db, 'pwhl_teams', k)).catch(() => null))).then(snaps => {
      if (cancelled) return;
      const byId = {};
      for (const s of snaps) {
        if (!s?.exists()) continue;
        const t = s.data();
        byId[String(t.id)] = { code: t.code, name: t.name, logo: pwhlTeamLogo(t) };
      }
      setTeams({ key: teamKeys, byId });
    });
    return () => { cancelled = true; };
  }, [teamKeys]);

  const teamsById = teams.key === teamKeys ? teams.byId : {};
  const games = rows ? scheduleGames(rows.list, { todayPST, live, teamsById }) : [];
  return { games, loading: rows === undefined, at: rows?.at || 0 };
}

/** game_box_scores/{gameId} while the tray is open on a started game, else null. */
export function useBoxScore(gameId) {
  const [box, setBox] = useState({ id: null, data: null });
  useEffect(() => {
    if (!gameId) return undefined;
    return onSnapshot(
      doc(db, 'game_box_scores', gameId),
      (s) => setBox({ id: gameId, data: s.exists() ? s.data() : null }),
      () => setBox({ id: gameId, data: null }),
    );
  }, [gameId]);
  return box.id === gameId ? box.data : null;
}
