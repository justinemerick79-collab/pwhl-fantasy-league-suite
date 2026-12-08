import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { MonitorSmartphone, Star } from 'lucide-react';
import { db } from '../firebase.js';
import { 
  doc, 
  getDoc, 
  getDocs, 
  collection, 
  query, 
  where, 
  onSnapshot,
  updateDoc
} from 'firebase/firestore';
import { useAuth } from '../contexts/AuthContext';
import { useMaskedTeams } from '../hooks/useHiddenTeams';
import { useTimeTravel } from '../contexts/TimeTravelContext';
import { useData } from '../contexts/DataContext';
import { useConfirm, useToast } from '../contexts/FeedbackContext';
import { userErrorMessage } from '../services/userErrors';
import { initializeDraft, startDueDraft, submitDraftPick, toggleAutoDraftStatus } from '../services/leagueService';
import { fetchDraftEligiblePlayers } from '../services/pwhlService';
import PlayerCardModal from './PlayerCardModal';
import { Button } from './ui/Button';
import { SearchField, SegmentedControl } from './ui/Form';
import { PlayerRow } from './ui/PlayerRow';
import { TeamAvatar } from './ui/TeamAvatar';
import { EmptyState, ErrorState, Skeleton, SkeletonRows } from './ui/States';
import { inputClass } from './ui/styles';
import OnTheClockBanner from './draft/OnTheClockBanner';
import RosterNeeds from './draft/RosterNeeds';
import DraftOrderList from './draft/DraftOrderList';
import PickList from './draft/PickList';
import QueueList from './draft/QueueList';
import PickStrip from './draft/PickStrip';
import { useDraftPresence } from '../hooks/useDraftPresence';
import { useDraftQueue } from '../hooks/useDraftQueue';
import { getTopAvailablePlayer, rosterRules } from '../services/draftChoice';
import { ownerFullName } from '../services/ownerName';
import {
  draftBlockReason,
  draftEligibility,
  formatDraftTime,
  picksUntilTurn,
  rosterNeeds,
  useIsWide,
} from './draft/draftRules';
import { projectedPoints } from '../services/scoring';
import { leagueValues } from '../services/leagueValue.js';
import { leagueMemberIds } from '../services/leagueStatus.js';
import { pwhlTeamLogo } from '../services/pwhlTeamLogo';

// Players shown before "Show more", and picks shown before "Show all".
const PAGE_SIZE = 50;
const PICKS_SHOWN = 20;
const NO_PICKS = []; // a stable empty list, so the memoised pick strip does not re-render when the room does

// Scoring settings when a league has none (same defaults as leagueService.js).
const DEFAULT_SCORING = {
  skaters: { goals: 2, assists: 1, plusMinus: 0.5, ppp: 0.5, shp: 0.5, sog: 0.1, hits: 0.1, blocks: 0.5, defensePoints: 0.5 },
  goalies: { wins: 4, otl: 1, ga: -2, saves: 0.2, shutouts: 3 }
};

// Fantasy points from a stat line under the league's scoring.
function statLinePoints(pos, activeStats, leagueScoring) {
  let fpts = 0;
  if (pos === 'G') {
    const matrix = leagueScoring.goalies || DEFAULT_SCORING.goalies;
    fpts += (activeStats.wins || 0) * (matrix.wins || 0);
    fpts += (activeStats.overtimeLosses || activeStats.otl || 0) * (matrix.otl || 0);
    fpts += (activeStats.goalsAgainst || activeStats.ga || 0) * (matrix.ga || 0);
    fpts += (activeStats.shotsSaved || activeStats.saves || 0) * (matrix.saves || 0);
    fpts += (activeStats.shutouts || 0) * (matrix.shutouts || 0);
  } else {
    const matrix = leagueScoring.skaters || DEFAULT_SCORING.skaters;
    fpts += (activeStats.goals || 0) * (matrix.goals || 0);
    fpts += (activeStats.assists || 0) * (matrix.assists || 0);
    fpts += (activeStats.plusMinus || 0) * (matrix.plusMinus || 0);
    fpts += (activeStats.powerPlayPoints || activeStats.ppp || 0) * (matrix.ppp || 0);
    fpts += (activeStats.shortHandedPoints || activeStats.shp || 0) * (matrix.shp || 0);
    fpts += (activeStats.shotsOnGoal || activeStats.shots || 0) * (matrix.sog || 0);
    fpts += (activeStats.hits || 0) * (matrix.hits || 0);
    fpts += (activeStats.blockedShots || activeStats.blocks || 0) * (matrix.blocks || 0);
    // Defense bonus: extra points per point scored by defensemen
    if (pos === 'D' || pos === 'Defense') {
      fpts += ((activeStats.goals || 0) + (activeStats.assists || 0)) * (matrix.defensePoints || 0);
    }
  }
  return Math.round(fpts * 100) / 100;
}

