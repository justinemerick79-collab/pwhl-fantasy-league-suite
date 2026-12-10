import { useState, useEffect, useRef, useMemo } from 'react';
import { Lock, Pencil, Users } from 'lucide-react';
import { db } from '../firebase.js';
import { doc, getDoc, collection, query, where, getDocs, orderBy, limit, onSnapshot } from 'firebase/firestore';
import { useAuth } from '../contexts/AuthContext';
import { useTimeTravel } from '../contexts/TimeTravelContext';
import { useData } from '../contexts/DataContext';
import { normalizePosition, resolveUniverseSeason } from '../services/pwhlService';
import { leaguePeriods, leagueWeekLabel } from '../services/leaguePeriods';
import { saveDailyLineup, getDailyLineup, lineupFromDayDoc, getLocalDateStr, getPSTDateStr } from '../services/leagueService';
import { dayPointsFromDoc } from '../services/dayPoints';
import { withRetry } from '../services/retry';
import { timeTrace } from '../services/perf';
import PlayerCardModal from './PlayerCardModal';
import { useLiveDay, useLiveGames } from '../hooks/useLiveStats';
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
import { EmptyState, ErrorState, Skeleton, SkeletonRows } from './ui/States';
import LineupSlotRow from './roster/LineupSlotRow';
import { SlotPill, BENCH_LABEL } from './roster/SlotPill';
import MoveSheet from './roster/MoveSheet';
import { gameLineText, gameTimeText } from './roster/rosterFormat';
import { scoringStatLine } from '../services/scoring';
import { liveGameTag } from '../services/pwhlSchedule';
import { LiveMeta } from './ui/LiveGameTag';
import { formatPoints, formatShortDate, formatTime } from './matchup/matchupFormat';
import { ownerFullName } from '../services/ownerName';
import { pwhlTeamLogo } from '../services/pwhlTeamLogo';

// Drag-and-drop is an extra for mouse users only; touch screens move players with the Move sheet.
// Read once: the pointer type of a device does not change while the app runs.
const FINE_POINTER = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
  && window.matchMedia('(pointer: fine)').matches;

const NO_WEEKS = [];
const NO_TEAMS = {};

// Safe parser: avoids UTC midnight shift when parsing "YYYY-MM-DD" strings
function parseDateStr(dateStr) {
  if (!dateStr) return new Date();
  if (dateStr.includes('T') || dateStr.includes(' ')) return new Date(dateStr);
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d, 12, 0, 0);
}

// When a game starts; the same fields, in the same order, as the save's lock check (leagueService.saveDailyLineup).
function gameStartOf(game) {
  return parseDateStr(String(game.GameDateISO8601 || game.date_time_played || game.date_played || game.date || ''));
}

// This day's PWHL games only: `date_played` is "YYYY-MM-DD", sometimes with a time after it.
function dayGamesQuery(dateStr) {
  return query(collection(db, 'pwhl_games'),
    where('date_played', '>=', dateStr), where('date_played', '<=', `${dateStr}`), limit(50));
}

function teamPlayerIds(team) {
  return (team?.players || []).map(p => String(typeof p === 'object' && p !== null ? (p.id || p.player_id || p) : p));
}

// Roster reads only what it shows (Phase 1 speed plan, 2026-12-04): the league, the team, the season's week map and
// PWHL teams, the documents of this team's players, the day's games and the day's lineup — about 25 documents. Before,
// it waited for the whole season (every player, projection and game: about 1,000 documents) on every visit.
// The day's points come from the daily_game_stats listener (useLiveDay), so a live update needs no reload.
// Position, PWHL team and name of a player from the day load's player docs (Roster's cache), or null.
function positionFromDocs(cache) {
  return (id) => {
    const d = cache[id];
    if (!d) return null;
    return {
      pos: normalizePosition(d.position),
      teamId: d.otherSeason ? '' : String(d.current_team_id || d.team_id || ''),
      name: d.name || `${d.first_name || ''} ${d.last_name || ''}`.trim() || id,
    };
  };
}

