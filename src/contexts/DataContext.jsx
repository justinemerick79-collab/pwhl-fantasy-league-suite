import { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from './AuthContext';
import { db } from '../firebase';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { resolveUniverseSeason } from '../services/pwhlService';
import { withRetry } from '../services/retry';
import { loadSeasonBundle } from '../services/seasonBundle';
import { pwhlTeamLogo } from '../services/pwhlTeamLogo';

// A full season is several hundred documents; on a slow phone link one try can take long. Wait longer than for
// small reads before a retry, so a slow download is not cut off and started again.
const SEASONS_WAIT_MS = 3000;
const SEASON_READ_TIMEOUT_MS = 30000;

const DataContext = createContext();

export function useData() {
  return useContext(DataContext);
}

function normalizePosition(pos) {
  if (!pos) return 'F';
  const up = String(pos).toUpperCase().trim();
  if (
    ['F', 'FORWARD', 'FORWARDS', 'C', 'CENTER', 'CENTRE', 'LW', 'LEFT WING', 'LEFTWING', 'RW', 'RIGHT WING', 'RIGHTWING'].includes(up) ||
    up.includes('WING') ||
    up.includes('FORWARD') ||
    up.includes('CENTER') ||
    up.includes('CENTRE')
  ) {
    return 'F';
  }
  if (
    ['D', 'RD', 'LD', 'DEFENSE', 'DEFENCE', 'DEFENDER', 'DEFENDERS', 'DEFENSEMAN', 'DEFENSEMEN', 'DEFENSMAN', 'RIGHT DEFENSE', 'RIGHT DEFENCE', 'LEFT DEFENSE', 'LEFT DEFENCE'].includes(up) ||
    up.includes('DEFENSE') ||
    up.includes('DEFENCE') ||
    up.includes('DEFENDER') ||
    up.includes('DEFENSEMAN') ||
    up.includes('DEFENSEMEN')
  ) {
    return 'D';
  }
  if (
    ['G', 'GOALIE', 'GOALIES', 'GOALTENDER', 'GOALTENDERS'].includes(up) ||
    up.includes('GOAL')
  ) {
    return 'G';
  }
  return 'F';
}


/**
 * One pwhl_players doc → the player object every screen reads (id, name, pos, team_id, …, then the raw fields).
 * Also used by Matchup, which reads only its two teams' players (services/matchupData.js), so both give one shape.
 */
export function toSeasonPlayer(p, idStr = String(p.player_id || p.id)) {
  return {
    id: idStr,
    first_name: p.first_name || '',
    last_name: p.last_name || '',
    name: p.name || `${p.first_name || ''} ${p.last_name || ''}`.trim() || 'Unknown Player',
    pos: normalizePosition(p.position),
    team_id: p.current_team_id || p.team_id || '',
    jersey_number: p.tp_jersey_number || p.jersey_number || '',
    player_image: p.player_image || '',
    shoots: p.shoots || '',
    hometown: p.hometown || p.homeplace || '',
    height: p.height || p.h || '',
    weight: p.weight || p.w || '',
    birthdate: p.birthdate || p.rawbirthdate || '',
    ...p
  };
}

export function DataProvider({ children }) {
  const [seasons, setSeasons] = useState([]);
  // The list for loadSeasonData (season file version), read without making it a dependency of that callback.
  const seasonsRef = useRef([]);
  useEffect(() => { seasonsRef.current = seasons; }, [seasons]);
  // Settles when the seasons list has loaded (or failed). A season load waits for it, up to SEASONS_WAIT_MS, so the
  // season file is asked for with its version: screens start their season load before the list arrives.
  const seasonsSettledRef = useRef(null);
  if (seasonsSettledRef.current === null) {
    let settle;
    seasonsSettledRef.current = { promise: new Promise(r => { settle = r; }), settle };
  }
  const [seasonsLoading, setSeasonsLoading] = useState(true);
  
  // React state for triggering component re-renders
  const [seasonCache, setSeasonCache] = useState({});
  const [loadingStates, setLoadingStates] = useState({});

  // Refs for synchronous checks to prevent stale state closures and infinite loop triggers
  const cacheRef = useRef({});
  const loadingStatesRef = useRef({});

  // Seasons list, once the user is signed in. The rules refuse it while signed out, and a load at mount (before
  // login) failed and never retried, so after a login Matchup showed "No schedule yet" until a reload (2026-12-02).
  const { currentUser } = useAuth();
  const uid = currentUser?.uid || null;
  useEffect(() => {
    if (!uid) return;
    async function loadSeasons() {
      try {
        const snap = await withRetry(() => getDocs(collection(db, 'pwhl_seasons')), { label: 'Seasons' });
        const list = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        seasonsRef.current = list;
        setSeasons(list);
      } catch (err) {
        console.error("Error loading seasons in DataContext:", err);
      } finally {
        setSeasonsLoading(false);
        seasonsSettledRef.current.settle();
      }
    }
    loadSeasons();
  }, [uid]);

  const loadSeasonData = useCallback(async (seasonId) => {
    if (!seasonId) return;
    const sId = String(seasonId);
    
    // Synchronous ref check prevents concurrent duplicate calls
    if (cacheRef.current[sId] || loadingStatesRef.current[sId]) return;

    // Mark as loading in ref instantly
    loadingStatesRef.current[sId] = true;
    setLoadingStates(prev => ({ ...prev, [sId]: true }));

    try {
      // Season data: the CDN season file first (services/seasonBundle.js, Phase 2 speed plan), else direct reads.
      let rawPlayers, resolvedSeasonId, fallbackActive, teamsSnap, projectionsSnap, gamesSnap;
      try {
        await Promise.race([seasonsSettledRef.current.promise, new Promise(r => setTimeout(r, SEASONS_WAIT_MS))]);
        const version = seasonsRef.current.find(s => String(s.id) === sId)?.dataVersion;
        const file = await loadSeasonBundle(sId, { version });
        rawPlayers = file.players.docs.map(d => d.data());
        resolvedSeasonId = file.resolvedSeasonId;
        fallbackActive = file.isFallback;
        teamsSnap = file.teams;
        projectionsSnap = file.projections;
        gamesSnap = file.games;
      } catch (bundleErr) {
        console.warn(`Season file ${sId} not used; reading Firestore directly.`, bundleErr);
        // 1. Fetch target players first to check if they are empty
        const playersQuery = query(collection(db, 'pwhl_players'), where('season_id', 'in', [sId, Number(sId)]));
        const playersSnap = await withRetry(() => getDocs(playersQuery), { label: `Season ${sId} players`, timeoutMs: SEASON_READ_TIMEOUT_MS });
        rawPlayers = playersSnap.docs.map(d => d.data());

        // Fallback resolution if upcoming season has no players yet (one rule: pwhlService.resolveUniverseSeason)
        const universe = resolveUniverseSeason(sId, seasons, rawPlayers.length > 0);
        resolvedSeasonId = universe.seasonId;
        fallbackActive = universe.isFallback;
        if (fallbackActive) {
          console.log(`[DataContext Universe Resolver] Season ${sId} has no players. Falling back to Season ${resolvedSeasonId}`);
          const prevPlayersQuery = query(collection(db, 'pwhl_players'), where('season_id', 'in', [resolvedSeasonId, Number(resolvedSeasonId)]));
          const prevPlayersSnap = await withRetry(() => getDocs(prevPlayersQuery), { label: `Season ${resolvedSeasonId} players`, timeoutMs: SEASON_READ_TIMEOUT_MS });
          rawPlayers = prevPlayersSnap.docs.map(d => d.data());
        }

        // Fetch remaining season details (teams, projections, games) in parallel
        [teamsSnap, projectionsSnap, gamesSnap] = await Promise.all([
          withRetry(() => getDocs(query(collection(db, 'pwhl_teams'), where('season_id', 'in', [resolvedSeasonId, Number(resolvedSeasonId)]))), { label: 'Teams', timeoutMs: SEASON_READ_TIMEOUT_MS }),
          getDocs(collection(db, `pwhl_projections/${sId}/player_projections`)).catch(err => {
            console.warn(`No projections found for season ${sId}:`, err);
            return { docs: [] };
          }),
          withRetry(() => getDocs(query(collection(db, 'pwhl_games'), where('season_id', 'in', [resolvedSeasonId, Number(resolvedSeasonId)]))), { label: 'Games', timeoutMs: SEASON_READ_TIMEOUT_MS })
        ]);
      }

      // Map teams
      const teamsMap = {};
      teamsSnap.docs.forEach(d => {
        const t = d.data();
        teamsMap[String(t.id)] = {
          code: t.code || t.name || t.id,
          logo: pwhlTeamLogo(t)
        };
      });

      // Map and deduplicate players
      const seenIds = new Set();
      const players = [];
      rawPlayers.forEach(p => {
        const rawId = p.player_id || p.id;
        if (!rawId) return;
        const idStr = String(rawId);
        if (seenIds.has(idStr)) return;
        seenIds.add(idStr);

        players.push(toSeasonPlayer(p, idStr));
      });

      const projections = projectionsSnap.docs.map(d => d.data());
      const games = gamesSnap.docs.map(d => ({ id: d.id, ...d.data() }));

      const seasonData = {
        playersList: players,
        pwhlTeams: teamsMap,
        projectionsList: projections,
        gamesList: games,
        resolvedSeasonId,
        isFallbackUniverse: fallbackActive
      };

      // Update ref and React state
      cacheRef.current[sId] = seasonData;
      setSeasonCache(prev => ({ ...prev, [sId]: seasonData }));
    } catch (err) {
      console.error(`Error loading details for seasonId ${sId}:`, err);
    } finally {
      // Mark as finished loading
      loadingStatesRef.current[sId] = false;
      setLoadingStates(prev => ({ ...prev, [sId]: false }));
    }
  }, [seasons]);

  const value = {
    seasons,
    seasonsLoading,
    seasonCache,
    loadingStates,
    loadSeasonData
  };

  return (
    <DataContext.Provider value={value}>
      {children}
    </DataContext.Provider>
  );
}
