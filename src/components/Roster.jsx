import { useState, useEffect, useRef, useMemo } from 'react';
import { Lock, Pencil, Users } from 'lucide-react';
import { db } from '../firebase.js';
import { doc, getDoc, collection, query, where, getDocs } from 'firebase/firestore';
import { useAuth } from '../contexts/AuthContext';
import { useTimeTravel } from '../contexts/TimeTravelContext';
import { useData } from '../contexts/DataContext';
import { normalizePosition } from '../services/pwhlService';
import { saveDailyLineup, getDailyLineup, getLocalDateStr, getPSTDateStr } from '../services/leagueService';
import PlayerCardModal from './PlayerCardModal';
import { useLiveDay } from '../hooks/useLiveStats';
import LiveBadge from './LiveBadge';
import { isLeaguePreDraft } from '../services/leagueStatus';
import { getLeagueStage, isPreDraftStage } from '../services/leagueStage';
import { useToast } from '../contexts/FeedbackContext';
import { userErrorMessage } from '../services/userErrors';
import { IconButton } from './ui/Button';
import { DayPicker } from './ui/DayPicker';
import { TeamAvatar } from './ui/TeamAvatar';
import EditTeamSheet from './roster/EditTeamSheet';
import { StatusPill } from './ui/StatusPill';
import { EmptyState, ErrorState, Skeleton, SkeletonRows, UpdatingIndicator } from './ui/States';
import LineupSlotRow from './roster/LineupSlotRow';
import { SlotPill, BENCH_LABEL } from './roster/SlotPill';
import MoveSheet from './roster/MoveSheet';
import { dayStatLine, gameLineText, gameTimeText } from './roster/rosterFormat';
import { formatPoints, formatShortDate, formatTime } from './matchup/matchupFormat';
import { ownerFullName } from '../services/ownerName';

// Drag-and-drop is an extra for mouse users only; touch screens move players with the Move sheet.
// Read once: the pointer type of a device does not change while the app runs.
const FINE_POINTER = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
  && window.matchMedia('(pointer: fine)').matches;