export default function Roster({ activeLeagueId }) {
  const { currentUser } = useAuth();
  const { activeSeasonId, activeSeasonReady, getSimulatedDate } = useTimeTravel();
  const { seasons } = useData();
  const toast = useToast();

  // The league and the manager's team, from live listeners (Phase 2 speed plan): with the local cache the first
  // snapshot comes from the device at once, and later changes (a trade, a waiver award, a rename) arrive by themselves.
  // Each is stamped with what it belongs to and the exposed values are derived, so another league's data never shows.
  const [leagueSnap, setLeagueSnap] = useState({ id: null, data: null, error: false });
  const [teamSnap, setTeamSnap] = useState({ key: null, team: null, error: false });
  const [editingTeam, setEditingTeam] = useState(false);
  const uid = currentUser?.uid || null;
  const teamKey = activeLeagueId && uid ? `${activeLeagueId}|${uid}` : null;
  const leagueData = leagueSnap.id === activeLeagueId ? leagueSnap.data : null;
  const loadingLeague = !!activeLeagueId && leagueSnap.id !== activeLeagueId;
  const leagueFailed = leagueSnap.id === activeLeagueId && leagueSnap.error;
  const myTeam = teamSnap.key === teamKey ? teamSnap.team : null;
  const loading = !!teamKey && teamSnap.key !== teamKey;
  const teamFailed = teamSnap.key === teamKey && teamSnap.error;

  // The league's season; the app's active season only when the league stores none, and never the '5' placeholder.
  const seasonId = leagueData?.season_id
    ? String(leagueData.season_id)
    : (activeSeasonReady && activeSeasonId ? String(activeSeasonId) : null);

  const [isUpdating, setIsUpdating] = useState(false);
  const [selectedCardPlayer, setSelectedCardPlayer] = useState(null);

  // Daily lineups states
  const [selectedDateStr, setSelectedDateStr] = useState(''); // "YYYY-MM-DD"
  // The viewed day's points document, live: its status (LiveBadge) and its points (rows).
  const liveDay = useLiveDay(selectedDateStr);
  // Today's PWHL games (live_state/current): a row whose game is live shows "LIVE · P2 12:34".
  const liveGames = useLiveGames();
  const lastSimDateStrRef = useRef('');
  const lastLeagueIdRef = useRef('');
  // league|today for which the preseason default day was already chosen (it is chosen once per today).
  const preseasonDefaultRef = useRef('');
  const [dailyLineup, setDailyLineup] = useState({ activeLineup: {}, bench: [] });
  // The season's week map and PWHL teams, stamped with the season they belong to.
  const [seasonRef, setSeasonRef] = useState({ seasonId: null, weeks: NO_WEEKS, teams: NO_TEAMS });
  // The last finished day load, stamped with league|team|day: { lineupKey, games, playerDocs }.
  // Set after the awaits, so "loading" is derived, not set in the effect.
  const [rosterData, setRosterData] = useState(null);
  // Player documents already read, by season, kept across day changes (a ref: read only inside the effect).
  const playerDocsRef = useRef({ seasonId: null, byId: {} });

  // Drag and drop states
  const [draggingPlayerId, setDraggingPlayerId] = useState(null);
  const [draggingSource, setDraggingSource] = useState(null); // { type: 'active', slot: 'F1' } or { type: 'bench', index: 0 }

  // Tap-to-move: the Move sheet's subject ({ playerId, source } or { emptySlot }) and the row being saved.
  const [moveFor, setMoveFor] = useState(null);
  const [movingId, setMovingId] = useState(null);

  // Day-load failures, stamped with what failed so a stamp from another league or day never shows (RO-23).
  const [lineupErrorKey, setLineupErrorKey] = useState(null);
  // Bumped by Retry to run the lineup load again.
  const [lineupReload, setLineupReload] = useState(0);

  // The league, live. State is set only in the listener's callbacks.
  useEffect(() => {
    if (!activeLeagueId) return undefined;
    return onSnapshot(
      doc(db, 'fantasy_leagues', activeLeagueId),
      (snap) => setLeagueSnap(prev => ({
        id: activeLeagueId,
        // A missing doc keeps the last data of this league (as before), never another league's.
        data: snap.exists() ? snap.data() : (prev.id === activeLeagueId ? prev.data : null),
        error: false,
      })),
      (err) => {
        console.error("Error listening to the league:", err);
        setLeagueSnap(prev => ({ id: activeLeagueId, data: prev.id === activeLeagueId ? prev.data : null, error: true }));
      }
    );
  }, [activeLeagueId]);

  // The manager's team in this league, live.
  useEffect(() => {
    if (!activeLeagueId || !uid) return undefined;
    const key = `${activeLeagueId}|${uid}`;
    return onSnapshot(
      query(collection(db, `fantasy_leagues/${activeLeagueId}/teams`), where('ownerId', '==', uid)),
      (snap) => setTeamSnap({ key, team: snap.empty ? null : { id: snap.docs[0].id, ...snap.docs[0].data() }, error: false }),
      (err) => {
        console.error("Error listening to the team:", err);
        setTeamSnap({ key, team: null, error: true });
      }
    );
  }, [activeLeagueId, uid]);

  // The season's week map and PWHL teams: once per season, not on every day change.
  useEffect(() => {
    if (!seasonId) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const teamsFor = (sId) => withRetry(() => getDocs(query(collection(db, 'pwhl_teams'),
          where('season_id', 'in', [sId, Number(sId)]))), { label: 'PWHL teams' });
        const [seasonSnap, teamsSnapFirst] = await Promise.all([
          withRetry(() => getDoc(doc(db, 'pwhl_seasons', seasonId)), { label: 'Season' }),
          teamsFor(seasonId),
        ]);
        let teamsSnap = teamsSnapFirst;
        // An upcoming season may have no teams yet: use the season the app falls back to (one rule, pwhlService).
        if (teamsSnap.empty) {
          const universe = resolveUniverseSeason(seasonId, seasons, false);
          if (universe.isFallback) teamsSnap = await teamsFor(universe.seasonId);
        }
        const teams = {};
        teamsSnap.docs.forEach(d => {
          const t = d.data();
          teams[String(t.id)] = { code: t.code || t.name || t.id, logo: pwhlTeamLogo(t) };
        });
        if (!cancelled) setSeasonRef({ seasonId, weeks: (seasonSnap.exists() && seasonSnap.data().weeks) || NO_WEEKS, teams });
      } catch (err) {
        console.error('Error loading the season week map:', err);
        if (!cancelled) setSeasonRef({ seasonId, weeks: NO_WEEKS, teams: NO_TEAMS });
      }
    })();
    return () => { cancelled = true; };
  }, [seasonId, seasons]);
  const seasonReady = !!seasonId && seasonRef.seasonId === seasonId;
  const seasonWeeks = seasonReady ? seasonRef.weeks : NO_WEEKS;
  const pwhlTeams = seasonReady ? seasonRef.teams : NO_TEAMS;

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

  // Preseason (drafted, first scheduled week not started): open on the first game day of that week instead of
  // today. Only while the selection is still the default "today", once per league and today.
  useEffect(() => {
    if (!leagueData || !seasonReady || !selectedDateStr) return;
    const simDate = getSimulatedDate();
    const simDateStr = getLocalDateStr(simDate);
    const defaultKey = `${activeLeagueId}|${simDateStr}`;
    if (selectedDateStr !== simDateStr || preseasonDefaultRef.current === defaultKey) return;
    preseasonDefaultRef.current = defaultKey;
    if (getLeagueStage(leagueData, { now: simDate, seasonWeeks }) !== 'preseason') return;
    const firstWeek = leagueData.schedule?.regularSeasonWeeks?.[0];
    const fw = seasonWeeks.find(w => Number(w.week) === Number(firstWeek));
    const startStr = getPSTDateStr(fw?.start);
    const endStr = getPSTDateStr(fw?.end) || startStr;
    if (!startStr) return;
    // The week's first game: one document, not the season's games.
    getDocs(query(collection(db, 'pwhl_games'),
      where('date_played', '>=', startStr), where('date_played', '<=', `${endStr}`), orderBy('date_played'), limit(1)))
      .then(snap => {
        const first = snap.empty ? '' : String(snap.docs[0].data().date_played || '').split('T')[0].split(' ')[0];
        const target = first || startStr;
        // Only if the manager has not picked another day meanwhile.
        setSelectedDateStr(cur => (cur === simDateStr ? target : cur));
      })
      .catch(err => console.warn('Could not find the first game day of week 1:', err));
  }, [leagueData, seasonReady, seasonWeeks, selectedDateStr, activeLeagueId, getSimulatedDate]);

  // The week of the selected day and its 7 days. Week boundaries come only from the season's week map (CLAUDE.md).
  const weekInfo = useMemo(() => {
    if (!leagueData || !selectedDateStr || !seasonReady) return { week: leagueData?.currentWeek || 1, days: [], missing: false };
    const targetDate = parseDateStr(selectedDateStr);
    targetDate.setHours(12, 0, 0, 0);
    let cw = leagueData.currentWeek || 1;
    const matchedWeek = seasonWeeks.find(w => {
      const s = parseDateStr(getPSTDateStr(w.start));
      s.setHours(0, 0, 0, 0);
      const e = parseDateStr(getPSTDateStr(w.end));
      e.setHours(23, 59, 59, 999);
      return targetDate >= s && targetDate <= e;
    });
    if (matchedWeek) cw = matchedWeek.week;
    const wk = seasonWeeks.find(w => w.week === cw);
    if (!wk) return { week: cw, days: [], missing: true };
    const weekStart = parseDateStr(String(wk.start).split('T')[0]);
    weekStart.setHours(12, 0, 0, 0);
    const days = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(weekStart);
      d.setDate(weekStart.getDate() + i);
      days.push({ date: d, dateStr: getLocalDateStr(d), label: d.toLocaleDateString('en-US', { weekday: 'short', day: 'numeric' }) });
    }
    return { week: cw, days, missing: false };
  }, [leagueData, selectedDateStr, seasonReady, seasonWeeks]);
  const resolvedCurrentWeek = weekInfo.week;
  const weekDates = weekInfo.days;
  const scheduleMissing = weekInfo.missing;

  // The listeners deliver a new league / team object on every write (and first from the cache, then from the
  // server). The day load must re-run only when what it reads changes, so it keys on these strings and reads the
  // latest objects from refs (updated in an effect, never during render).
  const leagueDayKey = leagueData ? `${leagueData.season_id ?? ''}|${JSON.stringify(leagueData.rosterSettings || {})}` : '';
  const teamDayKey = myTeam
    ? [myTeam.id, teamPlayerIds(myTeam).join(','), (myTeam.activePlayers || []).join(','), (myTeam.benchPlayers || []).join(',')].join('|')
    : '';
  const latestRef = useRef({ league: null, team: null });
  useEffect(() => {
    latestRef.current = { league: leagueData, team: myTeam };
  }, [leagueData, myTeam]);

  // The day's load: this team's player documents (cached across days), the day's games, then the lineup.
  useEffect(() => {
    const { league: leagueData, team: myTeam } = latestRef.current;
    if (!activeLeagueId || !leagueData || !myTeam || !seasonId || !selectedDateStr) return;

    let cancelled = false;
    const lineupKey = `${activeLeagueId}|${myTeam.id}|${selectedDateStr}`;

    async function loadDay() {
      try {
        if (playerDocsRef.current.seasonId !== seasonId) playerDocsRef.current = { seasonId, byId: {} };
        const cache = playerDocsRef.current.byId;

        // A player on this fantasy roster must never vanish, even with no doc in this season (the server keeps one,
        // but the screen must not depend on it): use her doc from any season, marked so she shows team FA.
        const ensurePlayers = async (ids) => {
          const missing = ids.filter(id => !(id in cache));
          await Promise.all(missing.map(async (id) => {
            const snap = await getDoc(doc(db, 'pwhl_players', `${seasonId}_${id}`));
            cache[id] = snap.exists() ? snap.data() : null;
          }));
          const none = missing.filter(id => cache[id] === null);
          for (let i = 0; i < none.length; i += 30) {
            const snap = await getDocs(query(collection(db, 'pwhl_players'), where('player_id', 'in', none.slice(i, i + 30))));
            snap.forEach(d => { const x = d.data(); cache[String(x.player_id)] = { ...x, otherSeason: true }; });
          }
        };

        const ownedIds = teamPlayerIds(myTeam);
        const [, gamesSnap] = await Promise.all([
          withRetry(() => ensurePlayers(ownedIds), { label: 'Roster players' }),
          withRetry(() => getDocs(dayGamesQuery(selectedDateStr)), { label: 'Day games' }),
        ]);

        const positionOf = positionFromDocs(cache);
        const lineup = await withRetry(() => getDailyLineup(activeLeagueId, myTeam.id, selectedDateStr,
          { team: myTeam, league: leagueData, positionOf }), { label: 'Lineup' });

        const playerDocs = {};
        ownedIds.forEach(id => { playerDocs[id] = cache[id] || null; });

        if (cancelled) return;
        setRosterData({ lineupKey, games: gamesSnap.docs.map(d => ({ id: d.id, ...d.data() })), playerDocs });
        setDailyLineup({ activeLineup: lineup.activeLineup, bench: lineup.bench });
        setLineupErrorKey(null);
      } catch (err) {
        console.error("Error loading the roster day:", err);
        if (!cancelled) {
          setLineupErrorKey(lineupKey);
          // Stamp in the catch too, so a failed load does not leave the screen loading forever.
          setRosterData(prev => (prev?.lineupKey === lineupKey ? prev : { lineupKey, games: [], playerDocs: {} }));
        }
      }
    }

    loadDay();
    return () => { cancelled = true; };
  // leagueDayKey / teamDayKey stand for the league and team objects (read from latestRef above).
  }, [activeLeagueId, leagueDayKey, teamDayKey, seasonId, selectedDateStr, lineupReload]);

  const simDate = getSimulatedDate();
  const simDateStr = getLocalDateStr(simDate);
  const lineupKey = `${activeLeagueId}|${myTeam?.id || ''}|${selectedDateStr}`;
  const dayData = rosterData?.lineupKey === lineupKey ? rosterData : null;

  // The viewed day's saved lineup, live: a move made on another device shows here without a reload (Phase 2).
  // It starts once the day load has finished (that load also covers a day with no doc: the last saved lineup or the
  // default). The doc is cleaned against the team with the player docs the day load read. While this screen's own
  // save is in flight its optimistic lineup wins; the server's write then arrives with the same lineup.
  const isUpdatingRef = useRef(false);
  useEffect(() => { isUpdatingRef.current = isUpdating; }, [isUpdating]);
  const dayLoaded = !!dayData;
  const myTeamId = myTeam?.id || null;
  useEffect(() => {
    if (!dayLoaded || !activeLeagueId || !myTeamId || !selectedDateStr) return undefined;
    const ref = doc(db, `fantasy_leagues/${activeLeagueId}/teams/${myTeamId}/daily_lineups`, selectedDateStr);
    return onSnapshot(ref, (snap) => {
      if (!snap.exists() || isUpdatingRef.current) return;
      const { league, team } = latestRef.current;
      if (!league || !team) return;
      const next = lineupFromDayDoc(snap.data(), { team, league, positionOf: positionFromDocs(playerDocsRef.current.byId) });
      setDailyLineup(prev => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    }, (err) => console.warn('Lineup listener stopped:', err));
  }, [dayLoaded, activeLeagueId, myTeamId, selectedDateStr]);
  const pwhlGamesToday = dayData?.games || [];

  // Timing: Roster opened → first rows on screen (services/perf.js). Recorded once per opening.
  const [readyTrace] = useState(() => timeTrace('roster_ready'));
  const hasDayData = !!dayData;
  useEffect(() => {
    if (hasDayData) readyTrace.stop({ league_id: activeLeagueId });
  }, [hasDayData, readyTrace, activeLeagueId]);

  // Points and stat lines of the viewed day, live from its document. A day after "today" shows none: in a
  // simulation the document of a later day already exists, and showing it would tell the future.
  const shownDayDoc = selectedDateStr && selectedDateStr <= simDateStr ? (liveDay?.doc || null) : null;
  const { pointsMap: dailyPointsMap, statsMap: dailyStatsMap } = useMemo(
    () => dayPointsFromDoc(shownDayDoc, activeLeagueId),
    [shownDayDoc, activeLeagueId]
  );

  const scoringSettings = leagueData?.scoringSettings;
  // One row model per player on the team.
  const playersMap = useMemo(() => {
    const map = {};
    if (!dayData) return map;
    Object.entries(dayData.playerDocs).forEach(([id, p]) => {
      const raw = p || {};
      const inSeason = p && !p.otherSeason;
      const normPos = normalizePosition(raw.position) || 'F';
      const actualTeamId = inSeason ? String(raw.current_team_id || raw.team_id || '') : '';
      const game = actualTeamId ? dayData.games.find(g => String(g.home_team) === actualTeamId || String(g.visiting_team) === actualTeamId) : null;
      const statsObj = dailyStatsMap[id];
      const teamCode = actualTeamId ? (pwhlTeams[actualTeamId]?.code || raw.team_name || 'FA') : 'FA';
      map[id] = {
        ...raw,
        id,
        name: raw.name || `${raw.first_name || ''} ${raw.last_name || ''}`.trim() || `Player ${id}`,
        pos: normPos,
        jersey_number: raw.tp_jersey_number || raw.jersey_number || '',
        player_image: raw.player_image || '',
        teamId: actualTeamId,
        teamCode,
        teamLogo: actualTeamId ? pwhlTeams[actualTeamId]?.logo : undefined,
        team: teamCode,
        rating: raw.rating || (normPos === 'G' ? 85 : (normPos === 'D' ? 82 : 84)),
        // Second line of the row: the game before it starts, the stat line once there are stats.
        gameText: game ? gameLineText(game, actualTeamId, pwhlTeams) : '',
        // Only the stats the league scores (services/scoring.js#scoringStatLine).
        statLine: game && statsObj ? (scoringStatLine(normPos, statsObj, scoringSettings) || '—') : '',
        liveTag: liveGameTag(game, liveGames, selectedDateStr),
        points: dailyPointsMap[id] || 0.0,
        raw,
      };
    });
    return map;
  }, [dayData, pwhlTeams, dailyPointsMap, dailyStatsMap, scoringSettings, liveGames, selectedDateStr]);

  if (!activeLeagueId) {
    return <EmptyState icon={<Users className="w-8 h-8" />} title="Join or start a league" className="min-h-[60dvh]" />;
  }

  if (loading || loadingLeague) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-24 rounded-xl" />
        <SkeletonRows count={8} />
      </div>
    );
  }

  if (leagueFailed && !leagueData) {
    return <ErrorState title="Couldn't load league" />;
  }

  if (!myTeam) {
    if (teamFailed) {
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

  // First load for this team/day: no rows to show yet.
  const lineupFirstLoad = !!leagueData && !!selectedDateStr && !dayData;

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
      return simDate >= gameStartOf(game);
    }
    return false;
  };

  // Saves a lineup on the server (saveLineup callable). The screen changes at once (optimistic) and goes back
  // if the save fails.
  const saveLineup = async (newActiveLineup, newBench, failMessage) => {
    const previous = dailyLineup;
    setDailyLineup({ activeLineup: newActiveLineup, bench: newBench });
    setIsUpdating(true);
    const saveTrace = timeTrace('lineup_save');
    try {
      await saveDailyLineup(activeLeagueId, myTeam.id, selectedDateStr, newActiveLineup, newBench);
      saveTrace.stop({ result: 'saved' });
      return true;
    } catch (err) {
      saveTrace.stop({ result: 'failed' });
      console.error(failMessage, err);
      setDailyLineup(previous);
      toast(userErrorMessage(err, 'Lineup not saved. Try again.'), { tone: 'error' });
      return false;
    } finally {
      setIsUpdating(false);
    }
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

    return saveLineup(newActiveLineup, newBench, 'Error swapping player:');
  };

  const handleMoveToBench = async (playerId, slotKey) => {
    if (isReadOnly || isUpdating) return;
    const p = playersMap[playerId];
    if (!p || isPlayerLocked(p)) return;

    const newActiveLineup = { ...dailyLineup.activeLineup };
    newActiveLineup[slotKey] = null;
    const newBench = [...dailyLineup.bench, playerId];

    return saveLineup(newActiveLineup, newBench, 'Error moving player to bench:');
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

    return saveLineup(newActiveLineup, newBench, 'Failed to save daily lineup:');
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

  const detailFor = (p) => (p.liveTag && p.statLine && p.statLine !== '—' ? p.statLine : undefined);
  // Second line: the stat line once there are stats; before that the game ("vs BOS 7:00 PM"). A live game leads.
  const metaFor = (p) => {
    // Live game: "LIVE · P2 12:34"; the stats go on the row's third line (detailFor), else the opponent follows.
    if (p.liveTag) return <LiveMeta tag={p.liveTag} fallback={detailFor(p) ? '' : p.gameText.replace(/ \d.*$/, '')} />;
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
                  detail={p ? detailFor(p) : undefined}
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
                    detail={detailFor(p)}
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
      </header>

      {editingTeam && myTeam && (
        <EditTeamSheet
          leagueId={activeLeagueId}
          team={myTeam}
          onClose={() => setEditingTeam(false)}
          onSaved={(changes) => setTeamSnap(prev => (prev.team ? { ...prev, team: { ...prev.team, ...changes } } : prev))}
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
            weekLabel={leagueWeekLabel(leaguePeriods(leagueData, seasonWeeks), resolvedCurrentWeek)}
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