export default function DraftRoom({ activeLeagueId, setCurrentTab }) {
  const { currentUser } = useAuth();
  const { activeSeasonId, getSimulatedDate, simulationState } = useTimeTravel();
  const { seasons, seasonsLoading } = useData();
  const toast = useToast();
  const confirm = useConfirm();
  const isWide = useIsWide();

  const [leagueData, setLeagueData] = useState(null);
  const [loadedTeams, setTeams] = useState([]);
  const teams = useMaskedTeams(activeLeagueId, loadedTeams); // teams this member hid show as "Team N"
  const [draftState, setDraftState] = useState(null);
  const [loading, setLoading] = useState(true);
  // A failed league/draft read stops the loading screen and shows a retry (DR-06).
  const [loadError, setLoadError] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);

  // PWHL Player Universe
  const [allPlayers, setAllPlayers] = useState([]);
  const [pwhlTeams, setPwhlTeams] = useState({});
  const [playersLoading, setPlayersLoading] = useState(true);

  // Search & Filter States
  const [searchQuery, setSearchQuery] = useState('');
  const [posFilter, setPosFilter] = useState('ALL'); // 'ALL' | 'F' | 'D' | 'G'

  // Stat view toggle & player card modal
  const [statViewMode, setStatViewMode] = useState('projections');
  const [selectedCardPlayer, setSelectedCardPlayer] = useState(null);
  const [prevSeasonId, setPrevSeasonId] = useState(null);

  // Views. Phones: one of Players · Order · Roster · Picks. From 768 px the player list is always
  // shown and `sideView` picks the right-hand column (Order · Roster · Picks).
  const [view, setView] = useState('players');
  const [sideView, setSideView] = useState('queue');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [showAllPicks, setShowAllPicks] = useState(false);
  const [selectedRosterUserId, setSelectedRosterUserId] = useState(null);
  const [selectedRecapTab, setSelectedRecapTab] = useState('round'); // 'round' | 'team'

  // The pick clock and the lobby countdown are drawn by OnTheClockBanner, which owns the per-second tick, so the
  // room does not redraw every second (2026-12-04).
  const [isSubmitting, setIsSubmitting] = useState(false);
  // An auto-pick switch change in flight: further taps are ignored until it is saved (taps queued on a busy phone
  // used to send the change several times).
  const [autoDraftSaving, setAutoDraftSaving] = useState(false);
  const autoDraftSavingRef = useRef(false);

  // Refs to hold current state to prevent stale closures inside timer loop.
  // Assigned in an effect rather than during render: writing to a ref while
  // rendering is impure (react-hooks/refs). The timer callbacks read these
  // asynchronously, always after commit, so effect timing is equivalent here.
  const draftStateRef = useRef(null);
  const allPlayersRef = useRef([]);
  const leagueDataRef = useRef(null);
  const isSubmittingRef = useRef(false);
  const pwhlTeamsRef = useRef({});
  // Display only: the player id of this manager's own pick in flight, and the picks already seen,
  // so a new pick for this manager that she did not make is announced as an auto-pick.
  const manualPickIdRef = useRef(null);
  const seenPicksRef = useRef(null);

  useEffect(() => {
    draftStateRef.current = draftState;
    allPlayersRef.current = allPlayers;
    leagueDataRef.current = leagueData;
    isSubmittingRef.current = isSubmitting;
    pwhlTeamsRef.current = pwhlTeams;
  }, [draftState, allPlayers, leagueData, isSubmitting, pwhlTeams]);


  // "Auto-picked {name} for you": a new pick for this manager that is not her own manual pick
  // (timer ran out, auto-pick on, or a commissioner force pick). Reads only data already loaded.
  useEffect(() => {
    const list = draftState?.picks;
    if (!list) return;
    const prev = seenPicksRef.current;
    seenPicksRef.current = { leagueId: activeLeagueId, count: list.length };
    if (!prev || prev.leagueId !== activeLeagueId || list.length <= prev.count) return;
    list.slice(prev.count).forEach(pick => {
      if (pick.userId !== currentUser?.uid) return;
      if (pick.playerId === manualPickIdRef.current) return;
      const p = allPlayersRef.current.find(x => x.id === pick.playerId);
      toast(`Auto-picked ${p?.name || `Player ${pick.playerId}`} for you`, { tone: 'info' });
    });
  }, [draftState?.picks, activeLeagueId, currentUser?.uid, toast]);


  // 1. Fetch PWHL Player Universe using centralized service (fixes team resolution)
  useEffect(() => {
    if (seasonsLoading) return;
    const loadPlayersAndTeams = async () => {
      setPlayersLoading(true);
      try {
        const seasonId = activeSeasonId ? String(activeSeasonId) : '5';
        const selectedSeasonId = statViewMode === 'projections' ? seasonId : prevSeasonId || seasonId;

        // Resolve prevSeasonId if not yet set
        if (!prevSeasonId) {
          const currentSeasonDoc = seasons.find(s => String(s.season_id) === String(seasonId));
          const currentStartDate = currentSeasonDoc ? new Date(currentSeasonDoc.start_date) : new Date();
          const prevRegularSeasons = seasons.filter(s => {
            const isRegular = (s.playoff === '0' || s.playoff === 0) && (s.career === '1' || s.career === 1);
            const startsBefore = new Date(s.start_date) < currentStartDate;
            return isRegular && startsBefore;
          });
          prevRegularSeasons.sort((a, b) => new Date(b.start_date) - new Date(a.start_date));
          if (prevRegularSeasons.length > 0) {
            setPrevSeasonId(String(prevRegularSeasons[0].season_id));
          }
        }

        // Use centralized service that correctly resolves teamId via current_team_id || latest_team_id || team_id
        const players = await fetchDraftEligiblePlayers(seasonId, selectedSeasonId);
        setAllPlayers(players);

        // Also fetch PWHL teams for display
        const teamsQuery = query(collection(db, 'pwhl_teams'), where('season_id', 'in', [seasonId, Number(seasonId)]));
        const teamsSnap = await getDocs(teamsQuery);
        const teamsMap = {};
        teamsSnap.forEach(d => {
          const t = d.data();
          teamsMap[String(t.id)] = {
            name: t.name,
            code: t.code || t.name || t.id,
            logo: pwhlTeamLogo(t)
          };
        });

        // Also try the previous season teams if current season has none
        if (Object.keys(teamsMap).length === 0 && prevSeasonId) {
          const prevTeamsQuery = query(collection(db, 'pwhl_teams'), where('season_id', 'in', [prevSeasonId, Number(prevSeasonId)]));
          const prevTeamsSnap = await getDocs(prevTeamsQuery);
          prevTeamsSnap.forEach(d => {
            const t = d.data();
            teamsMap[String(t.id)] = {
              name: t.name,
              code: t.code || t.name || t.id,
              logo: pwhlTeamLogo(t)
            };
          });
        }
        setPwhlTeams(teamsMap);
      } catch (err) {
        console.error("Failed to load players universe in draft room:", err);
      } finally {
        setPlayersLoading(false);
      }
    };

    loadPlayersAndTeams();
  }, [activeSeasonId, statViewMode, prevSeasonId, seasons, seasonsLoading]);

  // 2. Fetch main league details and teams list
  useEffect(() => {
    if (!activeLeagueId) return;

    const leagueRef = doc(db, 'fantasy_leagues', activeLeagueId);
    const getLeague = async () => {
      try {
        const snap = await getDoc(leagueRef);
        if (snap.exists()) {
          const data = snap.data();
          setLeagueData(data);

          // Fetch teams in league
          const teamsSnap = await getDocs(collection(leagueRef, 'teams'));
          const list = teamsSnap.docs.map(d => ({ id: d.id, ...d.data() }));
          setTeams(list);

          // Check if draft state document exists
          const draftStateRef = doc(db, `fantasy_leagues/${activeLeagueId}/draft`, 'state');
          const draftSnap = await getDoc(draftStateRef);
          if (!draftSnap.exists()) {
            const now = getSimulatedDate().getTime();
            const startDate = data.draftDate ? new Date(data.draftDate).getTime() : 0;
            // Managers wait in the lobby (players and queue open); the draft-state listener picks the
            // draft up when it starts.
            // A draft whose time has passed is started on the server by any member (startDueDraft);
            // the commissioner may still start a draft that has no time at all (old leagues, tools).
            const isCommissioner = currentUser?.uid === data.ownerId;
            if (isCommissioner && !data.draftDate) {
              const dOrder = data.draftOrder || data.members || [];
              await initializeDraft(activeLeagueId, dOrder);
            } else {
              if (data.draftDate && now >= startDate) {
                startDueDraft(activeLeagueId).catch(err => console.warn('Could not start the draft:', err));
              }
              setLoading(false);
            }
          }
        } else {
          console.error(`Draft room: league ${activeLeagueId} not found.`);
          setLoadError(true);
          setLoading(false);
        }
      } catch (err) {
        console.error("Failed to load league details in draft room:", err);
        setLoadError(true);
        setLoading(false);
      }
    };

    getLeague();
  }, [activeLeagueId, getSimulatedDate, loadAttempt, currentUser?.uid]);

  // 3. Listen to real-time draft state shifts
  useEffect(() => {
    if (!activeLeagueId) return;

    const draftStateRef = doc(db, `fantasy_leagues/${activeLeagueId}/draft`, 'state');
    const unsubscribe = onSnapshot(draftStateRef, (snap) => {
      if (snap.exists()) {
        const d = snap.data();
        setDraftState(d);
        setLoading(false);
      } else {
        setDraftState(null);
      }
    }, (err) => {
      console.error("Draft state listener failed:", err);
      setLoadError(true);
      setLoading(false);
    });

    return () => unsubscribe();
  }, [activeLeagueId, loadAttempt]);

  // Start the draft (server, any member) when its time comes. Asked at most every 10 s. Sets no state, so the
  // check does not redraw the room; the banner shows the countdown.
  const startAskedRef = useRef(0);
  useEffect(() => {
    if (!leagueData || !leagueData.draftDate) return;
    const isDraftActiveOrCompleted = draftState && (draftState.status === 'active' || draftState.status === 'completed');
    if (isDraftActiveOrCompleted) return;

    const checkAndStart = async () => {
      const now = getSimulatedDate().getTime();
      const startDate = new Date(leagueData.draftDate).getTime();
      if (now >= startDate && !draftState && Date.now() - startAskedRef.current > 10000) {
        startAskedRef.current = Date.now();
        try {
          const draftStateRef = doc(db, `fantasy_leagues/${activeLeagueId}/draft`, 'state');
          const draftSnap = await getDoc(draftStateRef);
          if (!draftSnap.exists()) await startDueDraft(activeLeagueId);
        } catch (err) {
          console.error("Failed to auto-start draft at countdown 0:", err);
        }
      }
    };

    checkAndStart();
    const interval = setInterval(checkAndStart, 1000);
    return () => clearInterval(interval);
  }, [leagueData, draftState, getSimulatedDate, activeLeagueId]);

  // Players already drafted (bare ids). One Set per draft-state change, so the queue hook can memoise on it.
  const draftPicks = draftState?.picks;
  const draftedSet = useMemo(() => new Set((draftPicks || []).map(p => p.playerId).filter(Boolean).map(String)), [draftPicks]);

  // This manager's queue (private; the server takes drafted players out of every queue).
  const { queue, queuedSet, toggle: toggleQueue, remove: removeFromQueue, move: moveInQueue } =
    useDraftQueue({ leagueId: activeLeagueId, uid: currentUser?.uid, draftedSet });

  // One device per manager while the room is open (lobby or drafting). Another device taking the room sends
  // this one Home. Not needed once the draft is over (the recap is read-only).
  const goHomeKicked = useCallback(() => {
    toast('Draft opened on another device', { tone: 'info' });
    setCurrentTab('home');
  }, [toast, setCurrentTab]);
  const presence = useDraftPresence({
    leagueId: activeLeagueId,
    uid: currentUser?.uid,
    enabled: !!leagueData && draftState?.status !== 'completed',
    onKicked: goHomeKicked,
  });

  // ── Derived lists, memoised: recomputed only when their data changes, never for a re-render alone ──
  const activeSeasonIdStr = activeSeasonId ? String(activeSeasonId) : '5';
  const resolvedStatKey = statViewMode === 'projections' ? activeSeasonIdStr : (prevSeasonId || activeSeasonIdStr);
  const leagueScoring = leagueData?.scoringSettings || DEFAULT_SCORING;

  // Rank by value over replacement in this league (services/leagueValue.js), not the projection docs' fixed-size rank.
  const leagueBoard = useMemo(() => leagueValues(
    allPlayers.filter(p => p.rankLine).map(p => ({ id: String(p.id), pos: p.pos, points: projectedPoints(p.rankLine, leagueScoring, p.pos) })),
    leagueData,
    leagueData?.maxTeams || leagueMemberIds(leagueData).length
  ), [allPlayers, leagueData, leagueScoring]);

  const processedPlayers = useMemo(() => allPlayers.map(player => {
    const activeStats = player.stats?.[resolvedStatKey] || {};
    const pTeam = pwhlTeams[player.teamId] || {};
    const fpts = statLinePoints(player.pos, activeStats, leagueScoring);
    const value = leagueBoard.get(String(player.id));
    return { ...player, activeStats, pTeam, fpts, leagueRank: value?.rank ?? 999, vorp: value?.vorp ?? null };
  }), [allPlayers, resolvedStatKey, pwhlTeams, leagueScoring, leagueBoard]);

  const processedById = useMemo(() => new Map(processedPlayers.map(p => [String(p.id), p])), [processedPlayers]);

  // Available players sorted and filtered
  const filteredPlayers = useMemo(() => {
    const q = searchQuery.toLowerCase();
    return processedPlayers
      .filter(p => !draftedSet.has(p.id))
      .filter(p => posFilter === 'ALL' || p.pos === posFilter)
      .filter(p => p.name.toLowerCase().includes(q))
      .sort((a, b) => (statViewMode === 'projections' ? a.leagueRank - b.leagueRank : (b.fpts || 0) - (a.fpts || 0)));
  }, [processedPlayers, draftedSet, posFilter, searchQuery, statViewMode]);

  // "Next auto-pick": what an automatic pick would take now (browser copy of the server rule). Lobby and live draft.
  const nextAuto = useMemo(() => {
    if (draftState?.status === 'completed') return null;
    return getTopAvailablePlayer({ draftState, allPlayers, leagueData, pickerUid: currentUser?.uid, queue });
  }, [draftState, allPlayers, leagueData, currentUser?.uid, queue]);

  // A run-out clock: ask the server to auto-pick. The picker's own browser asks at once; other browsers wait
  // a few seconds so one call usually does it. `expectedPickIndex` makes a late call a no-op on the server.
  const autoPickAskedRef = useRef({ index: -1, at: 0 });
  const triggerAutoPickForUser = useCallback(async (pickIndex) => {
    if (isSubmittingRef.current) return;
    const asked = autoPickAskedRef.current;
    if (asked.index === pickIndex && Date.now() - asked.at < 5000) return;
    autoPickAskedRef.current = { index: pickIndex, at: Date.now() };
    setIsSubmitting(true);
    try {
      await submitDraftPick(activeLeagueId, draftStateRef.current?.currentTeamOnClock, null, true, true, pickIndex);
    } catch (err) {
      // Another browser (or the server's auto-draft) may have picked first.
      if (!/already/i.test(err.message || '')) console.error("Auto-pick failed:", err);
    } finally {
      setIsSubmitting(false);
    }
  }, [activeLeagueId]);

  // 4. Run-out clock check. Uses Date.now() to match the deadline's real-clock basis (set on the server: now + 60 s).
  // A manager on auto-draft (and a bot) is picked for by the server as soon as the clock reaches them; this
  // loop only covers a clock that ran out. It sets no state: the banner draws the seconds.
  const draftActive = draftState?.status === 'active';
  useEffect(() => {
    if (!draftActive) return;

    const updateTimer = () => {
      const deadline = draftStateRef.current?.pickDeadline;
      if (!deadline) return;
      const deadlineMs = deadline.seconds * 1000 + Math.floor((deadline.nanoseconds || 0) / 1000000);
      const msLeft = deadlineMs - Date.now();

      const ds = draftStateRef.current;
      if (ds?.status !== 'active' || isSubmittingRef.current || !ds.currentTeamOnClock) return;
      const mine = ds.currentTeamOnClock === currentUser?.uid;
      if (msLeft <= (mine ? 0 : -3000)) triggerAutoPickForUser(ds.currentPickIndex || 0);
    };

    updateTimer();
    const interval = setInterval(updateTimer, 1000);
    return () => clearInterval(interval);
  }, [draftActive, triggerAutoPickForUser, currentUser?.uid]);

  const handleSelectPlayer = async (playerId) => {
    if (isSubmitting || !draftState) return;
    if (draftState.currentTeamOnClock !== currentUser?.uid) {
      toast('Not your pick', { tone: 'error' });
      return;
    }

    const player = allPlayers.find(p => p.id === playerId);
    if (player) {
      const myRosterIds = activeRosters[currentUser?.uid] || [];
      const posCounts = { F: 0, D: 0, G: 0 };
      myRosterIds.forEach(pId => {
        const pl = allPlayers.find(x => x.id === pId);
        if (pl) {
          const pos = pl.pos;
          if (pos === 'F' || pos === 'D' || pos === 'G') posCounts[pos]++;
        }
      });
      const rosterSettings = leagueData?.rosterSettings || { bench: 4, forwards: { starters: 6, max: 10 }, defense: { starters: 4, max: 8 }, goalies: { starters: 1, max: 3 } };
      const maxLimit = player.pos === 'F' ? (rosterSettings.forwards?.max ?? 10) :
                       player.pos === 'D' ? (rosterSettings.defense?.max ?? 8) :
                       (rosterSettings.goalies?.max ?? 3);
      if (posCounts[player.pos] >= maxLimit) {
        toast(`${player.pos} is full`, { tone: 'error' });
        return;
      }
    }
    
    setIsSubmitting(true);
    manualPickIdRef.current = playerId;
    try {
      await submitDraftPick(activeLeagueId, currentUser.uid, playerId);
      toast(`You drafted ${player?.name || `Player ${playerId}`}`);
      navigator.vibrate?.(15);
    } catch (err) {
      console.error(err);
      toast(userErrorMessage(err, 'Pick failed. Try again.'), { tone: 'error' });
    } finally {
      setIsSubmitting(false);
    }
  };

  // Force Auto-Pick for current picker (LM Commissioner override tool). The server chooses the player
  // (that team's queue, roster needs, value) and returns its id.
  const handleLMForceAutoPick = async () => {
    if (!draftState || isSubmitting) return;
    const pickerUid = draftState.currentTeamOnClock;
    setIsSubmitting(true);
    try {
      const res = await submitDraftPick(activeLeagueId, pickerUid, null, true, false, draftState.currentPickIndex || 0);
      const p = allPlayers.find(x => String(x.id) === String(res?.playerId));
      toast(`Auto-picked ${p?.name || 'a player'} for ${getTeamName(pickerUid)}`);
    } catch (err) {
      console.error(err);
      toast(userErrorMessage(err, 'Auto-pick failed. Try again.'), { tone: 'error' });
    } finally {
      setIsSubmitting(false);
    }
  };

  if (loadError) {
    return (
      <ErrorState
        title="Couldn't load the draft"
        onRetry={() => {
          setLoadError(false);
          setLoading(true);
          setLoadAttempt(n => n + 1);
        }}
      />
    );
  }

  if (loading || playersLoading) {
    return (
      <div className="flex flex-col gap-3 py-2">
        <Skeleton className="h-24 w-full" />
        <SkeletonRows count={8} />
      </div>
    );
  }

  const isLM = currentUser && currentUser.uid === leagueData?.ownerId;
  const picks = draftState?.picks || [];
  const activeRosters = draftState?.activeRosters || {};
  const draftOrder = draftState?.draftOrder || [];
  const currentTeamId = draftState?.currentTeamOnClock;
  const currentRound = draftState?.currentRound || 1;
  const currentPickIndex = draftState?.currentPickIndex || 0;
  const isMyTurn = currentTeamId === currentUser?.uid;

  // Compile visual stats maps
  const getTeamLogo = (uid) => teams.find(team => team.ownerId === uid)?.logo;
  const getOwnerName = (uid) => ownerFullName(teams.find(team => team.ownerId === uid));
  const getTeamName = (uid) => {
    const t = teams.find(team => team.ownerId === uid);
    if (t?.teamName) return t.teamName;
    // Never show a slice of a uid: fall back to the team's place in the draft order.
    const order = draftState?.draftOrder || leagueData?.draftOrder || leagueMemberIds(leagueData);
    const idx = order.indexOf(uid);
    return idx >= 0 ? `Team ${idx + 1}` : 'Open slot';
  };

  const isDraftActiveOrCompleted = draftState && (draftState.status === 'active' || draftState.status === 'completed');

  // ── Display values (render only; nothing below changes how the draft works) ──
  const myRosterIds = activeRosters[currentUser?.uid] || [];
  const draftStarted = draftState?.status === 'active';
  const autoPickOn = draftState?.autoDraftUsers?.[currentUser?.uid] === true;

  const handleToggleQueue = async (player) => {
    try {
      const res = await toggleQueue(player.id);
      if (res === 'full') toast('Queue is full (100)', { tone: 'error' });
    } catch (err) {
      console.error('Queue save failed:', err);
      toast("Couldn't save the queue.", { tone: 'error' });
    }
  };

  const handleToggleAutoDraft = async () => {
    if (autoDraftSavingRef.current) return; // a change is still being saved: ignore the tap
    autoDraftSavingRef.current = true;
    setAutoDraftSaving(true);
    const currentStatus = draftState?.autoDraftUsers?.[currentUser?.uid] === true;
    try {
      await toggleAutoDraftStatus(activeLeagueId, currentUser?.uid, !currentStatus);
    } catch (err) {
      console.error('Auto-pick change failed:', err);
      toast(userErrorMessage(err, "Couldn't change auto-pick. Try again."), { tone: 'error' });
    } finally {
      autoDraftSavingRef.current = false;
      setAutoDraftSaving(false);
    }
  };

  // Commissioner force pick, behind a confirm sheet. The pick itself is handleLMForceAutoPick, unchanged.
  const handleForcePickTap = async () => {
    const team = getTeamName(currentTeamId);
    const ok = await confirm({ title: `Auto-pick for ${team}?`, confirmLabel: 'Auto-pick' });
    if (!ok) return;
    handleLMForceAutoPick();
  };

  const openCard = (player) => setSelectedCardPlayer(player);

  // The shared player card. "Draft {name}" only when it is the manager's pick.
  let cardAction;
  if (selectedCardPlayer && isMyTurn && draftStarted && !draftedSet.has(selectedCardPlayer.id)) {
    const card = selectedCardPlayer;
    const reason = draftBlockReason(card.pos, draftEligibility(card.pos, myRosterIds, allPlayers, leagueData?.rosterSettings), true);
    cardAction = {
      label: `Draft ${card.name}`,
      onClick: () => {
        handleSelectPlayer(card.id);
        setSelectedCardPlayer(null);
      },
      disabled: !!reason,
      disabledReason: reason,
      loading: isSubmitting,
    };
  }
  const cardModal = selectedCardPlayer && (
    <PlayerCardModal
      player={selectedCardPlayer}
      onClose={() => setSelectedCardPlayer(null)}
      primaryAction={cardAction}
    />
  );

  // Pick rows for the recap and the Picks view.
  const toPickRow = (pick, idx) => {
    const player = processedById.get(String(pick.playerId));
    return {
      key: `${pick.pickNumber}-${idx}`,
      pickNumber: pick.pickNumber,
      teamName: getTeamName(pick.userId),
      playerName: player?.name || `Player ${pick.playerId}`,
      pos: player?.pos || pick.position,
      mine: pick.userId === currentUser?.uid,
      player: player || { id: String(pick.playerId) },
    };
  };
  const openPickRow = (row) => openCard(row.player);

  const lastPickLabel = (uid) => {
    const userPicks = picks.filter(p => p.userId === uid);
    const lastPick = userPicks.length > 0 ? userPicks[userPicks.length - 1] : null;
    const lastPlayer = lastPick ? allPlayers.find(p => p.id === lastPick.playerId) : null;
    return lastPlayer ? `${lastPlayer.pos} · ${lastPlayer.name}` : null;
  };

  const sectionTitle = 'text-xs font-semibold text-[var(--text-secondary)]';
  const panel = 'bg-white border border-[var(--border-primary)] rounded-xl';

  // Lobby: the draft is scheduled (within the hour, or its time has passed and it has not started). The whole room
  // is open — players, queue, order — so managers build their queue before pick 1 (CEO, 2026-12-03).
  const inLobby = !isDraftActiveOrCompleted;
  const lobbyOrder = leagueData?.draftOrder || leagueData?.members || [];
  const lobbyTarget = inLobby && leagueData?.draftDate ? leagueData.draftDate : null; // a string: a stable prop
  const handleStartNow = async () => {
    try {
      // Test mode only: move the draft time to now and start it.
      const nowIso = getSimulatedDate().toISOString();
      await updateDoc(doc(db, 'fantasy_leagues', activeLeagueId), { draftDate: nowIso });
      await initializeDraft(activeLeagueId, lobbyOrder);
    } catch (err) {
      console.error("Failed to start draft instantly:", err);
      toast(userErrorMessage(err, "Couldn't start the draft."), { tone: 'error' });
    }
  };

  // Render post-draft recap view
  if (draftState?.status === 'completed') {
    const rounds = [];
    picks.forEach((pick, idx) => {
      const r = pick.round || 1;
      let group = rounds.find(g => g.round === r);
      if (!group) {
        group = { round: r, rows: [] };
        rounds.push(group);
      }
      group.rows.push(toPickRow(pick, idx));
    });

    return (
      <div className="flex flex-col gap-4 pb-4">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <h1 className="font-sports text-2xl font-bold text-[var(--text-primary)]">Draft results</h1>
          <Button variant="primary" size="lg" className="w-full md:w-auto" onClick={() => setCurrentTab('roster')}>
            Set lineup
          </Button>
        </div>

        <SegmentedControl
          fullWidth
          label="Group picks"
          value={selectedRecapTab}
          onChange={setSelectedRecapTab}
          options={[{ value: 'round', label: 'By round' }, { value: 'team', label: 'By team' }]}
        />

        {selectedRecapTab === 'round' && (
          <div className="flex flex-col gap-4">
            {rounds.map(group => (
              <section key={group.round} className={`${panel} p-2`}>
                <h2 className={`${sectionTitle} px-2 py-1`}>Round {group.round}</h2>
                <PickList rows={group.rows} onOpen={openPickRow} label={`Round ${group.round}`} />
              </section>
            ))}
          </div>
        )}

        {selectedRecapTab === 'team' && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {draftOrder.map(uid => {
              const teamRows = picks
                .map((pick, idx) => ({ pick, idx }))
                .filter(({ pick }) => pick.userId === uid)
                .map(({ pick, idx }) => toPickRow(pick, idx));
              const name = getTeamName(uid);
              return (
                <section key={uid} className={`${panel} p-2`}>
                  <div className="flex items-center gap-2 px-2 py-1">
                    <TeamAvatar name={name} logo={teams.find(t => t.ownerId === uid)?.logo} size="sm" mine={uid === currentUser?.uid} />
                    <h2 className="text-sm font-semibold text-[var(--text-primary)] truncate">{name}</h2>
                  </div>
                  <PickList rows={teamRows} onOpen={openPickRow} showTeam={false} label={name} />
                </section>
              );
            })}
          </div>
        )}

        {cardModal}
      </div>
    );
  }

  // ── Lobby and live draft: one device per manager ──
  if (presence.status === 'checking') {
    return (
      <div className="flex flex-col gap-3 py-2">
        <Skeleton className="h-24 w-full" />
        <SkeletonRows count={8} />
      </div>
    );
  }
  if (presence.status === 'conflict') {
    return (
      <section aria-labelledby="switch-device-title" className={`${panel} max-w-md mx-auto mt-6 p-6 flex flex-col items-center text-center gap-4`}>
        <MonitorSmartphone className="w-10 h-10 text-[var(--brand-primary)]" aria-hidden="true" />
        <div>
          <h1 id="switch-device-title" className="font-sports text-2xl font-bold text-[var(--text-primary)]">Switch devices?</h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">The draft is open on another device.</p>
        </div>
        <div className="w-full flex flex-col gap-2">
          <Button variant="primary" size="lg" fullWidth onClick={presence.switchHere}>Switch here</Button>
          <Button variant="ghost" fullWidth onClick={() => setCurrentTab('home')}>Not now</Button>
        </div>
      </section>
    );
  }

  // ── Live draft ──
  const needs = rosterNeeds(myRosterIds, allPlayers, leagueData?.rosterSettings);
  const picksUntilMine = draftStarted ? picksUntilTurn(draftState, currentUser?.uid, leagueData?.rosterSettings) : null;
  const shownPlayers = filteredPlayers.slice(0, visibleCount);
  // Draft eligibility depends only on the position: work it out once per position, not once per row.
  const blockReasonByPos = Object.fromEntries(['F', 'D', 'G'].map(pos =>
    [pos, draftBlockReason(pos, draftEligibility(pos, myRosterIds, allPlayers, leagueData?.rosterSettings))]));
  const eligibilityNote = (pl) => pl.pos in blockReasonByPos ? blockReasonByPos[pl.pos] : draftBlockReason(pl.pos, draftEligibility(pl.pos, myRosterIds, allPlayers, leagueData?.rosterSettings));
  const valueLabel = statViewMode === 'projections' ? 'Projected points' : 'Last season points';

  const selectView = (v) => {
    setView(v);
    if (v !== 'players') setSideView(v);
  };
  const selectSide = (v) => {
    setSideView(v);
    setView(v);
  };

  const playersPanel = (
    <section aria-label="Players" className="flex flex-col gap-3">
      <SearchField
        value={searchQuery}
        onChange={(v) => {
          setSearchQuery(v);
          setVisibleCount(PAGE_SIZE);
        }}
        label="Search players"
        placeholder="Search players"
      />
      <div className="flex flex-col sm:flex-row gap-2">
        <SegmentedControl
          fullWidth
          className="sm:flex-1"
          label="Position"
          value={posFilter}
          onChange={(v) => {
            setPosFilter(v);
            setVisibleCount(PAGE_SIZE);
          }}
          options={[
            { value: 'ALL', label: 'All' },
            { value: 'F', label: 'F' },
            { value: 'D', label: 'D' },
            { value: 'G', label: 'G' },
          ]}
        />
        <SegmentedControl
          fullWidth
          className="sm:flex-1"
          label="Stats"
          value={statViewMode}
          onChange={setStatViewMode}
          options={[
            { value: 'projections', label: 'Projected' },
            { value: 'lastSeason', label: 'Last season' },
          ]}
        />
      </div>

      {filteredPlayers.length === 0 ? (
        <EmptyState title="No players found" />
      ) : (
        <ul className={isWide ? `${panel} divide-y divide-[var(--border-subtle)] overflow-hidden` : 'flex flex-col gap-2'}>
          {shownPlayers.map(player => {
            const missing = !player.stats?.[resolvedStatKey];
            const rank = player.leagueRank !== 999 ? `Rank ${player.leagueRank}` : undefined;
            let action = null;
            if (isMyTurn) {
              const reason = eligibilityNote(player);
              action = (
                <Button
                  variant="primary"
                  size="md"
                  onClick={() => handleSelectPlayer(player.id)}
                  disabled={isSubmitting || !!reason}
                  aria-label={reason ? undefined : `Draft ${player.name}`}
                >
                  {reason || 'Draft'}
                </Button>
              );
            }
            const queued = queuedSet.has(String(player.id));
            const star = (
              <button
                type="button"
                onClick={() => handleToggleQueue(player)}
                aria-pressed={queued}
                aria-label={queued ? `Remove ${player.name} from queue` : `Add ${player.name} to queue`}
                title={queued ? 'In your queue' : 'Add to queue'}
                className="w-11 h-11 flex items-center justify-center rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <Star
                  className={`w-5 h-5 ${queued ? 'text-[var(--brand-primary)] fill-[var(--brand-primary)]' : 'text-slate-400'}`}
                  aria-hidden="true"
                />
              </button>
            );
            return (
              <li key={player.id}>
                <PlayerRow
                  lead={star}
                  density={isWide ? 'default' : 'card'}
                  pos={player.pos}
                  name={player.name}
                  team={player.pTeam?.code || ''}
                  teamLogo={player.pTeam?.logo || undefined}
                  meta={rank}
                  value={missing ? '—' : (player.fpts || 0).toFixed(1)}
                  valueLabel={valueLabel}
                  onOpen={() => openCard(player)}
                  action={action}
                />
              </li>
            );
          })}
        </ul>
      )}

      {filteredPlayers.length > visibleCount && (
        <Button variant="secondary" fullWidth onClick={() => setVisibleCount(c => c + PAGE_SIZE)}>
          Show more
        </Button>
      )}

      {isLM && draftStarted && currentTeamId && (
        <div>
          <Button variant="secondary" onClick={handleForcePickTap} disabled={isSubmitting}>
            Auto-pick for {getTeamName(currentTeamId)}
          </Button>
        </div>
      )}
    </section>
  );

  const orderPanel = (
    <section className={`${panel} p-2`}>
      <DraftOrderList
        order={draftOrder.length ? draftOrder : lobbyOrder}
        commissionerUid={leagueData?.ownerId}
        getTeamName={getTeamName}
        getTeamLogo={getTeamLogo}
        getOwnerName={getOwnerName}
        currentUid={currentUser?.uid}
        onClockUid={draftStarted ? currentTeamId : null}
        autoPickUids={draftState?.autoDraftUsers || {}}
        lastPickLabel={lastPickLabel}
        picksUntilMine={picksUntilMine}
        onSelectTeam={(uid) => {
          setSelectedRosterUserId(uid);
          selectSide('roster');
        }}
      />
    </section>
  );

  const rosterPanel = (() => {
    const activeRosterUserId = selectedRosterUserId || currentUser?.uid;
    const myPIds = activeRosters[activeRosterUserId] || [];
    const myRosterPlayers = myPIds.map(id => allPlayers.find(p => p.id === id)).filter(Boolean);

    // Grid of standard lineup slots dynamically generated from settings
    const rSettings = leagueData?.rosterSettings || { bench: 4, forwards: { starters: 6 }, defense: { starters: 4 }, goalies: { starters: 1 } };
    const slots = [];

    const fStarters = rSettings.forwards?.starters ?? 6;
    for (let i = 1; i <= fStarters; i++) {
      slots.push({ label: `F${i}`, pos: "F" });
    }

    const dStarters = rSettings.defense?.starters ?? 4;
    for (let i = 1; i <= dStarters; i++) {
      slots.push({ label: `D${i}`, pos: "D" });
    }

    const gStarters = rSettings.goalies?.starters ?? 1;
    for (let i = 1; i <= gStarters; i++) {
      slots.push({ label: gStarters === 1 ? "G" : `G${i}`, pos: "G" });
    }

    const benchCount = rSettings.bench ?? 4;
    for (let i = 1; i <= benchCount; i++) {
      slots.push({ label: `BN${i}`, pos: "BENCH" });
    }

    const unused = [...myRosterPlayers];

    const filled = slots.map(slot => {
      let matchedPlayer = null;
      if (slot.pos === "BENCH") {
        // Bench handles overflow
        if (unused.length > 0) {
          matchedPlayer = unused[0];
          unused.splice(0, 1);
        }
      } else {
        const idx = unused.findIndex(p => p.pos === slot.pos);
        if (idx !== -1) {
          matchedPlayer = unused[idx];
          unused.splice(idx, 1);
        }
      }
      return { slot, matchedPlayer };
    });

    const slotRow = ({ slot, matchedPlayer }) => (
      <li key={slot.label}>
        {matchedPlayer ? (
          <PlayerRow
            density="compact"
            pos={matchedPlayer.pos}
            name={matchedPlayer.name}
            team={pwhlTeams[matchedPlayer.teamId]?.code || ''}
            onOpen={() => openCard(processedPlayers.find(p => p.id === matchedPlayer.id) || matchedPlayer)}
          />
        ) : (
          <PlayerRow density="compact" pos={slot.pos === 'BENCH' ? '' : slot.pos} name="Empty" />
        )}
      </li>
    );

    const order = leagueData?.draftOrder || leagueData?.members || [];
    return (
      <section className={`${panel} p-3 flex flex-col gap-3`}>
        <div className="flex flex-col gap-1">
          <label htmlFor="draft-roster-team" className={sectionTitle}>Team</label>
          <select
            id="draft-roster-team"
            value={selectedRosterUserId || currentUser?.uid}
            onChange={(e) => setSelectedRosterUserId(e.target.value)}
            className={`${inputClass} cursor-pointer`}
          >
            {order.map(uid => {
              const name = getTeamName(uid);
              return <option key={uid} value={uid}>{uid === currentUser?.uid ? `${name} (You)` : name}</option>;
            })}
          </select>
        </div>
        <div>
          <h3 className={`${sectionTitle} pb-1`}>Starters</h3>
          <ul className="divide-y divide-[var(--border-subtle)]">
            {filled.filter(f => f.slot.pos !== 'BENCH').map(slotRow)}
          </ul>
        </div>
        {benchCount > 0 && (
          <div>
            <h3 className={`${sectionTitle} pb-1`}>Bench</h3>
            <ul className="divide-y divide-[var(--border-subtle)]">
              {filled.filter(f => f.slot.pos === 'BENCH').map(slotRow)}
            </ul>
          </div>
        )}
      </section>
    );
  })();

  const newestPicks = [...picks].map(toPickRow).reverse();
  const picksPanel = (
    <section className={`${panel} p-2 flex flex-col gap-2`}>
      {newestPicks.length === 0 ? (
        <EmptyState title="No picks yet" />
      ) : (
        <>
          <PickList
            rows={showAllPicks ? newestPicks : newestPicks.slice(0, PICKS_SHOWN)}
            onOpen={openPickRow}
            label="Picks, newest first"
          />
          {!showAllPicks && newestPicks.length > PICKS_SHOWN && (
            <Button variant="ghost" fullWidth onClick={() => setShowAllPicks(true)}>
              Show all
            </Button>
          )}
        </>
      )}
    </section>
  );

  // ── Queue ──
  const queueItems = queue.map(id => {
    const pl = processedById.get(id);
    return {
      id,
      name: pl?.name || `Player ${id}`,
      pos: pl?.pos || '',
      // No team chip: at 375 px the name needs the room (the player card shows the team).
      note: pl && draftStarted ? eligibilityNote(pl) : null,
      player: pl || { id },
    };
  });
  const firstDraftable = isMyTurn ? queueItems.find(it => it.pos && !it.note) : null;
  const queuePanel = (
    <section aria-label="Queue" className={`${panel} p-2 flex flex-col gap-2`}>
      {queueItems.length === 0 ? (
        <EmptyState
          icon={<Star className="w-8 h-8" />}
          title="Queue is empty"
          action={(
            <>
              <p className="text-sm text-[var(--text-secondary)]">Star a player to add her.</p>
              {!isWide && <Button variant="secondary" onClick={() => selectView('players')}>Players</Button>}
            </>
          )}
        />
      ) : (
        <>
          {firstDraftable && (
            <Button
              variant="primary"
              size="lg"
              fullWidth
              loading={isSubmitting}
              onClick={() => handleSelectPlayer(firstDraftable.player.id)}
            >
              Draft {firstDraftable.name}
            </Button>
          )}
          {nextAuto && (
            <p className="px-2 pt-1 text-sm text-[var(--text-secondary)] truncate">
              Next auto-pick: <span className="font-semibold text-[var(--text-primary)]">{nextAuto.name}</span>
              {!nextAuto.fromQueue && <span> (roster need)</span>}
            </p>
          )}
          <QueueList
            items={queueItems}
            onMove={(from, to) => moveInQueue(from, to).catch(() => toast("Couldn't save the queue.", { tone: 'error' }))}
            onRemove={(it) => removeFromQueue(it.id).catch(() => toast("Couldn't save the queue.", { tone: 'error' }))}
            onOpen={(it) => openCard(it.player)}
          />
        </>
      )}
    </section>
  );

  const sidePanels = { queue: queuePanel, order: orderPanel, roster: rosterPanel, picks: picksPanel };

  return (
    <div className="flex flex-col gap-3 pb-4">
      <OnTheClockBanner
        started={draftStarted}
        isMyTurn={isMyTurn}
        teamName={getTeamName(currentTeamId)}
        round={currentRound}
        pickNumber={currentPickIndex + 1}
        deadline={draftState?.pickDeadline || null}
        autoPickOn={autoPickOn}
        autoPickSaving={autoDraftSaving}
        onToggleAutoPick={handleToggleAutoDraft}
        lobbyTarget={lobbyTarget}
        getNow={getSimulatedDate}
        lobbyTime={inLobby && leagueData?.draftDate ? formatDraftTime(leagueData.draftDate) : null}
      />

      <PickStrip
        order={draftOrder.length ? draftOrder : lobbyOrder}
        picks={draftState?.picks || NO_PICKS}
        totalPicks={rosterRules(leagueData?.rosterSettings).size * (draftOrder.length || lobbyOrder.length)}
        currentIndex={draftStarted ? currentPickIndex : -1}
        teams={teams}
        players={allPlayers}
        currentUid={currentUser?.uid}
      />

      {inLobby && isLM && simulationState?.testModeActive && (
        <Button variant="secondary" onClick={handleStartNow}>Start now</Button>
      )}

      <RosterNeeds needs={needs} />

      <div className="md:hidden">
        <SegmentedControl
          fullWidth
          label="Draft view"
          value={view}
          onChange={selectView}
          options={[
            { value: 'players', label: 'Players' },
            { value: 'queue', label: 'Queue' },
            { value: 'order', label: 'Order' },
            { value: 'roster', label: 'Roster' },
            { value: 'picks', label: 'Picks' },
          ]}
        />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
        <div className={`${view === 'players' ? '' : 'hidden'} md:block md:col-span-7`}>
          {playersPanel}
        </div>
        <div className={`${view === 'players' ? 'hidden' : ''} md:block md:col-span-5`}>
          <div className="hidden md:block mb-3">
            <SegmentedControl
              fullWidth
              label="Draft view"
              value={sideView}
              onChange={selectSide}
              options={[
                { value: 'queue', label: 'Queue' },
                { value: 'order', label: 'Order' },
                { value: 'roster', label: 'Roster' },
                { value: 'picks', label: 'Picks' },
              ]}
            />
          </div>
          {sidePanels[sideView]}
        </div>
      </div>

      {cardModal}
    </div>
  );
}
