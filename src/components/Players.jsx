import { useState, useEffect, useCallback, useMemo } from 'react';
import { ArrowLeftRight, Lock, Plus, Shield, SlidersHorizontal } from 'lucide-react';
import { db } from '../firebase.js';
import { doc, getDoc, collection, query, where, getDocs } from 'firebase/firestore';
import { useAuth } from '../contexts/AuthContext';
import { useMaskedTeams } from '../hooks/useHiddenTeams';
import { useTimeTravel } from '../contexts/TimeTravelContext';
import { useData } from '../contexts/DataContext';
import { useToast } from '../contexts/FeedbackContext';
import { userErrorMessage } from '../services/userErrors';
import PlayerCardModal from './PlayerCardModal';
import { fetchSeasonStats } from '../services/statsEngine';
import { submitAddDrop, submitWaiverClaim } from '../services/leagueService.js';
import { normalizePosition } from '../services/pwhlService.js';
import PwhlTeamLabel from './PwhlTeamLabel';
import { isLeaguePreDraft } from '../services/leagueStatus.js';
import { Button, IconButton } from './ui/Button';
import { SearchField, SegmentedControl } from './ui/Form';
import { PositionChip } from './ui/PositionChip';
import { PlayerHeadshot } from './ui/PlayerHeadshot';
import { StatusPill } from './ui/StatusPill';
import { StatTable } from './ui/StatTable';
import { EmptyState, ErrorState, SkeletonRows } from './ui/States';
import FilterSheet from './players/FilterSheet';
import AddPlayerSheet from './players/AddPlayerSheet';
import { columnsFor, seasonYears } from './players/playersFormat';
import { leagueValues } from '../services/leagueValue.js';
import { projectedPoints, rankLineFromProjection } from '../services/scoring.js';
import { inputClass } from './ui/styles';
import { pwhlTeamLogo } from '../services/pwhlTeamLogo';

// Players shown before "Show more" (PL-16).
const PAGE_SIZE = 50;

// No "All" view (CEO, 2026-12-04): skater and goalie stats are different columns, so a list is one or the other.
const POSITION_OPTIONS = [
  { value: 'skaters', label: 'Skaters' },
  { value: 'F', label: 'F' },
  { value: 'D', label: 'D' },
  { value: 'G', label: 'G' },
];

// "Sarah Fillier" → "Sarah " + "Fillier": the last word goes with the team logo badge so the badge never sits alone.
function nameHead(name) {
  const i = name.lastIndexOf(' ');
  return i === -1 ? '' : name.slice(0, i + 1);
}
function nameTail(name) {
  const i = name.lastIndexOf(' ');
  return i === -1 ? name : name.slice(i + 1);
}

function ScreenTitle() {
  return <h1 className="font-sports text-2xl font-bold text-[var(--text-primary)]">Players</h1>;
}

