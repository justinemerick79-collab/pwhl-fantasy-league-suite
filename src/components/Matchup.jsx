import { useState, useEffect, useRef, useMemo } from 'react';
import { Trophy, Moon } from 'lucide-react';
import { db } from '../firebase.js';
import { doc, collection, getDocs, query, where, updateDoc, onSnapshot } from 'firebase/firestore';
import { useAuth } from '../contexts/AuthContext';
import { useMaskedTeams } from '../hooks/useHiddenTeams';
import { useTimeTravel } from '../contexts/TimeTravelContext';
import { useData, toSeasonPlayer } from '../contexts/DataContext';
import { teamPlayerIds, lineupPlayerIds, loadPlayerDocs, loadSeasonPwhlTeams, loadDayGames, loadLineupsForRange } from '../services/matchupData';
import { withRetry } from '../services/retry';
import { useToast } from '../contexts/FeedbackContext';
import PlayerCardModal from './PlayerCardModal';
import MatchupResultModal from './MatchupResultModal';
import { track } from '../services/analytics';
import { timeTrace } from '../services/perf';
import { useLiveDay, useLiveGames } from '../hooks/useLiveStats';
import LiveBadge from './LiveBadge';
import { leagueMemberIds } from '../services/leagueStatus';
import { teamScoreForDates, lineupForDay } from '../services/matchupScore';
import { getLeagueStage, isPreDraftStage } from '../services/leagueStage';
import { leaguePeriods, periodForDay, periodForWeek } from '../services/leaguePeriods';
import { scheduleLeagueDraft } from '../services/leagueService';
import { userErrorMessage } from '../services/userErrors';
import { DayPicker } from './ui/DayPicker';
import { EmptyState, ErrorState, Skeleton, SkeletonRows, UpdatingIndicator } from './ui/States';
import { Button } from './ui/Button';
import Scoreboard from './matchup/Scoreboard';
import DraftHome from './matchup/DraftHome';
import CelebrationCard from './matchup/CelebrationCard';
import LineupCompare from './matchup/LineupCompare';
import { GamesPanel } from './matchup/GameCard';
import GameSheet from './home/GameSheet';
import DraftLobbySheet from './matchup/DraftLobbySheet';
import TeamRosterSheet from './shared/TeamRosterSheet';
import { formatPoints, formatShortDate, formatTime } from './matchup/matchupFormat';
import { scoringStatLine } from '../services/scoring';
import { gameView, liveGameTag } from '../services/pwhlSchedule';
import { LiveMeta } from './ui/LiveGameTag';


// Shared empty values, so stamped state that falls back to them keeps one identity between renders.
const NO_TEAMS = {};
const NO_GAMES = [];

