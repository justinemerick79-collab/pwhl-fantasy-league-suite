import { useState, useEffect, useRef } from 'react';
import { db } from '../firebase';
import { collection, query, where, getDocs, doc, getDoc } from 'firebase/firestore';
import { fetchGameSummary, resolveUniverseSeason } from '../services/pwhlService';
import { fetchAggregatedStats } from '../services/statsEngine';
import { useTimeTravel } from '../contexts/TimeTravelContext';
import { SegmentedControl } from './ui/Form';
import { ErrorState, SkeletonRows } from './ui/States';
import { FilterBar } from './datahub/FilterBar';
import { SkaterTable, GoalieTable } from './datahub/PlayerTables';
import { LeadersTable, ProjectionsTable } from './datahub/LeagueTables';
import { TeamsList, SeasonsTable } from './datahub/ReferenceLists';
import { ScheduleList } from './datahub/Schedule';
import { selectClass, num } from './datahub/format';
import { pwhlTeamLogo } from '../services/pwhlTeamLogo';

const TABS = [
  { value: 'players', label: 'Players' },
  { value: 'teams', label: 'Teams' },
  { value: 'games', label: 'Schedule' },
  { value: 'stats', label: 'Leaders' },
  { value: 'projections', label: 'Projections' },
  { value: 'seasons', label: 'Seasons' },
];

function getPSTDateStr(date) {
  if (!date) return '';
  const d = typeof date === 'string' ? new Date(date) : date;
  try {
    return new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'America/Los_Angeles',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(d);
  } catch (e) {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }
}