export default function Roster({ activeLeagueId }) {
  const { currentUser } = useAuth();
  const { activeSeasonId, getSimulatedDate } = useTimeTravel();
  const { seasons, seasonsLoading, seasonCache, loadingStates, loadSeasonData } = useData();
  const toast = useToast();
  
  const [loading, setLoading] = useState(true);
  const [loadingLeague, setLoadingLeague] = useState(true);
  const [myTeam, setMyTeam] = useState(null);
  const [editingTeam, setEditingTeam] = useState(false);
  const [leagueData, setLeagueData] = useState(null);

  // Season data from DataContext — must be after leagueData declaration
  const seasonId = leagueData?.season_id 
    ? String(leagueData.season_id) 
    : (activeSeasonId ? String(activeSeasonId) : '5');

  useEffect(() => {
    if (seasonId && !seasonsLoading) {
      loadSeasonData(seasonId);
    }
  }, [seasonId, seasonsLoading, loadSeasonData]);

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
    gamesList
    } = activeSeasonData;

  const seasonDataLoading = loadingStates[seasonId] === true;
  // Sorted game days of the season ("YYYY-MM-DD"), or null until the season's games are cached.
  // Used only for the preseason default day; a stable value so the week effect does not re-run per render.
  const seasonGames = seasonCache[seasonId]?.gamesList;
  const seasonGameDays = useMemo(() => {
    if (!seasonGames) return null;
    const days = new Set();
    seasonGames.forEach(g => {
      const d = String(g.date_played || g.date || '').split('T')[0].split(' ')[0];
      if (d) days.add(d);
    });
    return [...days].sort();
  }, [seasonGames]);
  const [playersMap, setPlayersMap] = useState({});
  const [isUpdating, setIsUpdating] = useState(false);
  const [selectedCardPlayer, setSelectedCardPlayer] = useState(null);

  // Safe parser: avoids UTC midnight shift when parsing "YYYY-MM-DD" strings
  const parseDateStr = (dateStr) => {
    if (!dateStr) return new Date();
    if (dateStr.includes('T') || dateStr.includes(' ')) return new Date(dateStr);
    const [y, m, d] = dateStr.split('-').map(Number);
    return new Date(y, m - 1, d, 12, 0, 0);
  };

  // Daily lineups states
  const [resolvedCurrentWeek, setResolvedCurrentWeek] = useState(1);
  const [selectedDateStr, setSelectedDateStr] = useState(''); // "YYYY-MM-DD"
  // Live status of the day being viewed; its version reloads the day's points
  // whenever the server updates them during games.
  const liveDay = useLiveDay(selectedDateStr);
  const liveVersion = liveDay?.version || 0;
  const lastSimDateStrRef = useRef('');
  const lastLeagueIdRef = useRef('');
  // league|today for which the preseason default day was already chosen (it is chosen once per today).
  const preseasonDefaultRef = useRef('');
  const [weekDates, setWeekDates] = useState([]);
  const [seasonWeeks, setSeasonWeeks] = useState([]);
  const [dailyLineup, setDailyLineup] = useState({ activeLineup: {}, bench: [] });
  const [pwhlGamesToday, setPwhlGamesToday] = useState([]);
  const [dailyPointsMap, setDailyPointsMap] = useState({});
  // Stamp of the last finished lineup load: { lineupKey: league|team|day, fetchKey: lineupKey|liveVersion }.
  // Set after the awaits, so "loading" and "updating" are derived, not set in the effect.
  const [loadedLineup, setLoadedLineup] = useState(null);
  // True when the season has no week map: no days are shown (week boundaries are never invented).
  const [scheduleMissing, setScheduleMissing] = useState(false);

  // Drag and drop states
  const [draggingPlayerId, setDraggingPlayerId] = useState(null);
  const [draggingSource, setDraggingSource] = useState(null); // { type: 'active', slot: 'F1' } or { type: 'bench', index: 0 }

  // Tap-to-move: the Move sheet's subject ({ playerId, source } or { emptySlot }) and the row being saved.
  const [moveFor, setMoveFor] = useState(null);
  const [movingId, setMovingId] = useState(null);

  // Load failures, stamped with what failed so a stamp from another league or day never shows (RO-23).
  const [leagueErrorFor, setLeagueErrorFor] = useState(null);
  const [teamErrorFor, setTeamErrorFor] = useState(null);
  const [lineupErrorKey, setLineupErrorKey] = useState(null);
  // Bumped by Retry to run the lineup load again.
  const [lineupReload, setLineupReload] = useState(0);

  // Load league data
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
      console.error("Error fetching league status:", err);
      setLeagueErrorFor(activeLeagueId);
      setLoadingLeague(false);
    });
  }, [activeLeagueId]);

  // Load team data
  useEffect(() => {
    if (!activeLeagueId || !currentUser) return;
    
    async function fetchUserRoster() {
      setLoading(true);
      try {
        const q = query(
          collection(db, `fantasy_leagues/${activeLeagueId}/teams`), 
          where('ownerId', '==', currentUser.uid)
        );
        const snap = await getDocs(q);
        if (!snap.empty) {
          setMyTeam({ id: snap.docs[0].id, ...snap.docs[0].data() });
        } else {
          setMyTeam(null);
        }
      } catch (err) {
        console.error("Error fetching user roster:", err);
        setTeamErrorFor(activeLeagueId);
      } finally {
        setLoading(false);
      }
    }
    fetchUserRoster();
  }, [activeLeagueId, currentUser]);

  // Effect 1: Sync selectedDateStr to simDateStr when simulation date or league changes
  useEffect(() => {
    const simDate = getSimulatedDate();
    const simDateStr = getLocalDateStr(simDate);
    const hasSimDateChanged = simDateStr !== lastSimDateStrRef.current;
    const hasLeagueChanged = activeLeagueId !== lastLeagueIdRef.current;

    if (hasSimDateChanged || hasLeagueChanged || !selectedDateStr) {
      lastSimDateStrRef.current = simDateStr;
      lastLeagueIdRef.current = activeLeagueId;
      setSelectedDateStr(simDateStr);
    }
  }, [activeLeagueId, getSimulatedDate, selectedDateStr]);

  // Effect 2: Resolve week, seasonWeeks, and weekDates based on selectedDateStr
  useEffect(() => {
    if (!leagueData || !selectedDateStr) return;

    async function resolveWeekAndDays() {
      try {
        const seasonId = leagueData?.season_id 
          ? String(leagueData.season_id) 
          : (activeSeasonId ? String(activeSeasonId) : '5');
        const seasonDoc = await getDoc(doc(db, 'pwhl_seasons', seasonId));
        let weeks = [];
        if (seasonDoc.exists() && seasonDoc.data().weeks) {
          weeks = seasonDoc.data().weeks;
        }
        setSeasonWeeks(weeks);

        // Preseason (drafted, first scheduled week not started): open on the first game day of that week
        // instead of today. Only while the selection is still the default "today", once per league and today.
        const simDate = getSimulatedDate();
        const simDateStr = getLocalDateStr(simDate);
        const defaultKey = `${activeLeagueId}|${simDateStr}`;
        if (seasonGameDays && selectedDateStr === simDateStr && preseasonDefaultRef.current !== defaultKey) {
          preseasonDefaultRef.current = defaultKey;
          if (getLeagueStage(leagueData, { now: simDate, seasonWeeks: weeks }) === 'preseason') {
            const firstWeek = leagueData.schedule?.regularSeasonWeeks?.[0];
            const fw = weeks.find(w => Number(w.week) === Number(firstWeek));
            const startStr = getPSTDateStr(fw?.start);
            const endStr = getPSTDateStr(fw?.end);
            const firstGameDay = seasonGameDays.find(d => d >= startStr && (!endStr || d <= endStr));
            const target = firstGameDay || startStr;
            if (target && target !== selectedDateStr) {
              setSelectedDateStr(target);
              return; // this effect runs again for the new day
            }
          }
        }

        const targetDate = parseDateStr(selectedDateStr);
        targetDate.setHours(12, 0, 0, 0);
        let cw = leagueData.currentWeek || 1;

        if (weeks.length > 0) {
          const matchedWeek = weeks.find(w => {
            const s = parseDateStr(getPSTDateStr(w.start));
            s.setHours(0, 0, 0, 0);
            const e = parseDateStr(getPSTDateStr(w.end));
            e.setHours(23, 59, 59, 999);
            return targetDate >= s && targetDate <= e;
          });
          if (matchedWeek) {
            cw = matchedWeek.week;
          }
        }
        setResolvedCurrentWeek(cw);

        // Week boundaries come only from the season's week map (CLAUDE.md). No map, no days.
        const wk = weeks.find(w => w.week === cw);
        if (!wk) {
          setScheduleMissing(true);
          setWeekDates([]);
          return;
        }
        setScheduleMissing(false);

        const weekStart = parseDateStr(String(wk.start).split('T')[0]);
        weekStart.setHours(12, 0, 0, 0);
        const days = [];
        for (let i = 0; i < 7; i++) {
          const d = new Date(weekStart);
          d.setDate(weekStart.getDate() + i);
          const dStr = getLocalDateStr(d);
          const label = d.toLocaleDateString('en-US', { weekday: 'short', day: 'numeric' });
          days.push({ date: d, dateStr: dStr, label });
        }
        setWeekDates(days);
      } catch (err) {
        console.error("Error resolving week dates:", err);
      }
    }

    resolveWeekAndDays();
  }, [leagueData, activeSeasonId, selectedDateStr, activeLeagueId, getSimulatedDate, seasonGameDays]);

  // Load dynamic players map & daily stats from context cached data
  useEffect(() => {
    if (!activeLeagueId || !leagueData || !selectedDateStr || seasonsLoading || seasonDataLoading) return;
    
    let cancelled = false;
    const lineupKey = `${activeLeagueId}|${myTeam?.id || ''}|${selectedDateStr}`;
    const fetchKey = `${lineupKey}|${liveVersion}`;

    async function loadDynamicPlayersAndStats() {
      try {
        const seasonId = leagueData?.season_id 
          ? String(leagueData.season_id) 
          : (activeSeasonId ? String(activeSeasonId) : '5');
        
        // Filter daily games list for the selected date from context cached games
        const dailyGames = gamesList.filter(g => {
          const gDateStr = g.date_played || g.date;
          if (!gDateStr) return false;
          return (gDateStr || '').split('T')[0].split(' ')[0] === selectedDateStr;
        });
        if (cancelled) return;
        setPwhlGamesToday(dailyGames);
        
        // Fetch daily stats and points for the selected date
        let pointsMap = {};
        let statsMap = {};
        const isFallback = playersList.length === 0 || (seasons.find(s => String(s.season_id) === String(seasonId))?.start_date && !playersList.some(p => String(p.season_id) === String(seasonId)));

        if (!isFallback) {
          const { fetchDailyPlayerPointsFromSnapshot } = await import('../services/statsEngine');
          const simDate = getSimulatedDate();
          
          const dayStart = parseDateStr(selectedDateStr);
          dayStart.setHours(0, 0, 0, 0);
          const dayEnd = parseDateStr(selectedDateStr);
          dayEnd.setHours(23, 59, 59, 999);
          
          const result = await fetchDailyPlayerPointsFromSnapshot(seasonId, dayStart, dayEnd, simDate, leagueData?.scoringSettings, activeLeagueId);
          pointsMap = result.pointsMap[selectedDateStr] || {};
          statsMap = result.statsMap[selectedDateStr] || {};
          if (cancelled) return;
          setDailyPointsMap(pointsMap);
        }
        
        const map = {};
        playersList.forEach(p => {
          const pId = p.id;
          if (!pId) return;
          
          const normPos = normalizePosition(p.position);
          const isGoalie = normPos === 'G';
          const actualTeamId = String(p.current_team_id || p.team_id || '');
          
          const statsObj = statsMap[pId];
          const game = dailyGames.find(g => 
            String(g.home_team) === actualTeamId || 
            String(g.visiting_team) === actualTeamId
          );
          // Second line of the row: the game before it starts, the stat line once there are stats.
          const gameText = game ? gameLineText(game, actualTeamId, pwhlTeams) : '';
          const statLine = game && statsObj ? (dayStatLine(normPos, statsObj) || '\u2014') : '';
          
          const rating = p.rating || (isGoalie ? 85 : (normPos === 'D' ? 82 : 84));
          
          map[String(pId)] = {
            ...p,
            id: String(pId),
            name: p.name || `${p.first_name || ''} ${p.last_name || ''}`.trim() || 'Unknown Player',
            pos: normPos,
            jersey_number: p.tp_jersey_number || p.jersey_number || '',
            teamId: actualTeamId,
            teamCode: pwhlTeams[actualTeamId]?.code || p.team_name || 'FA',
            teamLogo: pwhlTeams[actualTeamId]?.logo,
            team: pwhlTeams[actualTeamId]?.code || p.team_name || 'FA',
            rating,
            gameText,
            statLine,
            points: pointsMap[pId] || 0.0,
            raw: p
          };
        });

        // Fetch daily lineup state
        const lineup = myTeam ? await getDailyLineup(activeLeagueId, myTeam.id, selectedDateStr) : null;

        // Safeguard: a player on this fantasy roster must never vanish, even with no
        // player doc in this season's list (the server keeps one, but the screen must
        // not depend on it). Use the player's doc from any season for the name, the
        // lineup slot for the position, and show no PWHL team.
        const slotPos = {};
        Object.entries(lineup?.activeLineup || {}).forEach(([slot, id]) => { if (id) slotPos[String(id)] = slot[0]; });
        const rosterIds = new Set([...(myTeam?.players || []), ...Object.keys(slotPos), ...(lineup?.bench || [])].map(String));
        const missingIds = [...rosterIds].filter(id => !map[id]);
        const namesById = {};
        for (let i = 0; i < missingIds.length; i += 30) {
          const chunk = missingIds.slice(i, i + 30);
          const snap = await getDocs(query(collection(db, 'pwhl_players'), where('player_id', 'in', chunk)));
          snap.forEach(d => { const x = d.data(); namesById[String(x.player_id)] = x; });
        }
        missingIds.forEach(id => {
          const older = namesById[id] || {};
          const pos = slotPos[id] || normalizePosition(older.position) || 'F';
          map[id] = {
            id, name: older.name || `${older.first_name || ''} ${older.last_name || ''}`.trim() || `Player ${id}`,
            pos, jersey_number: older.tp_jersey_number || '', player_image: older.player_image || '', teamId: '', teamCode: 'FA', team: 'FA',
            rating: pos === 'G' ? 85 : pos === 'D' ? 82 : 84,
            gameText: '', statLine: '', points: pointsMap[id] || 0.0, raw: older,
          };
        });

        if (cancelled) return;
        setPlayersMap(map);
        if (lineup) setDailyLineup(lineup);
        setLineupErrorKey(null);
      } catch (err) {
        console.error("Error loading dynamic players and stats:", err);
        if (!cancelled) setLineupErrorKey(lineupKey);
      } finally {
        // Stamp in finally so a failed load does not leave the screen loading forever.
        if (!cancelled) setLoadedLineup({ lineupKey, fetchKey });
      }
    }
    
    loadDynamicPlayersAndStats();
    return () => { cancelled = true; };
  // myTeam rather than myTeam?.id: the effect also branches on the object
  // itself. It is set by the league-loading effect above, never here, so
  // tracking its identity cannot loop.
  }, [activeLeagueId, activeSeasonId, leagueData, selectedDateStr, myTeam, playersList, pwhlTeams,
      gamesList, seasonsLoading, seasonDataLoading, getSimulatedDate, seasons, liveVersion, lineupReload]);

  if (!activeLeagueId) {
    return <EmptyState icon={<Users className="w-8 h-8" />} title="Join or start a league" className="min-h-[60dvh]" />;
  }

  if (loading || loadingLeague || seasonsLoading || seasonDataLoading) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-24 rounded-xl" />
        <SkeletonRows count={8} />
      </div>
    );
  }

  if (leagueErrorFor === activeLeagueId && !leagueData) {
    return <ErrorState title="Couldn't load league" />;
  }

  if (!myTeam) {
    if (teamErrorFor === activeLeagueId) {
      return <ErrorState title="Couldn't load team" />;
    }
    return (
      <EmptyState
        icon={<Users className="w-8 h-8" />}
        title="No team in this league"
        action={<p className="text-sm text-slate-500">Ask the commissioner to add your team.</p>}
        className="min-h-[60dvh]"
      />
    );
  }

  const rosterSettings = leagueData?.rosterSettings || { bench: 4, forwards: { starters: 6 }, defense: { starters: 4 }, goalies: { starters: 1 } };
  const fLimit = rosterSettings.forwards?.starters ?? 6;
  const dLimit = rosterSettings.defense?.starters ?? 4;
  const gLimit = rosterSettings.goalies?.starters ?? 1;

  const isPending = isLeaguePreDraft(leagueData);

  // First load for this team/day: no rows to show yet. A reload of the same day
  // (live points update) keeps the rows on screen and shows "Updating".
  const lineupKey = `${activeLeagueId}|${myTeam?.id || ''}|${selectedDateStr}`;
  const lineupFirstLoad = !!leagueData && !!selectedDateStr && loadedLineup?.lineupKey !== lineupKey;
  const lineupUpdating = !lineupFirstLoad && loadedLineup?.fetchKey !== `${lineupKey}|${liveVersion}`;

  const simDate = getSimulatedDate();
  const simDateStr = getLocalDateStr(simDate);
  const isReadOnly = isPending || (selectedDateStr < simDateStr);


  const handlePlayerClick = (p) => {
    setSelectedCardPlayer({ ...p, isUndroppable: (leagueData?.undroppable_players || []).includes(String(p.id)) });
  };

  // Lock checking function
  const isPlayerLocked = (player) => {
    if (isReadOnly) return true;
    if (!player || !player.teamId) return false;
    const game = pwhlGamesToday.find(g => {
      return String(g.home_team) === player.teamId || String(g.visiting_team) === player.teamId;
    });

    if (game) {
      const gameStart = new Date(game.date_played || game.date);
      return simDate >= gameStart;
    }
    return false;
  };

  // Click validation and movement actions
  const handleSwapFromSelect = async (benchPlayerId, activeSlot) => {
    if (isReadOnly || isUpdating) return;
    const bp = playersMap[benchPlayerId];
    if (!bp || isPlayerLocked(bp)) return;

    // Verify position eligibility
    const slotPos = activeSlot.charAt(0); // 'F', 'D', or 'G'
    if (bp.pos !== slotPos) {
      toast(`${slotPos === 'F' ? 'Only forwards fit F slots' : slotPos === 'D' ? 'Only defenders fit D slots' : 'Only goalies fit G slots'}`, { tone: 'error' });
      return;
    }

    const activePlayerId = dailyLineup.activeLineup[activeSlot];
    const ap = playersMap[activePlayerId];
    if (ap && isPlayerLocked(ap)) {
      toast(`Locked — ${ap.name}'s game started`, { tone: 'error' });
      return;
    }

    const newActiveLineup = { ...dailyLineup.activeLineup, [activeSlot]: benchPlayerId };
    let newBench = dailyLineup.bench.filter(id => id !== benchPlayerId);
    if (activePlayerId) {
      newBench.push(activePlayerId);
    }

    setIsUpdating(true);
    try {
      await saveDailyLineup(activeLeagueId, myTeam.id, selectedDateStr, newActiveLineup, newBench);
      setDailyLineup({ activeLineup: newActiveLineup, bench: newBench });
      return true;
    } catch (err) {
      console.error("Error swapping player:", err);
      toast(userErrorMessage(err, 'Lineup not saved. Try again.'), { tone: 'error' });
    } finally {
      setIsUpdating(false);
    }
  };

  const handleMoveToBench = async (playerId, slotKey) => {
    if (isReadOnly || isUpdating) return;
    const p = playersMap[playerId];
    if (!p || isPlayerLocked(p)) return;

    const newActiveLineup = { ...dailyLineup.activeLineup };
    newActiveLineup[slotKey] = null;
    const newBench = [...dailyLineup.bench, playerId];

    setIsUpdating(true);
    try {
      await saveDailyLineup(activeLeagueId, myTeam.id, selectedDateStr, newActiveLineup, newBench);
      setDailyLineup({ activeLineup: newActiveLineup, bench: newBench });
      return true;
    } catch (err) {
      console.error("Error moving player to bench:", err);
      toast(userErrorMessage(err, 'Lineup not saved. Try again.'), { tone: 'error' });
    } finally {
      setIsUpdating(false);
    }
  };

  // HTML5 Drag and Drop handlers
  const handleDragStart = (e, playerId, source) => {
    const p = playersMap[playerId];
    if (isPlayerLocked(p)) {
      e.preventDefault();
      return;
    }
    setDraggingPlayerId(playerId);
    setDraggingSource(source);
    e.dataTransfer.setData('text/plain', playerId);
  };

  // One move, from one place to another: used by drag-and-drop (handleDrop) and by the Move sheet.
  // `source` / `target`: { type: 'active', slot: 'F1' } or { type: 'bench', index: 0 }.
  // Returns true when the lineup was saved.
  const movePlayer = async ({ playerId, source, target }) => {
    const isSameTarget = (
      (source.type === 'active' && target.type === 'active' && source.slot === target.slot) ||
      (source.type === 'bench' && target.type === 'bench' && source.index === target.index)
    );
    if (isSameTarget) return;

    const newActiveLineup = { ...dailyLineup.activeLineup };
    let newBench = [...dailyLineup.bench];

    const playerToMove = playerId;
    const playerAtTarget = target.type === 'active' ? newActiveLineup[target.slot] : newBench[target.index];

    // Verify player position eligibility for the target slot
    if (target.type === 'active') {
      const p = playersMap[playerToMove];
      const slotPos = target.slot.charAt(0); // 'F', 'D', or 'G'
      if (p.pos !== slotPos) {
        toast(`${slotPos === 'F' ? 'Only forwards fit F slots' : slotPos === 'D' ? 'Only defenders fit D slots' : 'Only goalies fit G slots'}`, { tone: 'error' });
        return;
      }
    }
    // If swapping an active player back to the dragging source slot, verify their eligibility
    if (playerAtTarget && source.type === 'active') {
      const p = playersMap[playerAtTarget];
      const slotPos = source.slot.charAt(0); // 'F', 'D', or 'G'
      if (p.pos !== slotPos) {
        toast(`${slotPos === 'F' ? 'Only forwards fit F slots' : slotPos === 'D' ? 'Only defenders fit D slots' : 'Only goalies fit G slots'}`, { tone: 'error' });
        return;
      }
    }

    // Verify target player is not locked
    const targetPlayer = playersMap[playerAtTarget];
    if (isPlayerLocked(targetPlayer)) {
      toast('Locked — game already started', { tone: 'error' });
      return;
    }

    if (source.type === 'active') {
      newActiveLineup[source.slot] = null;
    } else {
      newBench = newBench.filter(id => id !== playerToMove);
    }

    if (target.type === 'active') {
      newActiveLineup[target.slot] = playerToMove;
    } else {
      newBench.push(playerToMove);
    }

    if (playerAtTarget) {
      if (source.type === 'active') {
        newActiveLineup[source.slot] = playerAtTarget;
      } else {
        newBench.push(playerAtTarget);
      }
    }

    newBench = newBench.filter(Boolean);

    setIsUpdating(true);
    try {
      await saveDailyLineup(activeLeagueId, myTeam.id, selectedDateStr, newActiveLineup, newBench);
      setDailyLineup({ activeLineup: newActiveLineup, bench: newBench });
      return true;
    } catch (err) {
      console.error("Failed to save daily lineup:", err);
      toast(userErrorMessage(err, 'Lineup not saved. Try again.'), { tone: 'error' });
    } finally {
      setIsUpdating(false);
    }
  };

  const handleDrop = async (e, target) => {
    e.preventDefault();
    if (!draggingPlayerId || !draggingSource) return;
    try {
      await movePlayer({ playerId: draggingPlayerId, source: draggingSource, target });
    } finally {
      setDraggingPlayerId(null);
      setDraggingSource(null);
    }
  };

  // ── Display helpers (no lineup rules here: moves go through movePlayer and the handlers above) ──
  const slotKeysFor = (pos) => {
    const limit = pos === 'F' ? fLimit : pos === 'D' ? dLimit : pos === 'G' ? gLimit : 0;
    const keys = [];
    for (let i = 1; i <= limit; i++) keys.push(`${pos}${i}`);
    return keys;
  };
  const isViewingToday = selectedDateStr === simDateStr;
  const undroppable = leagueData?.undroppable_players || [];

  // "Locked — game started 7:00 PM" when the feed gives the start time; else "Locked".
  const lockReasonFor = (player) => {
    if (!player) return 'Locked';
    const game = player.teamId
      ? pwhlGamesToday.find(g => String(g.home_team) === player.teamId || String(g.visiting_team) === player.teamId)
      : null;
    const time = gameTimeText(game);
    return time ? `Locked — game started ${time}` : 'Locked';
  };

  // Second line: the stat line once there are stats; before that the game ("vs BOS 7:00 PM").
  const metaFor = (p) => {
    if (p.statLine) return p.statLine;
    if (!p.gameText) return 'No game';
    return selectedDateStr < simDateStr ? 'DNP' : p.gameText;
  };
  const pointsFor = (p) => formatPoints(dailyPointsMap[p.id] || 0.0);
  const badgesFor = (p) => (undroppable.includes(String(p.id))
    ? <StatusPill tone="warning" className="shrink-0">Can't drop</StatusPill>
    : null);

  // Run a move from the sheet or a Start button: spinner on that row, toast when saved.
  const runRowMove = async (rowId, move, message) => {
    setMoveFor(null);
    setMovingId(String(rowId));
    try {
      const saved = await move();
      if (saved) toast(message);
    } finally {
      setMovingId(null);
    }
  };

  // The slot pill on each row (CEO, 2026-12-03): F / D / G for a starter slot, BE for the bench. Past days show the
  // label as text; a locked player's pill shows a lock and a tap says why; otherwise a tap opens the move tray.
  const slotLabelOf = (source) => (source.type === 'active' ? source.slot.charAt(0) : BENCH_LABEL);
  const pillFor = (p, pId, source) => {
    const label = slotLabelOf(source);
    if (isReadOnly) return <SlotPill mode="text" label={label} />;
    if (p && movingId === String(p.id)) return <SlotPill mode="busy" label={label} />;
    if (!p) {
      return (
        <SlotPill
          label={label}
          ariaLabel={`Fill the empty ${label} slot`}
          disabled={isUpdating}
          onClick={() => setMoveFor({ emptySlot: source.slot })}
        />
      );
    }
    if (isPlayerLocked(p)) {
      const reason = lockReasonFor(p);
      return (
        <SlotPill
          mode="locked"
          label={label}
          ariaLabel={`${p.name}: ${reason}`}
          onLockedTap={() => toast(reason)}
        />
      );
    }
    return (
      <SlotPill
        label={label}
        ariaLabel={`Move ${p.name}, now ${label === BENCH_LABEL ? 'on the bench' : `in a ${label} slot`}`}
        disabled={isUpdating}
        onClick={() => setMoveFor({ playerId: pId, source })}
      />
    );
  };

  // Drag props for a row: only on fine pointers; the row's drop does not bubble to the bench zone.
  const dragPropsFor = (pId, source, canDrag) => (FINE_POINTER ? {
    draggable: canDrag,
    className: canDrag ? 'cursor-grab' : undefined,
    onDragStart: (e) => handleDragStart(e, pId, source),
    onDragOver: (e) => e.preventDefault(),
    onDrop: (e) => { e.stopPropagation(); handleDrop(e, source); },
  } : undefined);

  const starterSlots = [...slotKeysFor('F'), ...slotKeysFor('D'), ...slotKeysFor('G')];
  const benchPlayers = dailyLineup.bench.map(pId => playersMap[pId]).filter(Boolean);

  // ── Move tray: the player on top, then every place she can move to, each with its slot pill ──
  // A row for a place that holds a player (or the player being moved).
  const placeOf = (pl, slotLabel) => ({
    slotLabel,
    name: pl.name,
    image: pl.player_image || '',
    team: pl.team,
    meta: metaFor(pl),
    value: pointsFor(pl),
  });
  let moveTitle = '';
  let moveCurrent = null;
  let moveOptions = [];
  if (moveFor?.playerId !== undefined) {
    const mover = playersMap[moveFor.playerId];
    const { source } = moveFor;
    moveTitle = mover ? `Move ${mover.name}` : 'Move';
    if (mover) {
      moveCurrent = placeOf(mover, slotLabelOf(source));
      const move = (target, message) => () => runRowMove(mover.id, () => movePlayer({ playerId: moveFor.playerId, source, target }), message);
      if (source.type === 'active') {
        // A starter can go to the bench: in place of a bench player of her position (a swap), or to an open spot.
        // Swapping with another starter of the same position changes nothing, so it is not offered.
        dailyLineup.bench.forEach((benchId, index) => {
          const bp = playersMap[benchId];
          if (!bp || bp.pos !== mover.pos) return;
          const locked = isPlayerLocked(bp);
          moveOptions.push({
            key: `bench-${benchId}`,
            ...placeOf(bp, BENCH_LABEL),
            disabled: locked,
            reason: locked ? lockReasonFor(bp) : undefined,
            ariaLabel: `Move ${mover.name} to the bench, ${bp.name} to ${source.slot.charAt(0)}`,
            // Same move as dragging the bench player onto this starter's slot.
            onSelect: () => runRowMove(mover.id, () => movePlayer({ playerId: benchId, source: { type: 'bench', index }, target: { type: 'active', slot: source.slot } }), 'Swapped'),
          });
        });
        moveOptions.push({
          key: 'bench', slotLabel: BENCH_LABEL, empty: true,
          ariaLabel: `Move ${mover.name} to the bench`,
          onSelect: () => runRowMove(mover.id, () => handleMoveToBench(mover.id, source.slot), 'Moved to bench'),
        });
      } else {
        // A bench player can go to any starter slot of her position: an empty one, or in place of the starter.
        const slots = slotKeysFor(mover.pos);
        const emptySlot = slots.find(sl => !dailyLineup.activeLineup[sl]);
        if (emptySlot) {
          moveOptions.push({
            key: emptySlot, slotLabel: mover.pos, empty: true,
            ariaLabel: `Move ${mover.name} to the empty ${mover.pos} slot`,
            onSelect: move({ type: 'active', slot: emptySlot }, 'Moved to starters'),
          });
        }
        slots.filter(sl => dailyLineup.activeLineup[sl]).forEach(sl => {
          const occId = dailyLineup.activeLineup[sl];
          const occ = playersMap[occId];
          const locked = !!occ && isPlayerLocked(occ);
          moveOptions.push({
            key: sl,
            ...(occ ? placeOf(occ, mover.pos) : { slotLabel: mover.pos, name: `Player ${occId}`, image: '' }),
            disabled: locked,
            reason: locked ? lockReasonFor(occ) : undefined,
            ariaLabel: `Move ${mover.name} to ${mover.pos}, ${occ?.name || 'the starter'} to the bench`,
            onSelect: move({ type: 'active', slot: sl }, 'Swapped'),
          });
        });
      }
    }
  } else if (moveFor?.emptySlot) {
    const slot = moveFor.emptySlot;
    const pos = slot.charAt(0);
    moveTitle = `Fill ${pos} slot`;
    moveCurrent = { slotLabel: pos, empty: true };
    moveOptions = benchPlayers.filter(p => p.pos === pos).map(p => {
      const locked = isPlayerLocked(p);
      return {
        key: p.id,
        ...placeOf(p, BENCH_LABEL),
        disabled: locked,
        reason: locked ? lockReasonFor(p) : undefined,
        ariaLabel: `Move ${p.name} to the empty ${pos} slot`,
        onSelect: () => runRowMove(p.id, () => handleSwapFromSelect(p.id, slot), 'Moved to starters'),
      };
    });
  }

  const cardClass = 'rounded-xl border border-[var(--border-primary)] bg-white overflow-hidden';
  const sectionHeading = 'px-3 py-2 text-sm font-semibold text-[var(--text-primary)] bg-[var(--bg-surface-alt)] border-b border-[var(--border-subtle)]';

  const goToWeekOffset = (days) => {
    const currentD = parseDateStr(selectedDateStr);
    currentD.setDate(currentD.getDate() + days);
    setSelectedDateStr(getLocalDateStr(currentD));
  };

  let lineupBody;
  if (lineupErrorKey === lineupKey) {
    lineupBody = <ErrorState title="Couldn't load lineup" onRetry={() => setLineupReload(n => n + 1)} className={cardClass} />;
  } else if (lineupFirstLoad) {
    lineupBody = <SkeletonRows count={8} />;
  } else {
    lineupBody = (
      <div className="grid gap-4 md:grid-cols-2 md:items-start">
        <section aria-labelledby="roster-starters" className={cardClass}>
          <h2 id="roster-starters" className={sectionHeading}>Starters</h2>
          <ul className="divide-y divide-[var(--border-subtle)]">
            {starterSlots.map(slotKey => {
              const pos = slotKey.charAt(0);
              const pId = dailyLineup.activeLineup[slotKey];
              const p = pId ? playersMap[pId] : null;
              const source = { type: 'active', slot: slotKey };
              const isLocked = p ? isPlayerLocked(p) : false;
              return (
                <LineupSlotRow
                  key={slotKey}
                  pos={pos}
                  pill={pillFor(p, pId, source)}
                  player={p}
                  meta={p ? metaFor(p) : undefined}
                  value={p ? pointsFor(p) : undefined}
                  badges={p ? badgesFor(p) : undefined}
                  onOpen={p ? () => handlePlayerClick(p) : undefined}
                  dragProps={dragPropsFor(pId, source, !isReadOnly && !isLocked && !!p)}
                />
              );
            })}
          </ul>
        </section>

        <section
          aria-labelledby="roster-bench"
          className={cardClass}
          onDragOver={FINE_POINTER ? (e) => e.preventDefault() : undefined}
          onDrop={FINE_POINTER ? (e) => handleDrop(e, { type: 'bench', index: dailyLineup.bench.length }) : undefined}
        >
          <h2 id="roster-bench" className={sectionHeading}>Bench</h2>
          {benchPlayers.length === 0 ? (
            <p className="px-3 py-6 text-center text-sm text-slate-500">Bench empty</p>
          ) : (
            <ul className="divide-y divide-[var(--border-subtle)]">
              {benchPlayers.map((p, idx) => {
                const source = { type: 'bench', index: idx };
                return (
                  <LineupSlotRow
                    key={p.id}
                    pos={p.pos}
                    pill={pillFor(p, p.id, source)}
                    player={p}
                    meta={metaFor(p)}
                    value={pointsFor(p)}
                    badges={badgesFor(p)}
                    onOpen={() => handlePlayerClick(p)}
                    dragProps={dragPropsFor(p.id, source, !isReadOnly && !isPlayerLocked(p))}
                  />
                );
              })}
            </ul>
          )}
        </section>
      </div>
    );
  }

  // Before the draft there is no lineup: blank starter and bench slots, and a note with the draft time.
  const benchSlotCount = rosterSettings.bench ?? 4;
  const rosterStage = getLeagueStage(leagueData, { now: simDate });
  const isPreDraft = isPreDraftStage(rosterStage);
  let draftLine = '';
  if (rosterStage === 'drafting') {
    draftLine = 'Draft in progress';
  } else if (isPreDraft && leagueData?.draftDate) {
    const raw = leagueData.draftDate;
    const draftAt = typeof raw?.toDate === 'function' ? raw.toDate() : new Date(raw);
    if (!Number.isNaN(draftAt.getTime())) draftLine = `Draft ${formatShortDate(draftAt)} \u00b7 ${formatTime(draftAt)}`;
  }

  return (
    <div className="text-[var(--text-primary)]">
      <header className="flex items-start justify-between gap-3 mb-4">
        <div className="min-w-0 flex items-center gap-3">
          <TeamAvatar name={myTeam?.teamName} logo={myTeam?.logo} size="lg" />
          <div className="min-w-0">
            <div className="flex items-center gap-1">
              <h1 className="font-sports text-2xl font-bold text-[var(--text-primary)] truncate">
                {myTeam?.teamName || 'My team'}
              </h1>
              {myTeam && (
                <IconButton label="Edit team" onClick={() => setEditingTeam(true)} className="shrink-0 -my-2">
                  <Pencil className="w-4 h-4" aria-hidden="true" />
                </IconButton>
              )}
            </div>
            {ownerFullName(myTeam) && (
              <p className="text-sm text-[var(--text-secondary)] truncate">{ownerFullName(myTeam)}</p>
            )}
            {isViewingToday && liveDay?.status && (
              <div className="mt-1"><LiveBadge liveDay={liveDay} /></div>
            )}
          </div>
        </div>
        {!isPreDraft && <UpdatingIndicator show={lineupUpdating} className="mt-2 shrink-0" />}
      </header>

      {editingTeam && myTeam && (
        <EditTeamSheet
          leagueId={activeLeagueId}
          team={myTeam}
          onClose={() => setEditingTeam(false)}
          onSaved={(changes) => setMyTeam(prev => (prev ? { ...prev, ...changes } : prev))}
        />
      )}

      {isPreDraft ? (
        // Before and during the draft: the lineup's shape with every slot blank, and one note. Nothing to tap.
        <>
          <p className="mb-4 flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600">
            <Lock className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
            <span>
              <span className="font-medium text-[var(--text-primary)]">Your roster opens after the draft</span>
              {draftLine && <span className="block tabular-nums">{draftLine}</span>}
            </span>
          </p>
          <div className="grid gap-4 md:grid-cols-2 md:items-start">
            <section aria-labelledby="roster-starters" className={cardClass}>
              <h2 id="roster-starters" className={sectionHeading}>Starters</h2>
              <ul className="divide-y divide-[var(--border-subtle)]">
                {starterSlots.map(slotKey => (
                  <LineupSlotRow key={slotKey} pos={slotKey.charAt(0)} pill={<SlotPill mode="text" label={slotKey.charAt(0)} />} blank />
                ))}
              </ul>
            </section>
            {benchSlotCount > 0 && (
              <section aria-labelledby="roster-bench" className={cardClass}>
                <h2 id="roster-bench" className={sectionHeading}>Bench</h2>
                <ul className="divide-y divide-[var(--border-subtle)]">
                  {Array.from({ length: benchSlotCount }, (_, i) => (
                    <LineupSlotRow key={`BE${i}`} pos="bench" pill={<SlotPill mode="text" label={BENCH_LABEL} />} blank />
                  ))}
                </ul>
              </section>
            )}
          </div>
        </>
      ) : (
        <>
        <div className="sticky top-14 md:top-[104px] z-10 -mx-4 px-4 py-2 mb-4 bg-white border-b border-[var(--border-subtle)]
          md:mx-0 md:px-2 md:rounded-xl md:border md:border-[var(--border-primary)] select-none">
          <DayPicker
            days={scheduleMissing ? [] : weekDates.map(d => ({ date: d.dateStr, isToday: d.dateStr === simDateStr }))}
            value={selectedDateStr}
            onChange={setSelectedDateStr}
            onPrevWeek={() => goToWeekOffset(-7)}
            onNextWeek={() => goToWeekOffset(7)}
            canPrev={resolvedCurrentWeek > 1}
            canNext={!(seasonWeeks.length > 0 && resolvedCurrentWeek >= seasonWeeks.length)}
            weekLabel={`Week ${resolvedCurrentWeek}`}
          />
          {scheduleMissing && <p className="py-3 text-center text-sm text-slate-500">No schedule yet</p>}
        </div>

        {isReadOnly && (
          <p className="mb-4 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-800">
            <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />
            {isPending ? 'Locked until the draft' : 'Past day — view only'}
          </p>
        )}

        {lineupBody}
        </>
      )}

      <MoveSheet
        open={!!moveFor}
        onClose={() => setMoveFor(null)}
        title={moveTitle}
        current={moveCurrent}
        options={moveOptions}
        busy={isUpdating}
      />

      <PlayerCardModal 
        player={selectedCardPlayer} 
        onClose={() => setSelectedCardPlayer(null)} 
      />
    </div>
  );
}