export default function Players({ activeLeagueId, onProposeTrade }) {
  const { currentUser } = useAuth();
  const { simulationState, leagueSimState, getSimulatedDate, activeSeasonId, activeSeasonReady } = useTimeTravel();
  const { seasons, seasonsLoading, seasonCache, loadingStates, loadSeasonData } = useData();
  const toast = useToast();
  const seasonId = activeSeasonId ? String(activeSeasonId) : '5';

  // Not before the real active season is known: the '5' placeholder would download a whole wrong season.
  useEffect(() => {
    if (seasonId && !seasonsLoading && activeSeasonReady) {
      loadSeasonData(seasonId);
    }
  }, [seasonId, seasonsLoading, activeSeasonReady, loadSeasonData]);

  const activeSeasonData = seasonCache[seasonId] || {
    playersList: [],
    pwhlTeams: {},
    projectionsList: [],
    gamesList: [],
    resolvedSeasonId: seasonId,
    isFallbackUniverse: false
  };

  const {
    playersList,
    pwhlTeams,
    projectionsList,
    gamesList,
    resolvedSeasonId,
    isFallbackUniverse
  } = activeSeasonData;

  // Loading also while the season was never asked for (waiting for the real season id): otherwise the screen
  // shows "no players" for a moment before the download starts. A failed load ends it (state false).
  const seasonDataLoading = loadingStates[seasonId] === true || (!seasonCache[seasonId] && loadingStates[seasonId] === undefined);

  // pwhl_projections/{season}/player_projections, by bare player id ({ projected_season_stats, overallRank, … }).
  // Player docs carry no projections of their own.
  const projectionById = useMemo(
    () => new Map((projectionsList || []).map(pr => [String(pr.playerId), pr])),
    [projectionsList]
  );
  
  // Search & Filter state
  const [searchQuery, setSearchQuery] = useState('');
  const [filterPosition, setFilterPosition] = useState('skaters');
  const [filterTeam, setFilterTeam] = useState('all');
  const [filterAvailability, setFilterAvailability] = useState('all');

  // Active database loader states
  const [loading, setLoading] = useState(true);
  const [loadingLeague, setLoadingLeague] = useState(true);
  const [loadedTeamsList, setTeamsList] = useState([]);
  const teamsList = useMaskedTeams(activeLeagueId, loadedTeamsList); // teams this member hid show as "Team N"
  const [myTeam, setMyTeam] = useState(null);
  const [leagueData, setLeagueData] = useState(null);
  const [transactionLoading, setTransactionLoading] = useState(false);
  const [waiverPlayerIds, setWaiverPlayerIds] = useState(new Set());

  // Dynamic player stats data
  const [statsData, setStatsData] = useState({ skaters: {}, goalies: {} });

  // Sorting state
  const [sortColumn, setSortColumn] = useState('points');
  const [sortDirection, setSortDirection] = useState('desc');

  // Modal active state for Add/Drop trigger
  const [selectedScoutPlayer, setSelectedScoutPlayer] = useState(null);
  const [selectedDropPlayer, setSelectedDropPlayer] = useState('');

  // Selected player card state
  const [selectedCardPlayer, setSelectedCardPlayer] = useState(null);

  // The manager's choice in the Stats dropdown; null = not chosen, use the default for the date (see below).
  const [statViewMode, setStatViewMode] = useState(null);
  const [prevStatViewMode, setPrevStatViewMode] = useState(null);
  const [lastSeasonStats, setLastSeasonStats] = useState([]);

  // Screen-only state: the filter sheet, how many rows are shown, and whether the last full load failed.
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [loadError, setLoadError] = useState(false);

  // Fetch league status details
  useEffect(() => {
    if (!activeLeagueId) return;
    setLoadingLeague(true);
    const docRef = doc(db, 'fantasy_leagues', activeLeagueId);
    getDoc(docRef).then((snap) => {
      if (snap.exists()) {
        setLeagueData(snap.data());
      }
      setLoadingLeague(false);
    }).catch(err => {
      console.error("Error loading league status:", err);
      setLoadingLeague(false);
    });
  }, [activeLeagueId]);

  // The league's season and the regular season before it (the "previous season" stats choice).
  const currentSeasonDoc = useMemo(
    () => seasons.find(s => String(s.season_id) === String(activeSeasonId)) || null,
    [seasons, activeSeasonId]
  );
  const prevSeason = useMemo(() => {
    const currentStart = currentSeasonDoc ? new Date(currentSeasonDoc.start_date) : new Date();
    return seasons
      .filter(s => (s.playoff === '0' || s.playoff === 0) && (s.career === '1' || s.career === 1)
        && new Date(s.start_date) < currentStart)
      .sort((a, b) => new Date(b.start_date) - new Date(a.start_date))[0] || null;
  }, [seasons, currentSeasonDoc]);

  // Each projection's value over replacement in this league: its scoring, roster slots and team count
  // (services/leagueValue.js). The projection docs' own overallRank assumes one fixed league size.
  const leagueBoard = useMemo(() => {
    const entries = [];
    for (const p of playersList || []) {
      const id = String(p.player_id || p.id);
      const pr = projectionById.get(id);
      if (!pr) continue;
      const pos = normalizePosition(p.position || p.pos);
      entries.push({ id, pos, points: projectedPoints(rankLineFromProjection(pr.projected_season_stats), leagueData?.scoringSettings, pos) });
    }
    return leagueValues(entries, leagueData, leagueData?.maxTeams || teamsList.length);
  }, [playersList, projectionById, leagueData, teamsList.length]);

  // `silent` refreshes in place (after an add or claim) without swapping the screen to the loading state.
  const fetchScoutingData = useCallback(async ({ silent = false } = {}) => {
    if (!activeLeagueId || !currentUser || !resolvedSeasonId) return;
    if (!silent) setLoading(true);
    try {
      // 1. Prepare fantasy league teams & rosters query
      const fetchLeagueTeams = getDocs(collection(db, `fantasy_leagues/${activeLeagueId}/teams`));
      const fetchLeagueWaivers = getDocs(collection(db, `fantasy_leagues/${activeLeagueId}/waivers`));
      
      // 2. Prepare aggregated stats query (or skip if fallback)
      let fetchStats = Promise.resolve({ skaters: {}, goalies: {} });
      if (!isFallbackUniverse) {
        const simDate = getSimulatedDate();
        fetchStats = fetchSeasonStats(resolvedSeasonId, simDate); // server totals doc (plan B1), else box scores
      }

      // 3. Prepare previous season stats query
      let fetchPrevStats = Promise.resolve([]);
      if (prevSeason) {
        fetchPrevStats = getDocs(query(collection(db, 'pwhl_player_stats'), where('season_id', '==', String(prevSeason.season_id))));
      }

      // Execute all database queries concurrently
      const [leagueTeamsSnap, aggStats, prevStatsSnap, waiversSnap] = await Promise.all([
        fetchLeagueTeams,
        fetchStats,
        fetchPrevStats,
        fetchLeagueWaivers
      ]);

      // Set fantasy league teams & rosters
      const lTeams = leagueTeamsSnap.docs.map(d => ({ id: d.id, ...d.data() }));
      setTeamsList(lTeams);
      const userTeam = lTeams.find(t => t.ownerId === currentUser.uid);
      if (userTeam) {
        setMyTeam(userTeam);
      }

      // Set active waivers set
      const wSet = new Set();
      if (waiversSnap) {
        waiversSnap.forEach(wDoc => wSet.add(wDoc.id));
      }
      setWaiverPlayerIds(wSet);

      // Set dynamic player stats
      setStatsData(aggStats);

      // Set previous season stats
      let prevStats = [];
      if (prevStatsSnap && prevStatsSnap.docs) {
        prevStats = prevStatsSnap.docs.map(d => {
          const data = d.data();
          const pId = String(data.player_id);
          return {
            playerId: pId,
            stats: {
              gamesPlayed: Number(data.games_played || 0),
              goals: Number(data.goals || 0),
              assists: Number(data.assists || 0),
              plusMinus: Number(data.plus_minus || 0),
              powerPlayPoints: Number(data.power_play_points || 0),
              shortHandedPoints: Number(data.short_handed_points || 0),
              shotsOnGoal: Number(data.shots || data.shots_on || 0),
              blockedShots: Number(data.shots_blocked_by_player || 0),
              hits: Number(data.hits || 0),
              wins: Number(data.wins || 0),
              overtimeLosses: Number(data.ot_losses || data.ot_loss || data.overtime_losses || 0), // the feed field is ot_losses
              goalsAgainst: Number(data.goals_against || 0),
              shotsSaved: Number(data.saves || 0),
              shutouts: Number(data.shutouts || 0),
            }
          };
        });
      }
      setLastSeasonStats(prevStats);
      setLoadError(false);
    } catch (err) {
      console.error("Error loading scouting database:", err);
      // A failed background refresh keeps the list on screen; only a full load shows the error state.
      if (!silent) setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [
    activeLeagueId,
    currentUser,
    getSimulatedDate,
    isFallbackUniverse,
    prevSeason,
    resolvedSeasonId
  ]);

  useEffect(() => {
    fetchScoutingData();
  }, [
    activeLeagueId, 
    currentUser, 
    leagueSimState.isSimulation, 
    leagueSimState.simulatedDate, 
    simulationState.testModeActive, 
    simulationState.current_simulated_date, 
    resolvedSeasonId, 
    isFallbackUniverse,
    fetchScoutingData
  ]);

  // Has the PWHL season started (its first game on or before the app's date)? Only the season matters, not
  // the league: before the opener every manager sees projections, whether or not their draft has happened
  // (CEO, 2026-12-01). A fallback universe (no players for this season yet) means it has not started.
  let seasonStarted = false;
  if (!isFallbackUniverse) {
    const firstGameMs = Math.min(...gamesList
      .map(g => new Date(g.date_played || g.date).getTime())
      .filter(Number.isFinite));
    seasonStarted = Number.isFinite(firstGameMs) && firstGameMs <= getSimulatedDate().getTime();
  }

  // Projected values before the opener, this season's stats after. The manager can switch to any of the three
  // with the Stats dropdown. Derived during render, never corrected in an effect.
  const statViewOptions = [
    { value: 'projections', label: currentSeasonDoc ? `${seasonYears(currentSeasonDoc)} projected` : 'Projected' },
    { value: 'currentSeason', label: currentSeasonDoc ? `${seasonYears(currentSeasonDoc)} season` : 'This season' },
    ...(prevSeason ? [{ value: 'lastSeason', label: `${seasonYears(prevSeason)} season` }] : []),
  ];
  const defaultStatView = seasonStarted ? 'currentSeason' : 'projections';
  const effectiveStatViewMode = statViewOptions.some(o => o.value === statViewMode) ? statViewMode : defaultStatView;

  // Reset the sort whenever the effective stat view changes. Done during render
  // rather than in an effect so the new sort applies in the same pass, with no
  // intermediate paint using the previous view's sort column.
  if (effectiveStatViewMode !== prevStatViewMode) {
    setPrevStatViewMode(effectiveStatViewMode);
    if (effectiveStatViewMode === 'projections') {
      setSortColumn('overallRank');
      setSortDirection('asc');
    } else {
      setSortColumn('points');
      setSortDirection('desc');
    }
  }


  if (!activeLeagueId) {
    return <EmptyState title="Join or start a league" />;
  }

  if (loading || loadingLeague || seasonsLoading || seasonDataLoading) {
    return (
      <div className="flex flex-col gap-4">
        <ScreenTitle />
        <SkeletonRows count={8} />
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="flex flex-col gap-4">
        <ScreenTitle />
        <ErrorState
          title="Couldn't load players"
          onRetry={() => {
            setLoadError(false);
            fetchScoutingData();
          }}
        />
      </div>
    );
  }

  const isPending = isLeaguePreDraft(leagueData);

  // Map each player ID to its owner team document inside the league
  const getPlayerOwnerInfo = (playerId) => {
    const owningTeam = teamsList.find(t => (t.players || []).includes(playerId));
    if (!owningTeam) return { status: "available", label: "Free agent" };
    
    if (owningTeam.ownerId === currentUser.uid) {
      return { status: "mine", label: "Mine" };
    }
    
    return { status: "rostered", label: owningTeam.teamName };
  };

  // Perform Add/Drop or Waiver Claim Transaction
  const handleScoutingTransaction = async () => {
    if (isPending) return;
    if (!activeLeagueId || !myTeam || !selectedScoutPlayer) return;

    const rosterSettings = leagueData?.rosterSettings || { bench: 4, forwards: { starters: 6 }, defense: { starters: 4 }, goalies: { starters: 1 } };
    const maxRosterSize = (rosterSettings.bench ?? 4) + 
                          (rosterSettings.forwards?.starters ?? 6) + 
                          (rosterSettings.defense?.starters ?? 4) + 
                          (rosterSettings.goalies?.starters ?? 1);
    const myRosterCount = (myTeam.players || []).length;

    if (myRosterCount >= maxRosterSize && !selectedDropPlayer) {
      toast('Roster full. Choose a player to drop.', { tone: 'error' });
      return;
    }

    setTransactionLoading(true);
    try {
      const isOnWaivers = waiverPlayerIds.has(selectedScoutPlayer.id);
      if (isOnWaivers) {
        await submitWaiverClaim(
          activeLeagueId,
          myTeam.id,
          currentUser.uid,
          selectedScoutPlayer.id,
          selectedDropPlayer || null
        );
        toast(`Claim sent for ${selectedScoutPlayer.name}`);
      } else {
        await submitAddDrop(
          activeLeagueId,
          myTeam.id,
          currentUser.uid,
          selectedScoutPlayer.id,
          selectedDropPlayer || null
        );
        toast(`${selectedScoutPlayer.name} added`);
      }
      setSelectedScoutPlayer(null);
      setSelectedDropPlayer('');
      fetchScoutingData({ silent: true });
    } catch (err) {
      console.error(err);
      toast(userErrorMessage(err, `Couldn't add ${selectedScoutPlayer.name}. Try again.`), { tone: 'error' });
    } finally {
      setTransactionLoading(false);
    }
  };

  // Compute fantasy points client-side
  const calculatePointsForMode = (player, statsObj) => {
    if (effectiveStatViewMode === 'currentSeason' && isFallbackUniverse) return 0.0;
    
    const defaultScoring = {
      skaters: { goals: 2, assists: 1, plusMinus: 0.5, ppp: 0.5, shp: 0.5, sog: 0.1, hits: 0.1, blocks: 0.5, defensePoints: 0.5 },
      goalies: { wins: 4, otl: 1, ga: -2, saves: 0.2, shutouts: 3 }
    };
    const scoring = leagueData?.scoringSettings || defaultScoring;
    
    if (player.pos === 'G') {
      const matrix = scoring.goalies || defaultScoring.goalies;
      let pts = 0;
      pts += (statsObj.wins || 0) * (matrix.wins || 0);
      pts += (statsObj.overtimeLosses || statsObj.otl || 0) * (matrix.otl || 0);
      pts += (statsObj.goalsAgainst || statsObj.ga || 0) * (matrix.ga || 0);
      pts += (statsObj.shotsSaved || statsObj.saves || 0) * (matrix.saves || 0);
      pts += (statsObj.shutouts || 0) * (matrix.shutouts || 0);
      return Math.round(pts * 100) / 100;
    } else {
      const matrix = scoring.skaters || defaultScoring.skaters;
      let pts = 0;
      pts += (statsObj.goals || 0) * (matrix.goals || 0);
      pts += (statsObj.assists || 0) * (matrix.assists || 0);
      pts += (statsObj.plusMinus || 0) * (matrix.plusMinus || 0);
      pts += (statsObj.powerPlayPoints || statsObj.ppp || 0) * (matrix.ppp || 0);
      pts += (statsObj.shortHandedPoints || statsObj.shp || 0) * (matrix.shp || 0);
      pts += (statsObj.shotsOnGoal || statsObj.shots || 0) * (matrix.sog || 0);
      pts += (statsObj.hits || 0) * (matrix.hits || 0);
      pts += (statsObj.blockedShots || statsObj.blocks || 0) * (matrix.blocks || 0);
      
      if (player.pos === 'D' || player.pos === 'Defense') {
        pts += ((statsObj.goals || 0) + (statsObj.assists || 0)) * (matrix.defensePoints || 0);
      }
      return Math.round(pts * 100) / 100;
    }
  };

  // Prepare full list of players with dynamic properties
  const undroppableList = leagueData?.undroppable_players || [];

  const processedPlayers = playersList.map(player => {
    let statsObj;
    const projection = projectionById.get(String(player.player_id || player.id));
    if (effectiveStatViewMode === 'projections') {
      statsObj = projection?.projected_season_stats || {};
    } else if (effectiveStatViewMode === 'lastSeason') {
      const pIdStr = String(player.id);
      const match = lastSeasonStats.find(s => s.playerId === pIdStr);
      statsObj = match?.stats || {};
    } else {
      const pIdStr = String(player.id);
      if (player.pos === 'G') {
        statsObj = statsData.goalies?.[pIdStr] || {};
      } else {
        statsObj = statsData.skaters?.[pIdStr] || {};
      }
    }

    const calculatedPoints = calculatePointsForMode(player, statsObj);
    const owner = getPlayerOwnerInfo(player.id);
    const teamInfo = pwhlTeams[player.team_id] || {};
    const teamCode = teamInfo.code || player.team_name || player.team_id || 'FA';
    const teamLogo = teamInfo.logo || pwhlTeamLogo(teamInfo); // DataContext stores it as `logo`

    const normPos = normalizePosition(player.position || player.pos);
    const name = player.name || `${player.first_name || ''} ${player.last_name || ''}`.trim() || 'Unknown Player';
    const jersey_number = player.tp_jersey_number || player.jersey_number || '';

    let gp = statsObj.gamesPlayed || statsObj.gp || 0;
    let g_w = player.pos === 'G' ? (statsObj.wins || 0) : (statsObj.goals || 0);
    let a_otl = player.pos === 'G' ? (statsObj.overtimeLosses || statsObj.otl || 0) : (statsObj.assists || 0);
    let pm_ga = player.pos === 'G' ? (statsObj.goalsAgainst || statsObj.ga || 0) : (statsObj.plusMinus || 0);
    let sog_sv = player.pos === 'G' ? (statsObj.shotsSaved || statsObj.saves || 0) : (statsObj.shotsOnGoal || statsObj.shots || 0);
    let blk_so = player.pos === 'G' ? (statsObj.shutouts || 0) : (statsObj.blockedShots || statsObj.blocks || 0);
    let hits = player.pos === 'G' ? '-' : (statsObj.hits || 0);
    const ppp = player.pos === 'G' ? '-' : (statsObj.powerPlayPoints || statsObj.ppp || 0);
    const shp = player.pos === 'G' ? '-' : (statsObj.shortHandedPoints || statsObj.shp || 0);
    // Save % = saves ÷ shots faced (saves + goals against); null with no shots (shown "—", sorted last).
    const shotsFaced = player.pos === 'G' ? sog_sv + pm_ga : 0;
    const svPct = shotsFaced > 0 ? sog_sv / shotsFaced : null;

    const isUndroppable = undroppableList.includes(String(player.id));
    const isOnWaivers = waiverPlayerIds.has(String(player.id));

    return {
      ...player,
      name,
      pos: normPos,
      jersey_number,
      teamCode,
      teamLogo,
      owner,
      gp,
      g_w,
      a_otl,
      pm_ga,
      sog_sv,
      blk_so,
      hits,
      ppp,
      shp,
      svPct,
      points: calculatedPoints,
      ppg: gp ? Math.round((calculatedPoints / gp) * 100) / 100 : 0,
      // League rank by VORP; 999 = unranked: last when sorted by rank, shown as "—"
      overallRank: leagueBoard.get(String(player.player_id || player.id))?.rank ?? 999,
      vorp: leagueBoard.get(String(player.player_id || player.id))?.vorp ?? null,
      isUndroppable,
      isOnWaivers
    };
  });

  // Filter players list
  const filteredPlayers = processedPlayers.filter(player => {
    // 1. Search filter
    const matchesSearch = player.name.toLowerCase().includes(searchQuery.toLowerCase());
    if (!matchesSearch) return false;

    // 2. Position filter (always one: Skaters, F, D or G)
    if (filterPosition === 'skaters' && player.pos === 'G') return false;
    if (filterPosition !== 'skaters' && player.pos !== filterPosition) return false;

    // 3. PWHL Team filter
    if (filterTeam !== 'all') {
      if (player.teamCode !== filterTeam && player.team_id !== filterTeam) return false;
    }

    // 4. Availability filter
    if (filterAvailability !== 'all') {
      if (filterAvailability === 'available' && player.owner.status !== 'available') return false;
      if (filterAvailability === 'rostered' && player.owner.status !== 'rostered') return false;
      if (filterAvailability === 'mine' && player.owner.status !== 'mine') return false;
    }

    return true;
  });

  // Dynamic sorting
  const handleSort = (column) => {
    if (sortColumn === column) {
      setSortDirection(prev => prev === 'asc' ? 'desc' : 'asc');
    } else {
      setSortColumn(column);
      setSortDirection('desc');
    }
  };

  const sortedPlayers = [...filteredPlayers].sort((a, b) => {
    let valA = a[sortColumn];
    let valB = b[sortColumn];

    if (sortColumn === 'name') {
      valA = a.name.toLowerCase();
      valB = b.name.toLowerCase();
    }

    // '-' (no such stat) and null (no value, e.g. save % with no shots) sort last.
    if (valA === '-' || valA == null) valA = -Infinity;
    if (valB === '-' || valB == null) valB = -Infinity;

    if (valA < valB) return sortDirection === 'asc' ? -1 : 1;
    if (valA > valB) return sortDirection === 'asc' ? 1 : -1;
    return 0;
  });

  // Get list of unique PWHL teams dynamically for filter options
  const uniqueTeams = Array.from(new Set(playersList.map(p => pwhlTeams[p.team_id]?.code || p.team_name || p.team_id).filter(Boolean))).sort();

  // ── Render helpers (display only) ──

  const teamOptions = uniqueTeams.map(code => {
    const team = Object.values(pwhlTeams).find(t => t?.code === code);
    const name = team?.name || team?.team_name || '';
    return { value: code, label: code, name: name && name !== code ? name : '' };
  });

  const activeFilterCount = (filterAvailability !== 'all' ? 1 : 0) + (filterTeam !== 'all' ? 1 : 0);

  const resetPage = () => setVisibleCount(PAGE_SIZE);
  const changeSearch = (v) => { setSearchQuery(v); resetPage(); };
  const changePosition = (v) => { setFilterPosition(v); resetPage(); };
  const changeAvailability = (v) => { setFilterAvailability(v); resetPage(); };
  const changeTeam = (v) => { setFilterTeam(v); resetPage(); };
  const clearSheetFilters = () => { setFilterAvailability('all'); setFilterTeam('all'); resetPage(); };
  const clearAllFilters = () => {
    setSearchQuery('');
    setFilterPosition('skaters');
    setFilterAvailability('all');
    setFilterTeam('all');
    resetPage();
  };

  const shownPlayers = sortedPlayers.slice(0, visibleCount);

  const canAct = !!myTeam && !isPending;
  const canAcquire = (player) => canAct && player.owner.status === 'available';
  const canTrade = (player) => canAct && player.owner.status === 'rostered' && !!onProposeTrade;

  const openAddSheet = (player) => {
    setSelectedDropPlayer('');
    setSelectedScoutPlayer(player);
  };
  const closeAddSheet = () => {
    setSelectedScoutPlayer(null);
    setSelectedDropPlayer('');
  };

  // Free agent → Add, on waivers → Claim, another manager's player → Trade. None before the draft.
  // "+" left of the headshot once the league has drafted (CEO, 2026-12-03): Add a free agent, Claim one on waivers.
  // Rows without it keep the same space so the headshots line up.
  const renderAcquire = (player) => {
    if (!canAct) return undefined;
    if (!canAcquire(player)) return <span className="block w-11 h-11" aria-hidden="true" />;
    const verb = player.isOnWaivers ? 'Claim' : 'Add';
    return (
      <IconButton
        label={`${verb} ${player.name}`}
        onClick={() => openAddSheet(player)}
        className="text-[var(--brand-primary-hover)] hover:text-[var(--brand-primary-hover)] hover:bg-[var(--brand-primary-tint)]"
      >
        <Plus className="w-5 h-5" strokeWidth={2.5} aria-hidden="true" />
      </IconButton>
    );
  };

  // Trade: an icon button (with its label for screen readers and as a tooltip), so the name keeps its room next to
  // the "+" column and the headshot on a 375 px phone.
  const renderAction = (player) => {
    if (canTrade(player)) {
      return (
        <IconButton label={`Trade for ${player.name}`} onClick={() => onProposeTrade(player)}>
          <ArrowLeftRight className="w-5 h-5" aria-hidden="true" />
        </IconButton>
      );
    }
    return null;
  };

  // League availability: a filled pill (Free agent / Waivers / Mine) or the owning team's name. Kept visibly
  // unlike the dashed PWHL "FA" chip (CLAUDE.md → Season player universe).
  const renderAvailability = (player) => {
    if (player.isOnWaivers) return <StatusPill tone="warning">Waivers</StatusPill>;
    if (player.owner.status === 'mine') return <StatusPill tone="brand">Mine</StatusPill>;
    if (player.owner.status === 'available') return <StatusPill tone="neutral">Free agent</StatusPill>;
    return <span className="truncate">{player.owner.label}</span>;
  };

  const cantDropBadge = (player) => player.isUndroppable && (
    <span className="inline-flex items-center gap-1 shrink-0 text-xs font-semibold text-amber-700">
      <Shield className="w-3.5 h-3.5" aria-hidden="true" /> Can't drop
    </span>
  );

  // Add / Claim sheet data.
  let rosterFull = false;
  let myDropOptions = [];
  if (selectedScoutPlayer && myTeam) {
    const rosterSettings = leagueData?.rosterSettings || { bench: 4, forwards: { starters: 6 }, defense: { starters: 4 }, goalies: { starters: 1 } };
    const maxRosterSize = (rosterSettings.bench ?? 4) +
                          (rosterSettings.forwards?.starters ?? 6) +
                          (rosterSettings.defense?.starters ?? 4) +
                          (rosterSettings.goalies?.starters ?? 1);
    rosterFull = (myTeam.players || []).length >= maxRosterSize;
    myDropOptions = (myTeam.players || []).map(pId => {
      const p = processedPlayers.find(pl => pl.id === pId);
      return {
        id: pId,
        name: p?.name || `Player ${pId}`,
        pos: p?.pos || '',
        teamCode: p ? p.teamCode : 'FA',
        teamLogo: p?.teamLogo,
        isUndroppable: undroppableList.includes(String(pId)),
      };
    });
  }

  // The card offers Add / Claim too, for a player the manager can take.
  const cardPlayer = selectedCardPlayer;
  const cardAction = cardPlayer && cardPlayer.owner && canAcquire(cardPlayer)
    ? {
      label: `${cardPlayer.isOnWaivers ? 'Claim' : 'Add'} ${cardPlayer.name}`,
      onClick: () => {
        setSelectedCardPlayer(null);
        openAddSheet(cardPlayer);
      },
    }
    : undefined;

  const filtersButton = (
    <Button
      variant="secondary"
      onClick={() => setFiltersOpen(true)}
      aria-label={activeFilterCount ? `Filters, ${activeFilterCount} on` : 'Filters'}
      className="shrink-0"
    >
      <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
      Filters
      {activeFilterCount > 0 && (
        <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-[var(--brand-primary)] text-white text-xs font-semibold tabular-nums">
          {activeFilterCount}
        </span>
      )}
    </Button>
  );

  // Name cell (CEO, 2026-12-04): headshot, full name with a small PWHL team logo badge right of it, then position,
  // team code and league availability. The stats sit in their own columns (sideways scroll on a phone, like ESPN).
  const renderName = (player) => (
    <span className="flex items-center gap-2 min-w-0">
      <PlayerHeadshot src={player.player_image || ''} name={player.name} size="sm" />
      <span className="flex flex-col min-w-0">
        <span className="flex items-center gap-1 min-w-0">
          {/* Full name: wraps to a second line rather than cutting off; the logo badge follows the last word. */}
          <span className="line-clamp-2 break-words leading-snug text-sm font-semibold text-[var(--text-primary)]" title={player.name}>
            {player.teamLogo ? (
              <>
                {nameHead(player.name)}
                {/* The last word and the badge never split across lines. */}
                <span className="whitespace-nowrap">
                  {nameTail(player.name)}
                  <img
                    src={player.teamLogo}
                    alt={player.teamCode}
                    title={player.teamCode}
                    loading="lazy"
                    className="inline-block w-4 h-4 ml-1 align-[-2px] object-contain"
                  />
                </span>
              </>
            ) : player.name}
          </span>
          {cantDropBadge(player)}
        </span>
        <span className="flex items-center gap-1.5 min-w-0 text-xs text-[var(--text-secondary)]">
          <PositionChip pos={player.pos} size="sm" />
          <PwhlTeamLabel code={player.teamCode} className="!px-0 !py-0" />
          {renderAvailability(player)}
        </span>
      </span>
    </span>
  );

  return (
    <div className="flex flex-col gap-4 text-[var(--text-primary)]">
      <ScreenTitle />

      {isPending && (
        <p className="flex items-center gap-2 text-sm font-medium text-[var(--text-secondary)]">
          <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />
          Adds open after the draft
        </p>
      )}

      {/* Controls: stacked on phones and tablets, one row from 1024 px (at 768 px the four do not fit in one row) */}
      <div className="flex flex-col lg:flex-row lg:items-center gap-2">
        <SearchField
          value={searchQuery}
          onChange={changeSearch}
          label="Search players"
          placeholder="Search players"
          className="lg:flex-1 lg:min-w-[12rem]"
        />
        <SegmentedControl
          fullWidth
          className="lg:w-auto lg:flex-none lg:shrink-0 lg:min-w-[17rem]"
          label="Position"
          value={filterPosition}
          onChange={changePosition}
          options={POSITION_OPTIONS}
        />
        <div className="flex gap-2">
          <select
            aria-label="Stats"
            value={effectiveStatViewMode}
            onChange={e => setStatViewMode(e.target.value)}
            className={`${inputClass} flex-1 lg:w-48 lg:flex-none cursor-pointer`}
          >
            {statViewOptions.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          {filtersButton}
        </div>
      </div>

      {sortedPlayers.length === 0 ? (
        <EmptyState
          title="No players found"
          action={<Button variant="ghost" onClick={clearAllFilters}>Clear filters</Button>}
        />
      ) : (
        // One table at every width: the player column stays put and the stat columns scroll sideways inside the
        // table (never the page). Skater views show skater stats, G shows goalie stats (columnsFor).
        <StatTable
          caption="Players"
          columns={columnsFor(filterPosition, effectiveStatViewMode)}
          rows={shownPlayers}
          sortKey={sortColumn}
          sortDir={sortDirection}
          onSort={handleSort}
          rowKey={(player) => String(player.id || player.player_id)}
          renderName={renderName}
          nameSortKey="name"
          nameWidth="w-[13.5rem] min-w-[13.5rem] max-w-[13.5rem] md:w-auto md:min-w-[16rem] md:max-w-none"
          onRowClick={(player) => setSelectedCardPlayer(player)}
          renderLead={canAct ? renderAcquire : undefined}
          renderAction={renderAction}
          highlightRow={(player) => player.owner.status === 'mine'}
        />
      )}

      {sortedPlayers.length > visibleCount && (
        <Button variant="secondary" fullWidth onClick={() => setVisibleCount(c => c + PAGE_SIZE)}>
          Show more
        </Button>
      )}

      <FilterSheet
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        availability={filterAvailability}
        onAvailability={changeAvailability}
        team={filterTeam}
        onTeam={changeTeam}
        teams={teamOptions}
        onClear={clearSheetFilters}
      />

      <AddPlayerSheet
        key={selectedScoutPlayer ? String(selectedScoutPlayer.id) : 'none'}
        open={!!(selectedScoutPlayer && myTeam && !isPending)}
        onClose={closeAddSheet}
        player={selectedScoutPlayer}
        myPlayers={myDropOptions}
        isRosterFull={rosterFull}
        dropId={selectedDropPlayer}
        onDropChange={setSelectedDropPlayer}
        submitting={transactionLoading}
        onSubmit={handleScoutingTransaction}
      />

      <PlayerCardModal
        player={selectedCardPlayer}
        onClose={() => setSelectedCardPlayer(null)}
        onProposeTrade={onProposeTrade}
        primaryAction={cardAction}
      />
    </div>
  );
}