export default function DataHub() {
  const { simulationState, leagueSimState, getSimulatedDate, activeSeasonId } = useTimeTravel();

  // DH-13: the app's active season (app_settings/active_season, already listened to by TimeTravelContext)
  // is the default. Read through a ref so a change does not re-run the seasons load.
  const activeSeasonRef = useRef(activeSeasonId);
  useEffect(() => {
    activeSeasonRef.current = activeSeasonId;
  }, [activeSeasonId]);
  
  const [seasons, setSeasons] = useState([]);
  const [selectedSeason, setSelectedSeason] = useState(localStorage.getItem('pwhl_active_season') || '');
  
  const [activeTab, setActiveTab] = useState('players');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  // Retry bumps this to re-run the loads below.
  const [reloadKey, setReloadKey] = useState(0);
  
  const [teams, setTeams] = useState([]);
  const [players, setPlayers] = useState([]);
  const [games, setGames] = useState([]);
  const [stats, setStats] = useState([]);
  const [playerStats, setPlayerStats] = useState({ skaters: {}, goalies: {} });
  const [projections, setProjections] = useState([]);

  // Search & Filter State
  const [searchQuery, setSearchQuery] = useState('');
  const [teamFilter, setTeamFilter] = useState('all');
  const [posFilter, setPosFilter] = useState('all');

  // Game Expansion State
  const [expandedGameId, setExpandedGameId] = useState(null);
  const [gameSummaries, setGameSummaries] = useState({});

  // Helper to race getDocs with a timeout
  async function getDocsWithTimeout(colRef, timeoutMs = 5000) {
    return Promise.race([
      getDocs(colRef),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error("Connection timed out. Please refresh your browser window.")), timeoutMs)
      )
    ]);
  }

  // Fetch Seasons
  useEffect(() => {
    async function fetchSeasons() {
      try {
        const snap = await getDocsWithTimeout(collection(db, 'pwhl_seasons'), 5000);
        const seasonMap = new Map();
        snap.docs.forEach(d => {
          const s = { id: d.id, ...d.data() };
          const key = String(s.season_id || s.id);
          if (!seasonMap.has(key)) seasonMap.set(key, s);
        });
        const seasonList = Array.from(seasonMap.values());
        seasonList.sort((a, b) => new Date(b.start_date) - new Date(a.start_date));
        setSeasons(seasonList);
        
        if (seasonList.length > 0 && !selectedSeason) {
          const defaultS = seasonList.find(s => String(s.season_id) === String(activeSeasonRef.current))
            || seasonList.find(s => s.season_name?.includes('2025-26'))
            || seasonList[0];
          const sId = defaultS.season_id;
          setSelectedSeason(sId);
          localStorage.setItem('pwhl_active_season', sId);
        }
      } catch (err) {
        console.error("Error fetching seasons in DataHub:", err);
        setError('Failed to fetch seasons: ' + err.message);
      }
    }
    fetchSeasons();
  }, [selectedSeason, reloadKey]);

  // Sync selected season to local storage
  useEffect(() => {
    if (selectedSeason) {
      localStorage.setItem('pwhl_active_season', selectedSeason);
    }
  }, [selectedSeason]);

  // Fetch data based on selected season
  useEffect(() => {
    if (!selectedSeason) return;
    
    async function fetchData() {
      setLoading(true);
      setError('');
      try {
        const seasonIdStr = String(selectedSeason);
        const seasonIdNum = Number(selectedSeason);

        // Fetch Teams (with robust deduplication, city/code normalization, and TBD filtering)
        const teamQ = query(collection(db, 'pwhl_teams'), where('season_id', 'in', [seasonIdStr, seasonIdNum]));
        const teamSnap = await getDocsWithTimeout(teamQ, 5000);
        let rawTeams = teamSnap.docs.map(d => ({id: d.id, ...d.data()}));

        if (rawTeams.length === 0) {
          const fallbackTeamSnap = await getDocsWithTimeout(collection(db, 'pwhl_teams'), 5000);
          rawTeams = fallbackTeamSnap.docs.map(d => ({id: d.id, ...d.data()}));
        }

        const teamMap = new Map();
        rawTeams.forEach(t => {
          // Filter out TBD teams
          const name = String(t.name || '').toUpperCase();
          const city = String(t.city || '').toUpperCase();
          const code = String(t.code || '').toUpperCase();
          const idStr = String(t.team_id || t.id || '').toUpperCase();

          if (
            code === 'TBD' ||
            idStr === 'TBD' ||
            idStr === '0' ||
            name.includes('TBD') ||
            name.includes('TO BE DETERMINED') ||
            city.includes('TBD')
          ) {
            return;
          }

          const cityNorm = String(t.city || '')
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .toUpperCase()
            .trim();

          let key = code && code !== 'TBD' ? code : '';
          if (!key) {
            const numId = idStr.includes('_') ? idStr.split('_').pop() : idStr;
            if (numId && numId !== '0') key = `ID_${numId}`;
            else if (cityNorm) key = `CITY_${cityNorm}`;
            else key = name;
          }

          if (cityNorm === 'MONTREAL' || cityNorm === 'MONTRÉAL' || name.includes('MONTREAL') || name.includes('MONTRÉAL')) {
            key = 'MTL';
          } else if (cityNorm === 'BOSTON' || name.includes('BOSTON')) {
            key = 'BOS';
          } else if (cityNorm === 'MINNESOTA' || name.includes('MINNESOTA')) {
            key = 'MIN';
          } else if (cityNorm === 'NEW YORK' || name.includes('NEW YORK')) {
            key = 'NY';
          } else if (cityNorm === 'OTTAWA' || name.includes('OTTAWA')) {
            key = 'OTT';
          } else if (cityNorm === 'TORONTO' || name.includes('TORONTO')) {
            key = 'TOR';
          }

          const getScore = (item) => {
            let score = 0;
            if (item.team_logo_url) score += 10;
            const iName = String(item.name || '');
            if (iName && !iName.startsWith('PWHL ')) score += 20;
            if (item.code) score += 5;
            if (item.season_id) score += Number(item.season_id) || 0;
            return score;
          };

          if (!teamMap.has(key) || getScore(t) > getScore(teamMap.get(key))) {
            teamMap.set(key, t);
          }
        });

        const teamList = Array.from(teamMap.values());
        teamList.sort((a, b) => (a.city || a.name || '').localeCompare(b.city || b.name || ''));
        setTeams(teamList);

        // Fetch Players (with fallback to previous regular season if target season has 0 players)
        const playerQ = query(collection(db, 'pwhl_players'), where('season_id', 'in', [seasonIdStr, seasonIdNum]));
        const playerSnap = await getDocsWithTimeout(playerQ, 5000);
        let rawPlayers = playerSnap.docs.map(d => ({id: d.id, ...d.data()}));

        if (rawPlayers.length === 0) {
          const seasonsSnap = await getDocsWithTimeout(collection(db, 'pwhl_seasons'), 5000);
          const allSeasons = seasonsSnap.docs.map(d => ({ id: d.id, ...d.data() }));
          const universe = resolveUniverseSeason(seasonIdStr, allSeasons, false);
          if (universe.isFallback) {
            const prevPlayerQ = query(collection(db, 'pwhl_players'), where('season_id', 'in', [universe.seasonId, Number(universe.seasonId)]));
            const prevPlayerSnap = await getDocsWithTimeout(prevPlayerQ, 5000);
            rawPlayers = prevPlayerSnap.docs.map(d => ({id: d.id, ...d.data()}));
          }
        }

        const playerMap = new Map();
        rawPlayers.forEach(p => {
          const key = String(p.player_id || p.id?.split('_').pop() || p.id || '');
          if (!key) return;
          if (!playerMap.has(key)) playerMap.set(key, p);
        });
        const playerList = Array.from(playerMap.values());
        setPlayers(playerList);

        // Fetch Games
        const gameQ = query(collection(db, 'pwhl_games'), where('season_id', 'in', [seasonIdStr, seasonIdNum]));
        const gameSnap = await getDocsWithTimeout(gameQ, 5000);
        const rawGames = gameSnap.docs.map(d => ({id: d.id, ...d.data()}));
        const gameMap = new Map();
        rawGames.forEach(g => {
          const key = String(g.game_id || g.id || '');
          if (!key) return;
          if (!gameMap.has(key)) gameMap.set(key, g);
        });
        const gameList = Array.from(gameMap.values());
        gameList.sort((a, b) => new Date(a.date_played) - new Date(b.date_played));
        setGames(gameList);

        // Fetch Stats
        const statQ = query(collection(db, 'pwhl_player_stats'), where('season_id', 'in', [seasonIdStr, seasonIdNum]));
        const statSnap = await getDocsWithTimeout(statQ, 5000);
        const rawStats = statSnap.docs.map(d => ({id: d.id, ...d.data()}));
        const statMap = new Map();
        rawStats.forEach(s => {
          const key = String(s.player_id || s.id || '');
          if (!key) return;
          if (!statMap.has(key)) statMap.set(key, s);
        });
        const statList = Array.from(statMap.values());
        statList.sort((a, b) => parseInt(b.points || 0) - parseInt(a.points || 0));
        setStats(statList);
        
        // Fetch Aggregated Player Stats
        const simulatedDate = getSimulatedDate();
        const aggStats = await fetchAggregatedStats(seasonIdStr, simulatedDate);
        setPlayerStats(aggStats);

        // Fetch Projections
        try {
          const projSnap = await getDocsWithTimeout(
            collection(db, `pwhl_projections/${seasonIdStr}/player_projections`), 
            5000
          );
          let rawProj = projSnap.docs.map(d => ({ id: d.id, ...d.data() }));

          if (rawProj.length === 0) {
            const projQ = query(
              collection(db, 'pwhl_season_player_stats'), 
              where('seasonId', '==', seasonIdStr),
              where('leagueId', '==', 'global')
            );
            const fallbackSnap = await getDocsWithTimeout(projQ, 5000);
            rawProj = fallbackSnap.docs.map(d => ({ id: d.id, ...d.data() }));
          }

          const projMap = new Map();
          rawProj.forEach(p => {
            const key = String(p.playerId || p.player_id || p.id || '');
            if (!key) return;
            if (!projMap.has(key)) projMap.set(key, p);
          });
          const projList = Array.from(projMap.values());
          projList.sort((a, b) => {
            const scoreA = a.vorpScore ?? a.projectedFPP ?? a.fantasyPoints ?? 0;
            const scoreB = b.vorpScore ?? b.projectedFPP ?? b.fantasyPoints ?? 0;
            return scoreB - scoreA;
          });
          setProjections(projList);
        } catch (projErr) {
          console.warn("[DataHub] Could not load projections:", projErr);
          setProjections([]);
        }
        
      } catch (err) {
        console.error("Error fetching data in DataHub:", err);
        setError('Failed to fetch stats/teams data: ' + err.message);
      } finally {
        setLoading(false);
      }
    }
    fetchData();
  }, [
    selectedSeason,
    reloadKey,
    leagueSimState.isSimulation, 
    leagueSimState.simulatedDate, 
    simulationState.testModeActive, 
    simulationState.current_simulated_date,
    getSimulatedDate
  ]);

  const toggleGame = async (gameId) => {
    if (expandedGameId === gameId) {
      setExpandedGameId(null);
    } else {
      setExpandedGameId(gameId);
      if (!gameSummaries[gameId]) {
        try {
          const docRef = doc(db, 'pwhl_game_summaries', gameId.toString());
          const docSnap = await getDoc(docRef);
          
          if (docSnap.exists()) {
            setGameSummaries(prev => ({ ...prev, [gameId]: docSnap.data() }));
          } else {
            const summary = await fetchGameSummary(gameId);
            setGameSummaries(prev => ({ ...prev, [gameId]: summary }));
          }
        } catch (err) {
          console.error("Failed to fetch game summary", err);
        }
      }
    }
  };

  const getTeamName = (teamId, playerId = null) => {
    let resolvedTeamId = teamId;
    
    // Fallback: look up teamId from players list if teamId is missing or unassigned
    if ((!resolvedTeamId || String(resolvedTeamId) === '0' || String(resolvedTeamId).toUpperCase() === 'TBD') && playerId) {
      const p = players.find(player => String(player.player_id || player.id || '').split('_').pop() === String(playerId));
      if (p) {
        resolvedTeamId = p.current_team_id || p.team_id || p.latest_team_id;
      }
    }

    if (!resolvedTeamId || String(resolvedTeamId) === '0' || String(resolvedTeamId).toUpperCase() === 'TBD') {
      return 'Free Agent';
    }

    const sId = String(resolvedTeamId).toUpperCase();
    const t = teams.find(t => 
      String(t.id) === String(resolvedTeamId) || 
      String(t.team_id) === String(resolvedTeamId) || 
      String(t.code || '').toUpperCase() === sId ||
      String(t.id?.split('_').pop()) === String(resolvedTeamId)
    );

    if (!t) return resolvedTeamId || 'Free Agent';
    return t.name || `${t.city || ''} ${t.name || ''}`.trim() || 'Free Agent';
  };

  const getTeamLogo = (teamId, playerId = null) => {
    let resolvedTeamId = teamId;
    if (!resolvedTeamId && playerId) {
      const p = players.find(player => String(player.player_id || player.id || '').split('_').pop() === String(playerId));
      if (p) resolvedTeamId = p.current_team_id || p.team_id || p.latest_team_id;
    }
    if (!resolvedTeamId || String(resolvedTeamId) === '0') return '';
    const sId = String(resolvedTeamId).toUpperCase();
    const t = teams.find(t => 
      String(t.id) === String(resolvedTeamId) || 
      String(t.team_id) === String(resolvedTeamId) || 
      String(t.code || '').toUpperCase() === sId ||
      String(t.id?.split('_').pop()) === String(resolvedTeamId)
    );
    return t ? pwhlTeamLogo(t) : '';
  };

  // Team filter values are the bare feed team id, which is what player, stat and
  // projection rows store (pwhl_teams doc ids are `<season>_<team>`).
  const bareTeamId = (t) => String(t.team_id || t.id || '').split('_').pop();

  // Player Filtering
  const filteredPlayers = players.filter(p => {
    if (teamFilter !== 'all' && String(p.current_team_id) !== String(teamFilter)) return false;
    if (posFilter !== 'all' && p.position !== posFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      const fullName = `${p.name || ''} ${p.first_name || ''} ${p.last_name || ''}`.toLowerCase();
      if (!fullName.includes(q)) return false;
    }
    return true;
  });

  const filteredStats = stats.filter(s => {
    if (teamFilter !== 'all' && String(s.team_id) !== String(teamFilter)) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      if (!(s.name || '').toLowerCase().includes(q)) return false;
    }
    return true;
  });

  const filteredProjections = projections.filter(p => {
    if (teamFilter !== 'all' && String(p.teamId) !== String(teamFilter)) return false;
    if (posFilter !== 'all' && p.position !== posFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      if (!(p.playerName || '').toLowerCase().includes(q)) return false;
    }
    return true;
  });

  const simulatedDate = getSimulatedDate();
  const processedGames = games.map(g => {
    let gCopy = { ...g };
    const simActive = leagueSimState.isSimulation || simulationState.testModeActive;
    if (simActive) {
      const gDateStr = g.GameDateISO8601 || g.date_time_played || g.date_played || g.date;
      const getGameDatePSTStr = (dateStr) => {
        if (!dateStr) return '';
        const s = String(dateStr);
        if (s.length >= 10 && s.charAt(4) === '-' && s.charAt(7) === '-') {
          return s.slice(0, 10);
        }
        return getPSTDateStr(new Date(s));
      };
      
      const gamePST = getGameDatePSTStr(gDateStr);
      const simPST = getPSTDateStr(simulatedDate);
      
      if (gamePST > simPST) {
        gCopy.status = '1';
        gCopy.visiting_goal_count = '-';
        gCopy.home_goal_count = '-';
        gCopy.isFutureGame = true;
      } else {
        gCopy.status = '4';
        gCopy.isFutureGame = false;
        if (gCopy.visiting_goal_count === undefined || gCopy.visiting_goal_count === null) {
          gCopy.visiting_goal_count = '-';
        }
        if (gCopy.home_goal_count === undefined || gCopy.home_goal_count === null) {
          gCopy.home_goal_count = '-';
        }
      }
    }
    return gCopy;
  });

  // Team code for the PwhlTeamLabel chip — same lookup as getTeamName; '' (shown as FA) when no team.
  const getTeamCode = (teamId, playerId = null) => {
    let resolvedTeamId = teamId;
    if ((!resolvedTeamId || String(resolvedTeamId) === '0' || String(resolvedTeamId).toUpperCase() === 'TBD') && playerId) {
      const p = players.find(player => String(player.player_id || player.id || '').split('_').pop() === String(playerId));
      if (p) resolvedTeamId = p.current_team_id || p.team_id || p.latest_team_id;
    }
    if (!resolvedTeamId || String(resolvedTeamId) === '0' || String(resolvedTeamId).toUpperCase() === 'TBD') return '';
    const sId = String(resolvedTeamId).toUpperCase();
    const t = teams.find(t =>
      String(t.id) === String(resolvedTeamId) ||
      String(t.team_id) === String(resolvedTeamId) ||
      String(t.code || '').toUpperCase() === sId ||
      String(t.id?.split('_').pop()) === String(resolvedTeamId)
    );
    if (!t) return String(resolvedTeamId);
    return t.code || bareTeamId(t);
  };

  // ---- View rows (render only; the loads and filters above are unchanged) ----

  const teamOptions = teams.map(t => ({ id: t.id, value: bareTeamId(t), label: `${t.city} ${t.name}` }));

  const playerRowBase = (p, idx) => ({
    key: `${p.id || p.player_id}_${idx}`,
    name: p.name || [p.first_name, p.last_name].filter(Boolean).join(" ") || `Player ${p.player_id || p.id}`,
    pos: p.position,
    teamCode: getTeamCode(p.current_team_id),
    teamLogo: getTeamLogo(p.current_team_id),
  });

  const skaterRows = filteredPlayers.filter(p => p.position !== 'G').map((p, idx) => {
    const sId = String(p.player_id || p.id?.split('_').pop() || '');
    const s = playerStats.skaters[sId] || {
      gamesPlayed: 0, goals: 0, assists: 0, powerPlayGoals: 0, powerPlayAssists: 0, powerPlayPoints: 0,
      shortHandedGoals: 0, shortHandedAssists: 0, shortHandedPoints: 0, timeOnIce: 0, averageTimeOnIce: 0,
      pim: 0, plusMinus: 0
    };
    return {
      ...playerRowBase(p, idx),
      gp: s.gamesPlayed, g: s.goals, a: s.assists, pts: s.goals + s.assists, pim: s.pim, pm: s.plusMinus,
      ppg: s.powerPlayGoals, ppa: s.powerPlayAssists, ppp: s.powerPlayPoints,
      shg: s.shortHandedGoals, sha: s.shortHandedAssists, shp: s.shortHandedPoints,
      toi: s.timeOnIce, atoi: s.averageTimeOnIce,
    };
  });

  const goalieRows = filteredPlayers.filter(p => p.position === 'G').map((p, idx) => {
    const sId = String(p.player_id || p.id?.split('_').pop() || '');
    const g = playerStats.goalies[sId] || {
      gamesPlayed: 0, wins: 0, losses: 0, overtimeLosses: 0, shotsSaved: 0, goalsAgainst: 0,
      timeOnIce: 0, averageTimeOnIce: 0
    };
    return {
      ...playerRowBase(p, idx),
      gp: g.gamesPlayed, w: g.wins, l: g.losses, otl: g.overtimeLosses, sv: g.shotsSaved, ga: g.goalsAgainst,
      toi: g.timeOnIce, atoi: g.averageTimeOnIce,
    };
  });

  const leaderRows = filteredStats.map((s, idx) => ({
    key: String(s.id || idx),
    rank: idx + 1,
    name: s.name,
    pos: s.position,
    teamCode: getTeamCode(s.team_id),
    teamLogo: getTeamLogo(s.team_id),
    gp: num(s.games_played), g: num(s.goals), a: num(s.assists), pts: num(s.points), pim: num(s.penalty_minutes),
  }));

  const projectionRows = filteredProjections.map((p, idx) => {
    const fpts = p.projectedFPP ?? p.fantasyPoints;
    return {
      key: `${p.id || p.playerId}_${idx}`,
      rank: p.overallRank || idx + 1,
      name: p.playerName || p.name,
      pos: p.position,
      teamCode: getTeamCode(p.teamId, p.playerId),
      teamLogo: getTeamLogo(p.teamId, p.playerId),
      proj: fpts != null ? Number(fpts) : null,
      vorp: p.vorpScore != null ? Number(p.vorpScore) : null,
    };
  });

  const gameRows = processedGames.map(g => ({
    id: g.id,
    gameId: g.game_id,
    date: g.date_played,
    time: g.time,
    venue: g.venue_name,
    status: g.status,
    awayCode: getTeamCode(g.visiting_team) || getTeamName(g.visiting_team),
    awayLogo: getTeamLogo(g.visiting_team),
    homeCode: getTeamCode(g.home_team) || getTeamName(g.home_team),
    homeLogo: getTeamLogo(g.home_team),
    awayGoals: g.visiting_goal_count,
    homeGoals: g.home_goal_count,
    isFutureGame: g.isFutureGame,
  }));

  const filterBar = (showPosition) => (
    <FilterBar
      search={searchQuery}
      onSearch={setSearchQuery}
      team={teamFilter}
      onTeam={setTeamFilter}
      teams={teamOptions}
      position={posFilter}
      onPosition={setPosFilter}
      showPosition={showPosition}
    />
  );

  const sectionTitle = 'text-lg font-semibold text-[var(--text-primary)]';

  return (
    <div className="flex flex-col gap-4 mt-4 text-[var(--text-primary)]">
      <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="overflow-x-auto min-w-0">
          <SegmentedControl label="Data" options={TABS} value={activeTab} onChange={setActiveTab} />
        </div>
        <select
          aria-label="Season"
          className={`${selectClass} sm:w-56 shrink-0`}
          value={selectedSeason}
          onChange={(e) => setSelectedSeason(e.target.value)}
        >
          {seasons.map(s => (
            <option key={s.id} value={s.season_id}>
              {s.season_name}
            </option>
          ))}
        </select>
      </div>

      {error ? (
        <ErrorState
          title="Could not load data"
          onRetry={() => setReloadKey(k => k + 1)}
          className="rounded-xl border border-[var(--border-primary)] bg-white"
        />
      ) : loading ? (
        <SkeletonRows count={8} />
      ) : (
        <>
          {activeTab === 'players' && (
            <div className="flex flex-col gap-4">
              {filterBar(true)}
              {(posFilter === 'all' || posFilter === 'F' || posFilter === 'D') && (
                <section className="flex flex-col gap-2">
                  {posFilter === 'all' && <h3 className={sectionTitle}>Skaters</h3>}
                  <SkaterTable rows={skaterRows} />
                </section>
              )}
              {(posFilter === 'all' || posFilter === 'G') && (
                <section className="flex flex-col gap-2">
                  {posFilter === 'all' && <h3 className={sectionTitle}>Goalies</h3>}
                  <GoalieTable rows={goalieRows} />
                </section>
              )}
            </div>
          )}

          {activeTab === 'teams' && <TeamsList teams={teams} />}

          {activeTab === 'games' && (
            <ScheduleList
              games={gameRows}
              expandedGameId={expandedGameId}
              onToggle={toggleGame}
              summaries={gameSummaries}
              getTeamName={getTeamName}
            />
          )}

          {activeTab === 'stats' && (
            <div className="flex flex-col gap-4">
              {filterBar(false)}
              <LeadersTable rows={leaderRows} />
            </div>
          )}

          {activeTab === 'projections' && (
            <div className="flex flex-col gap-4">
              {filterBar(true)}
              <ProjectionsTable rows={projectionRows} />
            </div>
          )}

          {activeTab === 'seasons' && <SeasonsTable seasons={seasons} selectedSeason={selectedSeason} />}
        </>
      )}
    </div>
  );
}