export default function Matchup({ activeLeagueId, setCurrentTab }) {
  const { currentUser } = useAuth();
  const { activeSeasonId, activeSeasonReady, getSimulatedDate, simulationState } = useTimeTravel();
  const { seasons, seasonsLoading } = useData();
  const toast = useToast();

  const getLocalDateStr = (date) => {
    if (!date) return '';
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };
  const getPSTDateStr = (date) => {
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
  };
  const getGameDatePSTStr = (dateStr) => {
    if (!dateStr) return '';
    const s = String(dateStr);
    if (s.length >= 10 && s.charAt(4) === '-' && s.charAt(7) === '-') {
      return s.slice(0, 10);
    }
    return getPSTDateStr(new Date(s));
  };
  // Safe parser: avoids UTC midnight shift when parsing "YYYY-MM-DD" strings
  const parseDateStr = (dateStr) => {
    if (!dateStr) return new Date();
    // If it's already an ISO string with time info, parse normally
    if (dateStr.includes('T') || dateStr.includes(' ')) return new Date(dateStr);
    // Bare YYYY-MM-DD: parse as local noon to avoid timezone day shift
    const [y, m, d] = dateStr.split('-').map(Number);
    return new Date(y, m - 1, d, 12, 0, 0);
  };

  const [leagueData, setLeagueData] = useState(null);

  // Season data from DataContext — must be after leagueData declaration
  const seasonId = leagueData?.season_id 
    ? String(leagueData.season_id) 
    : (activeSeasonId ? String(activeSeasonId) : '5');

  // Wait for the league (its season wins) or the real active season. Before, the '5' placeholder started a
  // download of a whole wrong season on every open (Phase 1 speed plan, 2026-12-04).
  const seasonIdKnown = Boolean(leagueData?.season_id) || activeSeasonReady;

  // Matchup reads only what it shows (mobile speed plan C1, services/matchupData.js): the PWHL teams once per season
  // here, the viewed day's games and the two teams' players below. Before, it waited for the whole season file.
  const [seasonTeams, setSeasonTeams] = useState({ seasonId: null, teams: NO_TEAMS });
  useEffect(() => {
    if (!seasonId || !seasonIdKnown || seasonsLoading) return undefined;
    let cancelled = false;
    loadSeasonPwhlTeams(seasonId, seasons)
      .then(teams => { if (!cancelled) setSeasonTeams({ seasonId, teams }); })
      .catch(err => {
        console.error('Error loading PWHL teams:', err);
        if (!cancelled) setSeasonTeams({ seasonId, teams: NO_TEAMS });
      });
    return () => { cancelled = true; };
  }, [seasonId, seasonIdKnown, seasonsLoading, seasons]);
  const pwhlTeams = seasonTeams.seasonId === seasonId ? seasonTeams.teams : NO_TEAMS;

  // Only the season id is waited for now; every read below carries its own stamp.
  const seasonDataLoading = !seasonIdKnown;
  const [loadedTeams, setTeams] = useState([]);
  const teams = useMaskedTeams(activeLeagueId, loadedTeams); // teams this member hid show as "Team N"
  const [loading, setLoading] = useState(true);
  const [rosterTeamId, setRosterTeamId] = useState(null); // opponent's roster tray (TeamRosterSheet)
  // Stamp of the matchup slice currently held in state. Compared against
  // matchupDataKey below to derive "refreshing" during render, rather than
  // flipping a flag inside the effect (see CLAUDE.md: prefer deriving over
  // mirroring). `loading` above gates the whole screen on first load; this only
  // signals a refresh in place, so moving between weeks and dates never blanks
  // out the scoreboard.
  const [loadedMatchupKey, setLoadedMatchupKey] = useState(null);
  const [timeLeft, setTimeLeft] = useState({ days: 0, hours: 0, minutes: 0, seconds: 0, totalMs: 0 });
  const [isDraftDetailsOpen, setIsDraftDetailsOpen] = useState(false);
  const [selectedCardPlayer, setSelectedCardPlayer] = useState(null);
  // Load failures, stamped with what failed (league id / matchup slice) so the error
  // state is derived and a stamp from another league or day never shows (MU-29).
  const [leagueErrorFor, setLeagueErrorFor] = useState(null);
  const [teamsErrorFor, setTeamsErrorFor] = useState(null);
  const [matchupErrorKey, setMatchupErrorKey] = useState(null);

  const [weeklyMatchups, setWeeklyMatchups] = useState([]);
  // Every matchup of the league from the same read, stamped with its league: the preseason preview
  // (week-1 opponent), the next matchup after an off/bye week, and the champion's final.
  const [allMatchupsFor, setAllMatchupsFor] = useState({ leagueId: null, list: [] });
  const [dailyPlayerStats, setDailyPlayerStats] = useState({});
  const [dailyPlayerStatsBreakdown, setDailyPlayerStatsBreakdown] = useState({});
  const [selectedMatchupDate, setSelectedMatchupDate] = useState(null);
  const lastSimDateStrRef = useRef('');
  const lastLeagueIdRef = useRef('');
  const lastSeasonIdRef = useRef('');
  const lastWeekRef = useRef(null);

  // The viewed day's PWHL games, stamped with the day.
  const selectedDayStr = selectedMatchupDate ? getLocalDateStr(selectedMatchupDate) : '';
  const [dayGamesState, setDayGamesState] = useState({ day: null, games: NO_GAMES });
  useEffect(() => {
    if (!selectedDayStr) return undefined;
    let cancelled = false;
    loadDayGames(selectedDayStr)
      .then(games => { if (!cancelled) setDayGamesState({ day: selectedDayStr, games }); })
      .catch(err => {
        console.error('Error loading the day\'s games:', err);
        if (!cancelled) setDayGamesState({ day: selectedDayStr, games: NO_GAMES });
      });
    return () => { cancelled = true; };
  }, [selectedDayStr]);
  const pwhlGames = dayGamesState.day === selectedDayStr ? dayGamesState.games : NO_GAMES;
  // The game whose tray is open (home/GameSheet.jsx, the same tray as Home's schedule).
  const [trayGameId, setTrayGameId] = useState(null);

  // The two teams' player docs (raw), read in the matchup load below and kept for the season: a cache in a ref,
  // and a copy in state (stamped with the season) for rendering.
  const playerDocsRef = useRef({ seasonId: null, byId: {} });
  const [playerDocs, setPlayerDocs] = useState({ seasonId: null, byId: {} });

  const playersMap = useMemo(() => {
    const map = {};
    if (playerDocs.seasonId !== seasonId) return map;
    Object.entries(playerDocs.byId).forEach(([rosterId, raw]) => {
      if (!raw) return; // found in no season: the row shows "Player {id}"
      const p = toSeasonPlayer(raw, rosterId);
      const cleanId = rosterId;
      const rating = p.rating || (p.pos === 'G' ? 85 : (p.pos === 'D' ? 82 : 84));
      map[cleanId] = {
        ...p,
        id: rosterId,
        teamCode: pwhlTeams[p.team_id]?.code || p.team_name || 'FA',
        teamLogo: pwhlTeams[p.team_id]?.logo,
        team: pwhlTeams[p.team_id]?.code || p.team_name || 'FA',
        rating
      };
    });
    return map;
  }, [playerDocs, seasonId, pwhlTeams]);

  // Derived straight from the season doc rather than mirrored into state by an
  // effect. Mirroring left seasonWeeks one render behind `seasons`, which is the
  // class of race this screen has been bitten by before. Reuses the `seasonId`
  // computed above, which already prefers leagueData.season_id.
  const seasonWeeks = useMemo(() => {
    if (!activeLeagueId || !leagueData || seasonsLoading || seasonDataLoading) return [];
    const currentSeasonDoc = seasons.find(s => String(s.season_id) === String(seasonId));
    return currentSeasonDoc?.weeks || [];
  }, [activeLeagueId, leagueData, seasons, seasonId, seasonsLoading, seasonDataLoading]);

  // The league's matchup weeks (services/leaguePeriods.js). A period can cover two calendar weeks (2026-27's Week 1
  // is Dec 5 – 13); its matchups are stored under its last calendar week.
  const periods = useMemo(() => leaguePeriods(leagueData, seasonWeeks), [leagueData, seasonWeeks]);
  const viewedPeriod = useMemo(
    () => periodForDay(periods, getLocalDateStr(selectedMatchupDate || getSimulatedDate())),
    [periods, selectedMatchupDate, getSimulatedDate]
  );

  // Matchup Result Modal states
  const [showResultModal, setShowResultModal] = useState(false);
  const [completedMatchup, setCompletedMatchup] = useState(null);
  const [isCompletedWeekBye, setIsCompletedWeekBye] = useState(false);


  const resolvedCurrentWeek = useMemo(() => {
    if (!leagueData) return 1;
    const targetDate = selectedMatchupDate || getSimulatedDate();
    const targetDateStr = getLocalDateStr(targetDate);
    const targetLocal = parseDateStr(targetDateStr);
    targetLocal.setHours(12, 0, 0, 0);

    let cw = leagueData.currentWeek || 1;
    if (seasonWeeks && seasonWeeks.length > 0) {
      const matchedWeek = seasonWeeks.find(w => {
        const s = parseDateStr(getPSTDateStr(w.start));
        s.setHours(0, 0, 0, 0);
        const e = parseDateStr(getPSTDateStr(w.end));
        e.setHours(23, 59, 59, 999);
        return targetLocal >= s && targetLocal <= e;
      });
      if (matchedWeek) {
        cw = matchedWeek.week;
      }
    }
    // Inside a matchup period, the week whose matchups are shown is the period's last (where they are stored).
    return viewedPeriod ? viewedPeriod.lastWeek : cw;
  }, [leagueData, seasonWeeks, selectedMatchupDate, getSimulatedDate, viewedPeriod]);

  // One matchup_view per league and week shown (not on every re-render).
  // Live scoring: today's points document and today's games. Each server update
  // bumps liveVersion, which the matchup data effect below depends on.
  const todayStr = getPSTDateStr(getSimulatedDate());
  const liveDay = useLiveDay(todayStr);
  const liveVersion = liveDay?.version || 0;
  const liveGames = useLiveGames();

  const leagueLoaded = Boolean(leagueData);
  useEffect(() => {
    if (activeLeagueId && leagueLoaded) track('matchup_view', { league_id: activeLeagueId, week: resolvedCurrentWeek });
  }, [activeLeagueId, leagueLoaded, resolvedCurrentWeek]);

  // Week boundaries come only from the season's week map. No map, no bounds:
  // never invent dates (CLAUDE.md, "Week boundaries come from the season document").
  const matchupWeekBounds = useMemo(() => {
    const wk = (seasonWeeks || []).find(w => w.week === resolvedCurrentWeek);
    if (!wk) return null;
    // A matchup period runs from its first day to its last (two calendar weeks when a short week joined).
    const weekStartStr = viewedPeriod?.startDay || getPSTDateStr(wk.start);
    const weekEndStr = viewedPeriod?.endDay || getPSTDateStr(wk.end);

    const s = parseDateStr(weekStartStr);
    s.setHours(0, 0, 0, 0);
    const e = parseDateStr(weekEndStr);
    e.setHours(23, 59, 59, 999);
    return {
      start: s,
      end: e
    };
  }, [seasonWeeks, resolvedCurrentWeek, viewedPeriod]);

  const { isOffWeek, weekDateRange } = useMemo(() => {
    if (!leagueData) return { isOffWeek: false, weekDateRange: '' };
    
    if (seasonWeeks && seasonWeeks.length > 0) {
      const wk = seasonWeeks.find(w => w.week === resolvedCurrentWeek);
      if (wk) {
        const start = new Date(viewedPeriod?.start || wk.start);
        const end = new Date(viewedPeriod?.end || wk.end);
        const options = { month: 'short', day: 'numeric', timeZone: 'America/Los_Angeles' };
        return {
          isOffWeek: !!wk.isOffWeek,
          weekDateRange: `${start.toLocaleDateString([], options)} – ${end.toLocaleDateString([], options)}`
        };
      }
    }

    // No week map (or this week is not in it): say so, never show invented dates.
    if (seasonsLoading || seasonDataLoading) return { isOffWeek: false, weekDateRange: '' };
    return { isOffWeek: false, weekDateRange: 'No schedule yet' };
  }, [leagueData, seasonWeeks, resolvedCurrentWeek, seasonsLoading, seasonDataLoading, viewedPeriod]);

  // Compute full season bounds (first week start to last week end)
  const seasonBounds = useMemo(() => {
    if (!seasonWeeks || seasonWeeks.length === 0) return { start: null, end: null };
    const sorted = [...seasonWeeks].sort((a, b) => a.week - b.week);
    const s = parseDateStr(sorted[0].start);
    s.setHours(0, 0, 0, 0);
    const e = parseDateStr(sorted[sorted.length - 1].end);
    e.setHours(23, 59, 59, 999);
    return {
      start: s,
      end: e
    };
  }, [seasonWeeks]);

  // Sync selectedMatchupDate to simulation date (clamped to season bounds) when simulation/league changes
  useEffect(() => {
    if (!seasonWeeks || seasonWeeks.length === 0) return;
    const simDate = getSimulatedDate();
    const simDateStr = getLocalDateStr(simDate);

    const seasonId = leagueData?.season_id ? String(leagueData.season_id) : '';
    const hasSimDateChanged = simDateStr !== lastSimDateStrRef.current;
    const hasLeagueChanged = activeLeagueId !== lastLeagueIdRef.current;
    const hasSeasonChanged = seasonId !== lastSeasonIdRef.current;

    if (hasSimDateChanged || hasLeagueChanged || hasSeasonChanged || !selectedMatchupDate) {
      lastSimDateStrRef.current = simDateStr;
      lastLeagueIdRef.current = activeLeagueId;
      lastSeasonIdRef.current = seasonId;
      lastWeekRef.current = resolvedCurrentWeek;

      let targetDate = simDate;
      if (seasonBounds.start && targetDate < seasonBounds.start) targetDate = seasonBounds.start;
      if (seasonBounds.end && targetDate > seasonBounds.end) targetDate = seasonBounds.end;

      setSelectedMatchupDate(targetDate);
    } else {
      lastWeekRef.current = resolvedCurrentWeek;
    }
  }, [activeLeagueId, leagueData, getSimulatedDate, seasonWeeks, seasonBounds,
      selectedMatchupDate, resolvedCurrentWeek]);

  // Daily lineups scoring state
  const [homeLineupsState, setHomeLineupsState] = useState({});
  const [awayLineupsState, setAwayLineupsState] = useState({});
  // Daily lineups scoring state
  const [homeScoreCalc, setHomeScoreCalc] = useState(0.0);
  const [awayScoreCalc, setAwayScoreCalc] = useState(0.0);

  // Extract factual team details from Firestore loaded lists (memoized for reference stability)
  const myTeam = useMemo(() => {
    return teams.find(t => t.ownerId === currentUser?.uid) || { teamName: "My Team" };
  }, [teams, currentUser?.uid]);

  const myTeamMatchup = useMemo(() => {
    if (!myTeam) return null;
    return weeklyMatchups.find(m => m.homeTeamId === myTeam.id || m.awayTeamId === myTeam.id) || null;
  }, [weeklyMatchups, myTeam]);

  const isHome = myTeam && myTeamMatchup && myTeam.id === myTeamMatchup.homeTeamId;

  const oppTeamId = myTeamMatchup ? (isHome ? myTeamMatchup.awayTeamId : myTeamMatchup.homeTeamId) : null;
  // Only the opponent named by my matchup doc. With no matchup there is no
  // opponent: never stand in another team (bye, eliminated, between weeks).
  const resolvedOppTeam = useMemo(() => {
    if (!oppTeamId) return null;
    return teams.find(t => t.id === oppTeamId) || null;
  }, [teams, oppTeamId]);

  // Opponent of the completed matchup shown in the result modal (last week's,
  // which is not necessarily this week's opponent).
  const completedOppTeam = useMemo(() => {
    if (!completedMatchup || !myTeam?.id) return null;
    const id = completedMatchup.homeTeamId === myTeam.id ? completedMatchup.awayTeamId : completedMatchup.homeTeamId;
    return teams.find(t => t.id === id) || null;
  }, [completedMatchup, myTeam, teams]);

  // In this screen "home" is the signed-in manager's team and "away" the opponent (the lineups are read that way),
  // whatever the matchup doc's home/away. Before 2026-12-04 this swapped them again for an away team.
  const myScoreCalc = homeScoreCalc;
  const oppScoreCalc = awayScoreCalc;



  useEffect(() => {
    if (!activeLeagueId) return;
    setLoading(true);
    
    // 1. Listen to league document details in real-time
    const docRef = doc(db, 'fantasy_leagues', activeLeagueId);
    const unsubscribe = onSnapshot(docRef, (snap) => {
      if (snap.exists()) {
        setLeagueData(snap.data());
      }
      setLeagueErrorFor(null);
    }, err => {
      console.error("Error loading league status:", err);
      setLeagueErrorFor(activeLeagueId);
    });

    // 2. Fetch league teams list to show factual team names in background
    const tRef = collection(db, `fantasy_leagues/${activeLeagueId}/teams`);
    getDocs(tRef).then((snap) => {
      setTeams(snap.docs.map(d => ({ id: d.id, ...d.data() })));
      setTeamsErrorFor(null);
      setLoading(false);
    }).catch(err => {
      console.error("Error loading teams list:", err);
      setTeamsErrorFor(activeLeagueId);
      setLoading(false);
    });

    return () => unsubscribe();
  }, [activeLeagueId]);

  // While a league fills, the league listener sees each join (members), but the teams list above is read once.
  // Re-read the teams when the member count changes after the first load, so the Draft home's list stays current.
  const liveMemberCount = leagueMemberIds(leagueData).length;
  const lastMemberCountRef = useRef(null);
  useEffect(() => {
    if (!activeLeagueId || !liveMemberCount) return undefined;
    const key = `${activeLeagueId}|${liveMemberCount}`;
    const previous = lastMemberCountRef.current;
    lastMemberCountRef.current = key;
    if (previous === null || !previous.startsWith(`${activeLeagueId}|`)) return undefined; // first load: the effect above reads
    let cancelled = false;
    getDocs(collection(db, `fantasy_leagues/${activeLeagueId}/teams`))
      .then(snap => { if (!cancelled) setTeams(snap.docs.map(d => ({ id: d.id, ...d.data() }))); })
      .catch(err => console.error("Error refreshing teams list:", err));
    return () => { cancelled = true; };
  }, [activeLeagueId, liveMemberCount]);

  // Identifies which matchup slice the screen is showing. The fetch below stamps
  // this once its writes land, so a mismatch means the displayed data is stale.
  const matchupDataKey = `${activeLeagueId || ''}|${selectedMatchupDate ? getLocalDateStr(selectedMatchupDate) : ''}|${resolvedCurrentWeek}`;
  const matchupsRefreshing = Boolean(leagueData) && loadedMatchupKey !== matchupDataKey;

  // Timing: Matchup opened → first scores on screen (services/perf.js). Recorded once per opening.
  const [readyTrace] = useState(() => timeTrace('matchup_ready'));
  const matchupShown = loadedMatchupKey !== null;
  useEffect(() => {
    if (matchupShown) readyTrace.stop({ league_id: activeLeagueId });
  }, [matchupShown, readyTrace, activeLeagueId]);

  // Fetch matchups and player stats when leagueData updates
  useEffect(() => {
    if (!activeLeagueId || !leagueData || seasonsLoading || seasonDataLoading) return;
    
    const loadMatchupData = async () => {
      try {
        const matchupsRef = collection(db, `fantasy_leagues/${activeLeagueId}/matchups`);

        // The viewed week's lineups plus the last one saved before it (all that lineupForDay needs), not every
        // lineup of the season. With no week map, the viewed day.
        const dayStr = selectedMatchupDate ? getLocalDateStr(selectedMatchupDate) : getLocalDateStr(getSimulatedDate());
        const rangeStart = matchupWeekBounds ? getLocalDateStr(matchupWeekBounds.start) : dayStr;
        const rangeEnd = matchupWeekBounds ? getLocalDateStr(matchupWeekBounds.end) : dayStr;
        const lineupsOf = (teamId) => (teamId
          ? withRetry(() => loadLineupsForRange(activeLeagueId, teamId, rangeStart, rangeEnd), { label: 'Lineups' })
          : Promise.resolve({}));

        const [matchupsSnap, homeLineups, awayLineups] = await Promise.all([
          getDocs(matchupsRef),
          lineupsOf(myTeam?.id),
          lineupsOf(oppTeamId),
        ]);
        setMatchupErrorKey(null);

        const allMatchups = matchupsSnap.docs.map(d => ({ id: d.id, ...d.data() }));
        // A multi-week playoff round is stored under its last week; roundWeeks
        // lists every week it covers.
        const filtered = allMatchups.filter(m => m.week === resolvedCurrentWeek ||
          (Array.isArray(m.roundWeeks) && m.roundWeeks.includes(resolvedCurrentWeek)));
        setWeeklyMatchups(filtered);
        setAllMatchupsFor({ leagueId: activeLeagueId, list: allMatchups });

        // The two teams' players: everyone on either roster or in these lineups (a dropped player still in a
        // lineup needs her position). Read once per season, then only new ids.
        if (playerDocsRef.current.seasonId !== seasonId) playerDocsRef.current = { seasonId, byId: {} };
        const cache = playerDocsRef.current.byId;
        const ids = [...teamPlayerIds(myTeam), ...teamPlayerIds(resolvedOppTeam),
          ...lineupPlayerIds(homeLineups), ...lineupPlayerIds(awayLineups)];
        await withRetry(() => loadPlayerDocs(seasonId, ids, cache), { label: 'Matchup players' });
        setPlayerDocs({ seasonId, byId: { ...cache } });
        // Positions for the score (the rest of each player only matters for display).
        const scorePlayers = {};
        Object.entries(cache).forEach(([id, raw]) => { if (raw) scorePlayers[id] = { pos: toSeasonPlayer(raw, id).pos }; });

        setHomeLineupsState(homeLineups);
        setAwayLineupsState(awayLineups);

        // Fetch points and calculate
        if (!myTeam?.id || !oppTeamId || !selectedMatchupDate || !matchupWeekBounds) return;
        const { fetchDailyPlayerPointsFromSnapshot } = await import('../services/statsEngine');
        const simDate = getSimulatedDate();
        const resolvedSeasonId = leagueData?.season_id 
          ? String(leagueData.season_id) 
          : (activeSeasonId ? String(activeSeasonId) : '5');

        const weekStart = matchupWeekBounds.start;
        const weekEnd = matchupWeekBounds.end;

        const { pointsMap, statsMap } = await fetchDailyPlayerPointsFromSnapshot(resolvedSeasonId, weekStart, weekEnd, simDate, leagueData?.scoringSettings, activeLeagueId);
        
        const dayDateStr = getLocalDateStr(selectedMatchupDate);
        setDailyPlayerStats(pointsMap[dayDateStr] || {});
        setDailyPlayerStatsBreakdown(statsMap[dayDateStr] || {});

        const dates = [];
        const current = new Date(weekStart.getTime());
        while (current <= weekEnd) {
          dates.push(getLocalDateStr(current));
          current.setDate(current.getDate() + 1);
        }

        // Same rule as settlement and Home's live score (services/matchupScore.js; test-live-scores.js).
        const scoreFor = (lineups, team) => teamScoreForDates({
          dates, lineups, team, playersMap: scorePlayers, pointsByDate: pointsMap, rosterSettings: leagueData?.rosterSettings,
        });
        setHomeScoreCalc(scoreFor(homeLineups, myTeam));
        setAwayScoreCalc(scoreFor(awayLineups, resolvedOppTeam));

      } catch (err) {
        console.error("Error loading matchup data / points:", err);
        setMatchupErrorKey(matchupDataKey);
      } finally {
        // Runs after the awaits above, so this is not a synchronous setState in
        // the effect body. In `finally` so a failed load still clears the
        // indicator instead of spinning forever.
        setLoadedMatchupKey(matchupDataKey);
      }
    };

    loadMatchupData();
  // myTeam (not myTeam?.id): the effect passes the whole object to
  // teamScoreForDates. It is a useMemo, not state, and nothing here writes it,
  // so tracking its identity cannot loop.
  // liveVersion: reload when the server updates today's points during games.
  }, [activeLeagueId, leagueData, activeSeasonId, seasonId, getSimulatedDate, selectedMatchupDate, resolvedCurrentWeek, myTeam, oppTeamId, matchupWeekBounds, resolvedOppTeam, seasonsLoading, seasonDataLoading, matchupDataKey, liveVersion]);

  // Matchup Result Popup trigger (Listens in real-time to the completed week's matchup)
  useEffect(() => {
    if (!currentUser || !activeLeagueId || !teams.length || !seasonWeeks.length || !resolvedCurrentWeek) return;

    // The week that just ended: the previous matchup period (stored under its last calendar week), else the
    // previous calendar week (leagues with no schedule).
    const idx = viewedPeriod ? periods.findIndex(p => p.lastWeek === viewedPeriod.lastWeek) : -1;
    const completedWeek = viewedPeriod ? (periods[idx - 1]?.lastWeek ?? 0) : resolvedCurrentWeek - 1;
    if (completedWeek >= 1) {
      const storageKey = `pwhl_matchup_popup_shown_week_${activeLeagueId}_${currentUser.uid}`;
      const lastShownWeek = localStorage.getItem(storageKey);

      if (lastShownWeek !== String(completedWeek)) {
        const completedWkInfo = seasonWeeks.find(w => w.week === completedWeek);
        const isCompletedWeekOffWeek = completedWkInfo ? !!completedWkInfo.isOffWeek : false;

        if (isCompletedWeekOffWeek) {
          // Completed week was a bye week: show modal directly without querying matchups
          setCompletedMatchup(null);
          setIsCompletedWeekBye(true);
          setShowResultModal(true);
          localStorage.setItem(storageKey, String(completedWeek));
        } else {
          // Standard matchup week: query and listen for matchup completion
          const matchupsRef = collection(db, `fantasy_leagues/${activeLeagueId}/matchups`);
          const q = query(matchupsRef, where('week', '==', completedWeek));
          
          const unsubscribeMatchup = onSnapshot(q, (snap) => {
            const matchups = snap.docs.map(d => ({ id: d.id, ...d.data() }));
            const myTeamObj = teams.find(t => t.ownerId === currentUser.uid);
            if (myTeamObj) {
              const myMatchup = matchups.find(m => m.homeTeamId === myTeamObj.id || m.awayTeamId === myTeamObj.id);
              if (myMatchup && myMatchup.status === 'completed') {
                setCompletedMatchup(myMatchup);
                setIsCompletedWeekBye(false);
                setShowResultModal(true);
                localStorage.setItem(storageKey, String(completedWeek));
                // Unsubscribe once we successfully show it
                unsubscribeMatchup();
              }
            }
          }, err => {
            console.error("Error listening to completed week matchup for popup:", err);
          });

          return () => unsubscribeMatchup();
        }
      }
    }
  }, [currentUser, activeLeagueId, teams, seasonWeeks, resolvedCurrentWeek, viewedPeriod, periods]);


  useEffect(() => {
    if (!leagueData || !leagueData.draftDate) return;

    const calculateTimeLeft = () => {
      const difference = new Date(leagueData.draftDate) - getSimulatedDate();
      if (difference <= 0) {
        setTimeLeft({ days: 0, hours: 0, minutes: 0, seconds: 0, totalMs: difference });
        return;
      }

      const days = Math.floor(difference / (1000 * 60 * 60 * 24));
      const hours = Math.floor((difference / (1000 * 60 * 60)) % 24);
      const minutes = Math.floor((difference / 1000 / 60) % 60);
      const seconds = Math.floor((difference / 1000) % 60);

      setTimeLeft({ days, hours, minutes, seconds, totalMs: difference });
    };

    calculateTimeLeft();
    const interval = setInterval(calculateTimeLeft, 1000);
    return () => clearInterval(interval);
  }, [leagueData, getSimulatedDate]);



  if (!activeLeagueId) {
    return <EmptyState icon={<Trophy className="w-8 h-8" />} title="Join or start a league" className="min-h-[60dvh]" />;
  }

  if (loading) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-8 w-32" />
        <Skeleton className="h-36 rounded-2xl" />
        <SkeletonRows count={6} />
      </div>
    );
  }

  // Load failures (MU-29). Stamped by league or matchup slice, so a stale stamp never shows.
  if (leagueErrorFor === activeLeagueId && !leagueData) {
    return <ErrorState title="Couldn't load league" />;
  }

  // Where the league is in its life (leagueStage.js): the status decides pre-draft vs drafted,
  // the season's week map decides preseason. "Now" is the simulated date.
  const stage = getLeagueStage(leagueData, { now: getSimulatedDate(), seasonWeeks });
  const memberCount = leagueMemberIds(leagueData).length;
  const isCommissioner = leagueData && currentUser && currentUser.uid === leagueData.ownerId;
  const hasDraftDate = leagueData && !!leagueData.draftDate;

  // No-matchup state (MU-01): eliminated, bye, or simply no matchup this week.
  const hasMatchup = Boolean(myTeamMatchup && resolvedOppTeam);
  const playoffState = leagueData?.playoffs;
  const isEliminated = Boolean(myTeam?.id && Array.isArray(playoffState?.alive) && !playoffState.alive.includes(myTeam.id));
  const isPlayoffBye = Boolean(myTeam?.id && Array.isArray(playoffState?.byes) && playoffState.byes.includes(myTeam.id));
  const othersPlayThisWeek = weeklyMatchups.length > 0;
  const noMatchupTitle = isEliminated
    ? 'Eliminated'
    : (isPlayoffBye || othersPlayThisWeek ? 'Bye week' : 'No matchup this week');

  // The header badge is today's live status; show it only when today is the day viewed.
  const isViewingToday = !selectedMatchupDate || getPSTDateStr(selectedMatchupDate) === todayStr;

  const buildStartingLineups = () => {
    if (!myTeam || !resolvedOppTeam || !selectedMatchupDate) return [];
    
    const dateStr = getLocalDateStr(selectedMatchupDate);
    const rosterSettings = leagueData?.rosterSettings || { bench: 4, forwards: { starters: 6 }, defense: { starters: 4 }, goalies: { starters: 1 } };
    const fLimit = rosterSettings.forwards?.starters ?? 6;
    const dLimit = rosterSettings.defense?.starters ?? 4;
    const gLimit = rosterSettings.goalies?.starters ?? 1;
    
    // Resolve home team lineup
    let homeActive = {};
    let homeBench = [];
    const homeDoc = lineupForDay(homeLineupsState, dateStr); // the day's lineup, else the last saved (as settlement)
    if (homeDoc) {
      const rawActive = homeDoc.activeLineup || {};
      const rawBench = homeDoc.bench || [];
      homeBench = [...rawBench];
      Object.entries(rawActive).forEach(([slot, pId]) => {
        if (!pId) return;
        const info = playersMap[pId];
        const pos = info?.pos || 'F';
        const isEligible = (slot.startsWith('F') && pos === 'F') ||
                           (slot.startsWith('D') && pos === 'D') ||
                           (slot.startsWith('G') && pos === 'G');
        if (isEligible) {
          homeActive[slot] = pId;
        } else {
          if (!homeBench.includes(pId)) {
            homeBench.push(pId);
          }
        }
      });
    } else {
      // Fallback
      const activeIds = (myTeam.activePlayers || []).map(String);
      let fc = 0, dc = 0, gc = 0;
      activeIds.forEach(pId => {
        const info = playersMap[pId] || {};
        const pos = info.pos || 'F';
        if (pos === 'F' && fc < fLimit) { fc++; homeActive[`F${fc}`] = pId; }
        else if (pos === 'D' && dc < dLimit) { dc++; homeActive[`D${dc}`] = pId; }
        else if (pos === 'G' && gc < gLimit) { gc++; homeActive[`G${gc}`] = pId; }
        else { homeBench.push(pId); }
      });
      (myTeam.benchPlayers || []).forEach(pId => homeBench.push(String(pId)));
    }

    // Resolve away team lineup
    let awayActive = {};
    let awayBench = [];
    const awayDoc = lineupForDay(awayLineupsState, dateStr); // the day's lineup, else the last saved (as settlement)
    if (awayDoc) {
      const rawActive = awayDoc.activeLineup || {};
      const rawBench = awayDoc.bench || [];
      awayBench = [...rawBench];
      Object.entries(rawActive).forEach(([slot, pId]) => {
        if (!pId) return;
        const info = playersMap[pId];
        const pos = info?.pos || 'F';
        const isEligible = (slot.startsWith('F') && pos === 'F') ||
                           (slot.startsWith('D') && pos === 'D') ||
                           (slot.startsWith('G') && pos === 'G');
        if (isEligible) {
          awayActive[slot] = pId;
        } else {
          if (!awayBench.includes(pId)) {
            awayBench.push(pId);
          }
        }
      });
    } else {
      // Fallback
      const activeIds = (resolvedOppTeam.activePlayers || []).map(String);
      let fc = 0, dc = 0, gc = 0;
      activeIds.forEach(pId => {
        const info = playersMap[pId] || {};
        const pos = info.pos || 'F';
        if (pos === 'F' && fc < fLimit) { fc++; awayActive[`F${fc}`] = pId; }
        else if (pos === 'D' && dc < dLimit) { dc++; awayActive[`D${dc}`] = pId; }
        else if (pos === 'G' && gc < gLimit) { gc++; awayActive[`G${gc}`] = pId; }
        else { awayBench.push(pId); }
      });
      (resolvedOppTeam.benchPlayers || []).forEach(pId => awayBench.push(String(pId)));
    }

    // A rostered player with no doc in this season's list still shows (safeguard):
    // defaults first, then whatever the player map has.
    const playerRow = (id, slotKey) => ({
      id, name: `Player ${id}`, pos: slotKey ? slotKey[0] : 'F', team: 'FA', teamCode: 'FA',
      ...playersMap[id],
    });

    // Align starting positions
    const slots = [];
    for (let i = 1; i <= fLimit; i++) slots.push({ label: "F", key: `F${i}`, pos: "F" });
    for (let i = 1; i <= dLimit; i++) slots.push({ label: "D", key: `D${i}`, pos: "D" });
    for (let i = 1; i <= gLimit; i++) slots.push({ label: "G", key: `G${i}`, pos: "G" });

    const baseLineups = slots.map(slot => {
      const myP = homeActive[slot.key];
      const oppP = awayActive[slot.key];
      return {
        slotLabel: slot.label,
        slotPos: slot.key,
        myPlayer: myP ? playerRow(myP, slot.key) : null,
        oppPlayer: oppP ? playerRow(oppP, slot.key) : null
      };
    });

    // Align bench rows
    const benchLineups = [];
    const maxBenchLen = Math.max(homeBench.length, awayBench.length);
    for (let i = 0; i < maxBenchLen; i++) {
      const myP = homeBench[i];
      const oppP = awayBench[i];
      benchLineups.push({
        slotLabel: "BN",
        slotPos: "BN",
        myPlayer: myP ? playerRow(myP) : null,
        oppPlayer: oppP ? playerRow(oppP) : null
      });
    }

    return [...baseLineups, ...benchLineups];
  };

  const comparisonLineups = buildStartingLineups();

  const handleCopyInvite = async () => {
    try {
      await navigator.clipboard.writeText(leagueData.inviteCode);
      toast('Copied');
    } catch (err) {
      console.error(err);
      toast("Couldn't copy. Copy the code by hand.", { tone: 'error' });
    }
  };

  // ── Draft lobby (details sheet) ──
  const isDraftActive = leagueData?.status === 'drafting';
  const isDraftCompleted = leagueData?.status === 'active';
  const isLobbyOpen = hasDraftDate && (timeLeft.totalMs <= 60 * 60 * 1000);
  const isTestAdmin = simulationState?.testModeActive && isCommissioner;
  const canEnterDraft = Boolean(isLobbyOpen || isDraftActive || isDraftCompleted || isTestAdmin);
  let enterDraftLabel = 'Go to draft';
  if (isDraftCompleted) enterDraftLabel = 'Draft results';
  else if (isDraftActive) enterDraftLabel = 'Go to draft';
  else if (isTestAdmin && !hasDraftDate) enterDraftLabel = 'Start draft';

  // Commissioner sets the draft time from the Draft home (same write as League → Tools "Set draft").
  // Errors go back to the form, which shows them inline.
  const handleSetDraft = async (when) => {
    const iso = await scheduleLeagueDraft(activeLeagueId, when);
    const label = new Date(iso).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    toast(`Draft set for ${label}`);
  };

  const handleEnterDraft = async () => {
    if (isTestAdmin && leagueData.status !== 'drafting' && leagueData.status !== 'active') {
      const simulatedNow = getSimulatedDate();
      const newDraftDate = new Date(simulatedNow.getTime() + 60000).toISOString();
      try {
        const leagueRef = doc(db, 'fantasy_leagues', activeLeagueId);
        await updateDoc(leagueRef, { draftDate: newDraftDate });
      } catch (err) {
        console.error("Failed to fast-start draft in simulation mode:", err);
        toast(userErrorMessage(err, "Couldn't start the draft."), { tone: 'error' });
      }
    }
    setIsDraftDetailsOpen(false);
    setCurrentTab('draft_room');
  };

  const draftOrderRows = (leagueData?.draftOrder || leagueMemberIds(leagueData)).map((uid, idx) => {
    const team = teams.find(t => t.ownerId === uid);
    return { id: uid, name: team ? team.teamName : `Team ${idx + 1}`, isCommissioner: uid === leagueData?.ownerId };
  });

  // ── Day picker: the days of the week viewed; chevrons jump to the start of the next/previous week ──
  const weekDays = [];
  if (matchupWeekBounds) {
    const cur = new Date(matchupWeekBounds.start.getTime());
    while (cur <= matchupWeekBounds.end) {
      const ds = getLocalDateStr(cur);
      weekDays.push({ date: ds, isToday: ds === todayStr });
      cur.setDate(cur.getDate() + 1);
    }
  }
  const weekStartDate = (weekNum) => {
    const wk = seasonWeeks.find(w => w.week === weekNum);
    return wk ? parseDateStr(getPSTDateStr(wk.start)) : null;
  };
  // Chevrons: the previous / next matchup period when one is viewed, else the previous / next calendar week.
  const periodIdx = viewedPeriod ? periods.findIndex(p => p.lastWeek === viewedPeriod.lastWeek) : -1;
  const prevWeekStart = viewedPeriod
    ? (periods[periodIdx - 1]?.startDay ? parseDateStr(periods[periodIdx - 1].startDay) : weekStartDate(viewedPeriod.weeks[0] - 1))
    : weekStartDate(resolvedCurrentWeek - 1);
  const nextWeekStart = viewedPeriod
    ? (periods[periodIdx + 1]?.startDay ? parseDateStr(periods[periodIdx + 1].startDay) : weekStartDate(viewedPeriod.lastWeek + 1))
    : weekStartDate(resolvedCurrentWeek + 1);

  // Retry re-runs the matchup load: a new Date of the same day changes the effect's
  // selectedMatchupDate dep without moving the day (the date-sync guards see no change).
  const retryMatchupLoad = () => setSelectedMatchupDate(d => (d ? new Date(d.getTime()) : d));

  // ── Lineup rows: game line, live tag, the stats the league scores, and the day's points ──
  const dayGameFor = (player) => {
    if (!player || !selectedMatchupDate) return null;
    const dateStr = getLocalDateStr(selectedMatchupDate);
    return pwhlGames.find(g => {
      if (!g.date_played && !g.date) return false;
      const gDateStr = (g.date_played || g.date || '').split('T')[0].split(' ')[0];
      if (gDateStr !== dateStr) return false;
      return (String(g.home_team) === String(player.team_id) || String(g.visiting_team) === String(player.team_id));
    }) || null;
  };
  const gameText = (player, game, withTime = true) => {
    if (!game) return 'No game';
    const isHome = String(game.home_team) === String(player.team_id);
    const oppCode = isHome ? (game.visiting_team_code || game.visiting_team) : (game.home_team_code || game.home_team);
    const timeStr = withTime ? formatTime(parseDateStr(game.GameDateISO8601 || game.date_time_played || game.date_played || game.date)) : '';
    return `${isHome ? 'vs' : '@'} ${oppCode}${timeStr ? ` ${timeStr}` : ''}`;
  };
  const lineupMeta = (p) => {
    const game = dayGameFor(p);
    const stats = scoringStatLine(p.pos || p.position, dailyPlayerStatsBreakdown[p.id], leagueData?.scoringSettings);
    // Live game: "LIVE · P2 12:34"; the stats go on the row's third line (lineupDetail), else the opponent follows.
    const tag = game ? liveGameTag(game, liveGames, getLocalDateStr(selectedMatchupDate)) : null;
    if (tag) return <LiveMeta compact tag={tag} fallback={stats ? '' : gameText(p, game, false)} />;
    return [gameText(p, game), stats].filter(Boolean).join(' · ');
  };
  const lineupDetail = (p) => {
    const game = dayGameFor(p);
    if (!game || !liveGameTag(game, liveGames, getLocalDateStr(selectedMatchupDate))) return undefined;
    return scoringStatLine(p.pos || p.position, dailyPlayerStatsBreakdown[p.id], leagueData?.scoringSettings) || undefined;
  };
  const lineupPoints = (p) => dailyPlayerStats[p.id] || 0.0;

  // ── Games of the day viewed (status rules unchanged; LiveBadge's four states) ──
  const gamesLoading = Boolean(selectedDayStr) && dayGamesState.day !== selectedDayStr;
  const dayGames = (() => {
    if (!selectedMatchupDate || pwhlGames.length === 0) return [];
    const dateStr = getLocalDateStr(selectedMatchupDate);
    const simPST = getPSTDateStr(getSimulatedDate());
    const teamCode = (id, code, name) => pwhlTeams[String(id)]?.code || code || name || id;
    return pwhlGames.filter(g => {
      if (!g.date_played && !g.date) return false;
      const gDateStr = (g.date_played || g.date || '').split('T')[0].split(' ')[0];
      return gDateStr === dateStr;
    }).map(game => {
      const gameDate = parseDateStr(game.GameDateISO8601 || game.date_time_played || game.date_played || game.date);
      const gamePST = getGameDatePSTStr(game.GameDateISO8601 || game.date_time_played || game.date_played || game.date);
      const isFutureOfSim = gamePST > simPST;
      // Today's games: live status, score, period and clock from live_state/current.
      const lg = liveGames && liveGames.date === dateStr ? liveGames.byId[String(game.game_id || game.id)] : null;
      const realStatus = String(lg?.status ?? game.status ?? '');
      const isLive = !isFutureOfSim && (realStatus === '2' || realStatus === '3');
      // A game is final when its status says so, or it is on a day before today.
      const isFinal = !isFutureOfSim && !isLive && (realStatus === '4' || gamePST < simPST);
      const state = isLive ? (realStatus === '3' ? 'unofficial' : 'live') : (isFinal ? 'final' : 'scheduled');
      return {
        id: game.id,
        row: game,
        state,
        period: lg?.period || game.period || '1',
        clock: lg?.clock ? String(lg.clock).replace(/^00:/, '') : '',
        time: formatTime(gameDate),
        homeGoals: lg?.homeGoals ?? game.home_goal_count ?? game.home_score ?? 0,
        awayGoals: lg?.visitorGoals ?? game.visiting_goal_count ?? game.visiting_score ?? 0,
        homeCode: teamCode(game.home_team, game.home_team_code, game.home_team_name),
        homeLogo: pwhlTeams[String(game.home_team)]?.logo || '',
        awayCode: teamCode(game.visiting_team, game.visiting_team_code, game.visiting_team_name),
        awayLogo: pwhlTeams[String(game.visiting_team)]?.logo || '',
      };
    });
  })();

  // The open tray's game: the card's state wins (a simulation hides a later game's result; a past day is final).
  const trayCard = trayGameId ? dayGames.find(g => String(g.id) === String(trayGameId)) || null : null;
  const trayGame = trayCard
    ? { ...gameView(trayCard.row, { live: liveGames, teamsById: pwhlTeams }), state: trayCard.state, started: trayCard.state !== 'scheduled' }
    : null;

  // ── No-matchup states ──
  const teamsFailed = teamsErrorFor === activeLeagueId;
  const matchupFailed = matchupErrorKey === matchupDataKey;
  // The league's first matchup period (its "Week 1"), else the stored currentWeek. A period's matchups are stored
  // under its last calendar week.
  const firstPeriod = periods.find(p => !p.playoff) || null;
  const firstLeagueWeek = Number(firstPeriod?.lastWeek ?? leagueData?.currentWeek ?? 1);
  // The day a calendar week's matchup starts: its period's first day when the week opens a period.
  const weekStartDay = (weekNum) => {
    const p = periodForWeek(periods, weekNum);
    if (p && p.weeks[0] === Number(weekNum) && p.startDay) return parseDateStr(p.startDay);
    const wk = seasonWeeks.find(w => Number(w.week) === Number(weekNum));
    return wk ? parseDateStr(getPSTDateStr(wk.start)) : null;
  };
  const leagueStartDate = firstPeriod?.startDay ? parseDateStr(firstPeriod.startDay) : weekStartDay(firstLeagueWeek);
  if (leagueStartDate) leagueStartDate.setHours(0, 0, 0, 0);
  const noGamesPlayed = !myTeam?.wins && !myTeam?.losses && !myTeam?.ties;
  // Leagues without schedule.regularSeasonWeeks: the old start-week check still marks preseason.
  const beforeSeason = Boolean(leagueStartDate && getSimulatedDate() < leagueStartDate && noGamesPlayed);
  const isPreseason = stage === 'preseason' || (stage === 'in_season' && beforeSeason && !hasMatchup);

  // My matchups across the league (same read as this week's). A playoff round starts at its first week.
  const leagueMatchups = allMatchupsFor.leagueId === activeLeagueId ? allMatchupsFor.list : [];
  const myMatchups = myTeam?.id
    ? leagueMatchups.filter(m => m.homeTeamId === myTeam.id || m.awayTeamId === myTeam.id)
    : [];
  const matchupStartWeek = (m) => (Array.isArray(m.roundWeeks) && m.roundWeeks.length ? Math.min(...m.roundWeeks) : m.week);
  const opponentOf = (m) => {
    if (!m || !myTeam?.id) return null;
    const id = m.homeTeamId === myTeam.id ? m.awayTeamId : m.homeTeamId;
    return teams.find(t => t.id === id) || null;
  };

  // Preseason preview: the week-1 opponent.
  const firstWeekOpp = opponentOf(myMatchups.find(m => Number(m.week) === firstLeagueWeek));

  // Off week / bye: my next matchup (date + opponent), else the next week with games.
  const nextMyMatchup = myMatchups
    .filter(m => matchupStartWeek(m) > resolvedCurrentWeek)
    .sort((a, b) => matchupStartWeek(a) - matchupStartWeek(b))[0];
  const nextPlayWeek = [...seasonWeeks]
    .filter(w => w.week > resolvedCurrentWeek && !w.isOffWeek)
    .sort((a, b) => a.week - b.week)[0];
  let nextMatchupLine = null;
  if (nextMyMatchup) {
    const day = weekStartDay(matchupStartWeek(nextMyMatchup));
    const opp = opponentOf(nextMyMatchup);
    nextMatchupLine = `Next matchup${day ? ` ${formatShortDate(day)}` : ''}${opp ? ` vs ${opp.teamName}` : ''}`;
  } else if (nextPlayWeek) {
    nextMatchupLine = `Next matchup ${formatShortDate(parseDateStr(getPSTDateStr(nextPlayWeek.start)))}`;
  }
  const nextMatchupAction = nextMatchupLine ? <p className="text-sm text-slate-500">{nextMatchupLine}</p> : null;

  // Season over: the champion and the score of the final.
  const championId = playoffState?.championTeamId;
  const championTeam = championId ? teams.find(t => t.id === championId) : null;
  const championFinal = championId
    ? leagueMatchups.find(m => m.isPlayoff && m.round === playoffState?.totalRounds && m.status === 'completed'
      && (m.homeTeamId === championId || m.awayTeamId === championId))
    : null;
  const championScore = championFinal
    ? (championFinal.homeTeamId === championId
      ? [championFinal.homeScore, championFinal.awayScore]
      : [championFinal.awayScore, championFinal.homeScore])
    : null;

  const cardClass = 'rounded-xl border border-[var(--border-primary)] bg-white';

  let topCard;
  if (teamsFailed) {
    topCard = <ErrorState title="Couldn't load teams" className={cardClass} />;
  } else if (matchupFailed) {
    topCard = <ErrorState title="Couldn't load matchup" onRetry={retryMatchupLoad} className={cardClass} />;
  } else if (isPreseason) {
    // Preview of week 1: 0.0 – 0.0 against the first opponent (no games yet, records 0-0-0).
    topCard = (
      <div className="flex flex-col gap-3">
        {firstWeekOpp ? (
          <Scoreboard myTeam={myTeam} oppTeam={firstWeekOpp} myScore={0} oppScore={0} onOpenTeam={t => setRosterTeamId(t.id)} />
        ) : (matchupsRefreshing && loadedMatchupKey === null) ? (
          <Skeleton className="h-36 rounded-2xl" />
        ) : null}
        <div className="flex flex-col md:flex-row gap-2">
          <Button variant="primary" onClick={() => setCurrentTab('roster')} className="w-full md:w-auto">Set lineup</Button>
          <Button variant="secondary" onClick={() => setCurrentTab('draft_recap')} className="w-full md:w-auto">Draft recap</Button>
        </div>
      </div>
    );
  } else if (isOffWeek) {
    topCard = (
      <EmptyState
        icon={<Moon className="w-8 h-8" />}
        title="Off week"
        action={nextMatchupAction}
        className={cardClass}
      />
    );
  } else if (hasMatchup) {
    topCard = <Scoreboard myTeam={myTeam} oppTeam={resolvedOppTeam} myScore={myScoreCalc} oppScore={oppScoreCalc} onOpenTeam={t => setRosterTeamId(t.id)} />;
  } else if (matchupsRefreshing && loadedMatchupKey === null) {
    topCard = <Skeleton className="h-36 rounded-2xl" />;
  } else {
    topCard = (
      <EmptyState
        icon={isEliminated ? <Trophy className="w-8 h-8" /> : <Moon className="w-8 h-8" />}
        title={noMatchupTitle}
        action={isEliminated ? null : nextMatchupAction}
        className={cardClass}
      />
    );
  }

  return (
    <div className="relative text-[var(--text-primary)]">
      <TeamRosterSheet
        leagueId={activeLeagueId}
        league={leagueData}
        team={teams.find(t => t.id === rosterTeamId) || null}
        myTeam={myTeam?.id ? myTeam : null}
        onClose={() => setRosterTeamId(null)}
      />
      {isPreDraftStage(stage) ? (
        <DraftHome
          stage={stage}
          inviteCode={leagueData?.inviteCode}
          onCopyInvite={handleCopyInvite}
          teams={teams}
          memberCount={memberCount}
          maxTeams={leagueData?.maxTeams || 0}
          commissionerId={leagueData?.ownerId}
          myUid={currentUser?.uid}
          isCommissioner={Boolean(isCommissioner)}
          now={getSimulatedDate()}
          draftDate={leagueData?.draftDate}
          draftOpen={timeLeft.totalMs <= 0}
          onSetDraft={handleSetDraft}
          onOpenDetails={() => setIsDraftDetailsOpen(true)}
          onGoToDraft={handleEnterDraft}
          onRankPlayers={() => setCurrentTab('players')}
          showTestLobby={Boolean(simulationState?.testModeActive)}
        />
      ) : (
        <>
          <header className="flex items-start justify-between gap-3 mb-4">
            <div className="min-w-0">
              {isPreseason ? (
                <h1 className="font-sports text-2xl font-bold text-[var(--text-primary)]">
                  Week {firstPeriod?.n ?? firstLeagueWeek}{leagueStartDate ? ` starts ${formatShortDate(leagueStartDate)}` : ''}
                </h1>
              ) : (
                <>
                  <h1 className="font-sports text-2xl font-bold text-[var(--text-primary)]">{viewedPeriod ? `Week ${viewedPeriod.n}` : (periods.length && isOffWeek ? 'PWHL break' : `Week ${resolvedCurrentWeek}`)}</h1>
                  <div className="mt-1 flex items-center gap-2 flex-wrap text-sm text-slate-500">
                    <span>{weekDateRange}</span>
                    {isViewingToday && <LiveBadge liveDay={liveDay} />}
                  </div>
                </>
              )}
            </div>
            <UpdatingIndicator show={matchupsRefreshing} className="mt-2 shrink-0" />
          </header>

          <div className="flex flex-col gap-4">
            {stage === 'complete' && (
              <CelebrationCard title="Champion" name={championTeam?.teamName}>
                {championScore && (
                  <p className="mt-2 font-sports text-2xl font-black tabular-nums">
                    {formatPoints(championScore[0])} – {formatPoints(championScore[1])}
                  </p>
                )}
                <Button variant="secondary" onClick={() => setCurrentTab('standings')} className="mt-4 w-full md:w-auto">
                  Final standings
                </Button>
              </CelebrationCard>
            )}

            {topCard}

            <div className={`${cardClass} p-2`}>
              <DayPicker
                days={weekDays}
                value={selectedDayStr}
                onChange={(ds) => setSelectedMatchupDate(parseDateStr(ds))}
                onPrevWeek={() => prevWeekStart && setSelectedMatchupDate(prevWeekStart)}
                onNextWeek={() => nextWeekStart && setSelectedMatchupDate(nextWeekStart)}
                canPrev={Boolean(prevWeekStart)}
                canNext={Boolean(nextWeekStart)}
                weekLabel={selectedMatchupDate ? formatShortDate(selectedMatchupDate) : ''}
              />
            </div>

            {hasMatchup && !isOffWeek && !teamsFailed && !matchupFailed && (
              <LineupCompare
                rows={comparisonLineups}
                myName={myTeam.teamName}
                oppName={resolvedOppTeam.teamName}
                pointsFor={lineupPoints}
                metaFor={lineupMeta}
                detailFor={lineupDetail}
                onOpenPlayer={setSelectedCardPlayer}
              />
            )}

            <GamesPanel
              dateLabel={selectedMatchupDate ? formatShortDate(selectedMatchupDate) : ''}
              games={dayGames}
              loading={gamesLoading}
              onOpenGame={(g) => setTrayGameId(g.id)}
            />
          </div>
        </>
      )}

      <DraftLobbySheet
        open={isDraftDetailsOpen && Boolean(leagueData)}
        onClose={() => setIsDraftDetailsOpen(false)}
        pickTimeSeconds={leagueData?.pickTimeSeconds || 60}
        draftDate={leagueData?.draftDate}
        now={getSimulatedDate()}
        showCountdown={hasDraftDate && timeLeft.totalMs > 0}
        order={draftOrderRows}
        canEnter={canEnterDraft}
        enterLabel={enterDraftLabel}
        onEnter={handleEnterDraft}
      />

      <GameSheet
        game={trayGame}
        nowMs={getSimulatedDate().getTime()}
        scoringSettings={leagueData?.scoringSettings}
        onClose={() => setTrayGameId(null)}
      />

      {selectedCardPlayer && (
        <PlayerCardModal player={selectedCardPlayer} onClose={() => setSelectedCardPlayer(null)} />
      )}

      <MatchupResultModal
        isOpen={showResultModal}
        onClose={() => setShowResultModal(false)}
        matchup={completedMatchup}
        myTeam={myTeam}
        oppTeam={completedOppTeam}
        weekNum={viewedPeriod ? (periods[periods.findIndex(p => p.lastWeek === viewedPeriod.lastWeek) - 1]?.n ?? resolvedCurrentWeek - 1) : resolvedCurrentWeek - 1}
        isByeWeek={isCompletedWeekBye}
      />
    </div>
  );
}
