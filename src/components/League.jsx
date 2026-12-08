import { useState, useEffect, useCallback } from 'react';
import { db } from '../firebase.js';
import { doc, getDoc, updateDoc, collection, getDocs, query, where, onSnapshot } from 'firebase/firestore';
import PlayoffBracket from './PlayoffBracket';
import { useAuth } from '../contexts/AuthContext';
import { useToast, useConfirm } from '../contexts/FeedbackContext';
import { userErrorMessage } from '../services/userErrors';
import { 
  randomizeDraftOrder, deleteLeague, submitTradeProposal, respondToTrade, cancelTradeProposal, cancelWaiverClaim, vetoTrade,
  setLeagueTeamCount, removeLeagueTeam, setPlayoffTeams,
} from '../services/leagueService.js';
import { loadPlayersById } from '../services/playerLookup.js';
import { saveLeagueName } from '../services/teamLogo';
import { useMaskedTeams } from '../hooks/useHiddenTeams';
import { isLeaguePreDraft, leagueMemberIds } from '../services/leagueStatus.js';
import { EmptyState, ErrorState, SkeletonRows, UpdatingIndicator } from './ui/States';
import StandingsTable from './league/StandingsTable';
import MovesView from './league/MovesView';
import TradeBuilder from './league/TradeBuilder';
import AcceptDropsSheet from './league/AcceptDropsSheet';
import LeagueInfoView from './league/LeagueInfoView';
import ScheduleView from './league/ScheduleView';
import ActivityView from './league/ActivityView';
import DraftRecapView from './league/DraftRecapView';
import ToolsView from './league/ToolsView';
import TeamsView from './league/TeamsView';
import TeamRosterSheet from './shared/TeamRosterSheet';
import CelebrationCard from './matchup/CelebrationCard';
import RulesForm from './league/RulesForm';
import { GOALIE_SCORING, SKATER_SCORING } from './league/leagueFormat';

// League screens. App.jsx renders the icon bar (shell/LeagueNav.jsx) and passes `initialTab` = 'league_info' |
// 'schedule' | 'standings' | 'transactions' (Moves) | 'activity' | 'draft_recap' | 'manager' (LM Tools). This file
// owns every load and save; the screens in ./league/ only display and call these handlers (Schedule, Activity and
// Draft recap load their own data).

// Remount per league, so nothing from the previous league shows while the next one loads.

// Trade statuses Moves shows (MovesView: pending offers, accepted trades in review).
const OPEN_TRADE_STATUSES = ['pending', 'accepted'];
export default function League(props) {
  return <LeagueScreen key={props.activeLeagueId || 'none'} {...props} />;
}

function LeagueScreen({ activeLeagueId, initialTab, setActiveLeagueId }) {
  const { currentUser } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const [inviteCopied, setInviteCopied] = useState(false);
  // The league document, followed live and stamped with its league id (stale data from another league is
  // never shown). Live, not re-read: the app shell and TimeTravelContext also listen to this document, and a
  // getDoc right after a server-side change (LM Tools callables) can be answered from their not-yet-updated
  // cache, so the screen kept the old team count until a reload.
  const [liveLeague, setLiveLeague] = useState({ id: null, data: null, error: false });
  const leagueLoaded = liveLeague.id === activeLeagueId;
  const leagueData = leagueLoaded ? liveLeague.data : null;
  const [loadedTeams, setTeams] = useState([]);
  const teams = useMaskedTeams(activeLeagueId, loadedTeams); // teams this member hid show as "Team N"
  const [playoffMatchups, setPlayoffMatchups] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  // Transactions & Waivers states
  const [waiverClaims, setWaiverClaims] = useState([]);
  const [trades, setTrades] = useState([]);
  const [playersMap, setPlayersMap] = useState({});
  const [showProposeModal, setShowProposeModal] = useState(false);
  const [tradePartnerId, setTradePartnerId] = useState('');
  const [rosterTeamId, setRosterTeamId] = useState(null); // another team's roster tray (TeamRosterSheet)
  const [tradeSends, setTradeSends] = useState([]);
  const [tradeReceives, setTradeReceives] = useState([]);
  const [tradeSubmitting, setTradeSubmitting] = useState(false);
  const [proposerDrops, setProposerDrops] = useState([]);
  const [acceptTradeTarget, setAcceptTradeTarget] = useState(null);
  const [receiverDrops, setReceiverDrops] = useState([]);
  const [acceptSubmitting, setAcceptSubmitting] = useState(false);

  // Trade Settings states
  const [tradeReviewHours, setTradeReviewHours] = useState(48);
  const [enableVetoes, setEnableVetoes] = useState(true);
  const [vetoThreshold, setVetoThreshold] = useState(3);
  const [notifyAcceptedTrades, setNotifyAcceptedTrades] = useState(true);


  // Commissioner: league name (Get Started creates the league with a default name)
  const [leagueNameInput, setLeagueNameInput] = useState('');
  const [savingLeagueName, setSavingLeagueName] = useState(false);
  const [leagueNameStatus, setLeagueNameStatus] = useState(''); // '' | 'saved' | error text

  // Commissioner Settings Editor Form states
  // LM Tools: team slots / remove team, and playoff size saves in flight.
  const [teamsSaving, setTeamsSaving] = useState(false);
  const [playoffSaving, setPlayoffSaving] = useState(false);
  const [matchupWeeksInput, setMatchupWeeksInput] = useState(1);
  const [savingSettings, setSavingSettings] = useState(false);

  // Skater scoring states
  const [skaterGoals, setSkaterGoals] = useState(2);
  const [skaterAssists, setSkaterAssists] = useState(1);
  const [skaterPlusMinus, setSkaterPlusMinus] = useState(0.5);
  const [skaterPpp, setSkaterPpp] = useState(0.5);
  const [skaterShp, setSkaterShp] = useState(0.5);
  const [skaterSog, setSkaterSog] = useState(0.1);
  const [skaterHits, setSkaterHits] = useState(0.1);
  const [skaterBlocks, setSkaterBlocks] = useState(0.5);
  const [skaterDefensePoints, setSkaterDefensePoints] = useState(0.5);

  // Goalie scoring states
  const [goalieWins, setGoalieWins] = useState(4);
  const [goalieOtl, setGoalieOtl] = useState(1);
  const [goalieGa, setGoalieGa] = useState(-2);
  const [goalieSaves, setGoalieSaves] = useState(0.2);
  const [goalieShutouts, setGoalieShutouts] = useState(3);

  // Draft Activation States
  const [draftDate, setDraftDate] = useState('');
  const [activating, setActivating] = useState(false);
  const [activateError, setActivateError] = useState('');
  const [randomizing, setRandomizing] = useState(false);

  // Roster Configuration states
  const [forwardsStarters, setForwardsStarters] = useState(6);
  const [forwardsMax, setForwardsMax] = useState(10);
  const [defenseStarters, setDefenseStarters] = useState(4);
  const [defenseMax, setDefenseMax] = useState(8);
  const [goaliesStarters, setGoaliesStarters] = useState(1);
  const [goaliesMax, setGoaliesMax] = useState(3);
  const [benchSize, setBenchSize] = useState(4);

  const handleRandomizeOrder = async () => {
    setRandomizing(true);
    try {
      await randomizeDraftOrder(activeLeagueId);
      toast("Draft order shuffled");
      await fetchLeagueDetails();
    } catch (err) {
      console.error(err);
      toast("Couldn't shuffle. Try again.", { tone: 'error' });
    } finally {
      setRandomizing(false);
    }
  };

  // Submits the trade built in the propose modal. receiverDrops is intentionally
  // omitted: the receiving manager chooses their own drops when they accept,
  // via the acceptTradeTarget / receiverDrops flow.
  const handleProposeTrade = async () => {
    if (!activeLeagueId || !myTeam || !tradePartnerId) return;

    setTradeSubmitting(true);
    try {
      await submitTradeProposal(
        activeLeagueId,
        myTeam.id,
        tradePartnerId,
        tradeSends,
        tradeReceives,
        proposerDrops
      );
      const partnerName = teams.find(t => t.id === tradePartnerId)?.teamName;
      toast(partnerName ? `Trade sent to ${partnerName}` : "Trade sent");
      setShowProposeModal(false);
      setTradePartnerId('');
      setTradeSends([]);
      setTradeReceives([]);
      setProposerDrops([]);
      await fetchLeagueDetails();
    } catch (err) {
      console.error(err);
      toast(userErrorMessage(err, "Couldn't send trade. Try again."), { tone: 'error' });
    } finally {
      setTradeSubmitting(false);
    }
  };

  const fetchLeagueDetails = useCallback(async () => {
    if (!activeLeagueId) return;
    setLoading(true);
    setLoadError(false);
    try {
      const docRef = doc(db, 'fantasy_leagues', activeLeagueId);
      const snap = await getDoc(docRef);
      if (!snap.exists()) return;
      const data = snap.data(); // seeds the settings forms; leagueData itself comes from the live listener
      setLeagueNameInput(data.name || '');
      if (data.scheduleSettings) {
        setMatchupWeeksInput(data.scheduleSettings.matchupDuration || 1);
      }
      if (data.tradeSettings) {
        setTradeReviewHours(data.tradeSettings.tradeReviewHours ?? 48);
        setEnableVetoes(data.tradeSettings.enableVetoes !== false);
        setVetoThreshold(data.tradeSettings.vetoThreshold ?? 3);
        setNotifyAcceptedTrades(data.tradeSettings.notifyAcceptedTrades !== false);
      }
      if (data.rosterSettings) {
        const r = data.rosterSettings;
        setForwardsStarters(r.forwards?.starters ?? 6);
        setForwardsMax(r.forwards?.max ?? 10);
        setDefenseStarters(r.defense?.starters ?? 4);
        setDefenseMax(r.defense?.max ?? 8);
        setGoaliesStarters(r.goalies?.starters ?? 1);
        setGoaliesMax(r.goalies?.max ?? 3);
        setBenchSize(r.bench ?? 4);
      }
      if (data.scoringSettings) {
        const s = data.scoringSettings.skaters || {};
        setSkaterGoals(s.goals ?? 2);
        setSkaterAssists(s.assists ?? 1);
        setSkaterPlusMinus(s.plusMinus ?? 0.5);
        setSkaterPpp(s.ppp ?? 0.5);
        setSkaterShp(s.shp ?? 0.5);
        setSkaterSog(s.sog ?? 0.1);
        setSkaterHits(s.hits ?? 0.1);
        setSkaterBlocks(s.blocks ?? 0.5);
        setSkaterDefensePoints(s.defensePoints ?? 0.5);

        const g = data.scoringSettings.goalies || {};
        setGoalieWins(g.wins ?? 4);
        setGoalieOtl(g.otl ?? 1);
        setGoalieGa(g.ga ?? -2);
        setGoalieSaves(g.saves ?? 0.2);
        setGoalieShutouts(g.shutouts ?? 3);
      }

      const tSnap = await getDocs(collection(db, `fantasy_leagues/${activeLeagueId}/teams`));
      const loadedTeams = tSnap.docs.map(d => ({ id: d.id, ...d.data() }));
      setTeams(loadedTeams);
      
      // Waiver claims and open trades (Moves). Claims are deleted when their waiver is processed
      // (functions/transactions.js), so the collection stays small. Trades are kept when they end, so read only
      // the ones Moves shows: waiting for an answer, or in the review period. Ended trades are in Activity.
      // Before 2026-12-08 every trade of the season was read on each visit to any League page (speed plan C2).
      const claimsSnap = await getDocs(collection(db, `fantasy_leagues/${activeLeagueId}/waiver_claims`));
      setWaiverClaims(claimsSnap.docs.map(d => ({ id: d.id, ...d.data() })));

      const tradesSnap = await getDocs(query(collection(db, `fantasy_leagues/${activeLeagueId}/trades`),
        where('status', 'in', OPEN_TRADE_STATUSES)));
      setTrades(tradesSnap.docs.map(d => ({ id: d.id, ...d.data() })));

      const playoffSnap = await getDocs(query(collection(db, `fantasy_leagues/${activeLeagueId}/matchups`), where('isPlayoff', '==', true)));
      setPlayoffMatchups(playoffSnap.docs.map(d => ({ id: d.id, ...d.data() })));

      // Names / positions / PWHL teams for the players this screen shows: rosters (trade builder, stat
      // corrections), trades and waiver claims. Read by id from the league's season (then any season), never
      // the whole pwhl_players collection.
      const loadedTrades = tradesSnap.docs.map(d => d.data());
      const loadedClaims = claimsSnap.docs.map(d => d.data());
      const referencedIds = [
        ...loadedTeams.flatMap(t => t.players || []),
        ...loadedTrades.flatMap(t => [...(t.proposerSends || []), ...(t.receiverSends || [])]),
        ...loadedClaims.flatMap(c => [c.playerId, c.dropPlayerId])
      ];
      let seasonId = data.season_id;
      if (seasonId === undefined || seasonId === null || seasonId === '') {
        const activeSnap = await getDoc(doc(db, 'app_settings', 'active_season'));
        seasonId = activeSnap.exists() ? activeSnap.data().active_season_id : null;
      }
      const pMap = await loadPlayersById(seasonId != null ? String(seasonId) : null, referencedIds);
      setPlayersMap(pMap);
    } catch (err) {
      console.error("Error fetching league details:", err);
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [activeLeagueId]);

  useEffect(() => {
    fetchLeagueDetails();
  }, [activeLeagueId, currentUser, fetchLeagueDetails]);

  useEffect(() => {
    if (!activeLeagueId) return undefined;
    return onSnapshot(
      doc(db, 'fantasy_leagues', activeLeagueId),
      (snap) => setLiveLeague({ id: activeLeagueId, data: snap.exists() ? snap.data() : null, error: false }),
      (err) => {
        console.error('League listener error:', err);
        setLiveLeague({ id: activeLeagueId, data: null, error: true });
      }
    );
  }, [activeLeagueId]);

  if (!activeLeagueId) {
    return <EmptyState title="Join or start a league" className="min-h-[60dvh]" />;
  }

  // First load: skeleton. A reload after a save keeps the screen and shows "Updating".
  if ((loading && !leagueData) || !leagueLoaded) {
    return <SkeletonRows count={6} />;
  }

  if (loadError || liveLeague.error) {
    return <ErrorState title="Couldn't load league" onRetry={fetchLeagueDetails} />;
  }

  if (!leagueData) {
    return <EmptyState title="League not found" className="min-h-[60dvh]" />;
  }

  const myTeam = currentUser ? teams.find(t => t.ownerId === currentUser.uid) : null;

  // Standings order: win percentage (a tie counts half), then points for.
  // functions/playoffs.js#seedTeams seeds the playoffs the same way.
  const winPct = (t) => {
    const g = (t.wins || 0) + (t.losses || 0) + (t.ties || 0);
    return g > 0 ? ((t.wins || 0) + 0.5 * (t.ties || 0)) / g : 0;
  };
  const rankedTeams = [...teams].sort((a, b) => winPct(b) - winPct(a) || (b.points || 0) - (a.points || 0));
  const isCommish = currentUser && leagueData && currentUser.uid === leagueData.ownerId;
  const isCommissioner = isCommish;
  const isPending = isLeaguePreDraft(leagueData);
  // Draft scheduling is editable only before the draft starts (not while it runs).
  const isDraftUnderway = leagueData.status === 'drafting';
  const memberCount = leagueMemberIds(leagueData).length;
  const isFull = memberCount >= (leagueData.maxTeams || 6);
  const isDraftScheduled = !!leagueData.draftDate;

  // Players the receiving manager must drop to accept a trade (0 when the roster has room).
  const requiredDropsFor = (trade) => {
    if (!trade || !myTeam) return 0;
    const rosterSettings = leagueData.rosterSettings || { bench: 4, forwards: { starters: 6 }, defense: { starters: 4 }, goalies: { starters: 1 } };
    const maxRosterSize = (rosterSettings.bench ?? 4) + (rosterSettings.forwards?.starters ?? 6) + (rosterSettings.defense?.starters ?? 4) + (rosterSettings.goalies?.starters ?? 1);
    const netGain = (trade.proposerSends || []).length - (trade.receiverSends || []).length;
    const currentRoster = (myTeam.players || []).length;
    return netGain > 0 ? Math.max(0, currentRoster + netGain - maxRosterSize) : 0;
  };

  // Handle Roster/Settings edits save
  const handleSaveLeagueSettings = async (e) => {
    e.preventDefault();
    if (isDraftScheduled) return;
    setSavingSettings(true);
    try {
      const docRef = doc(db, 'fantasy_leagues', activeLeagueId);
      await updateDoc(docRef, {
        // Playoff teams have their own card (LM Tools → Playoffs); leave them as they are.
        'scheduleSettings.matchupDuration': parseInt(matchupWeeksInput),
        'scheduleSettings.playoffDuration': 1,
        rosterSettings: {
          forwards: {
            starters: parseInt(forwardsStarters),
            max: parseInt(forwardsMax)
          },
          defense: {
            starters: parseInt(defenseStarters),
            max: parseInt(defenseMax)
          },
          goalies: {
            starters: parseInt(goaliesStarters),
            max: parseInt(goaliesMax)
          },
          bench: parseInt(benchSize)
        },
        scoringSettings: {
          skaters: {
            goals: parseFloat(skaterGoals),
            assists: parseFloat(skaterAssists),
            plusMinus: parseFloat(skaterPlusMinus),
            ppp: parseFloat(skaterPpp),
            shp: parseFloat(skaterShp),
            sog: parseFloat(skaterSog),
            hits: parseFloat(skaterHits),
            blocks: parseFloat(skaterBlocks),
            defensePoints: parseFloat(skaterDefensePoints)
          },
          goalies: {
            wins: parseFloat(goalieWins),
            otl: parseFloat(goalieOtl),
            ga: parseFloat(goalieGa),
            saves: parseFloat(goalieSaves),
            shutouts: parseFloat(goalieShutouts)
          }
        },
        tradeSettings: {
          tradeReviewHours: parseInt(tradeReviewHours, 10),
          enableVetoes: enableVetoes,
          vetoThreshold: parseInt(vetoThreshold, 10),
          notifyAcceptedTrades: notifyAcceptedTrades
        }
      });
      toast("Rules saved");
      fetchLeagueDetails();
    } catch (err) {
      console.error(err);
      toast("Couldn't save rules. Try again.", { tone: 'error' });
    } finally {
      setSavingSettings(false);
    }
  };

  // Handle unscheduling the draft
  const handleUnscheduleDraft = async () => {
    if (!isPending || isDraftUnderway) {
      toast("Draft already started.", { tone: 'error' });
      return;
    }
    if (await confirm({ title: 'Unschedule draft?', body: 'Rules unlock.', confirmLabel: 'Unschedule', tone: 'danger' })) {
      try {
        const docRef = doc(db, 'fantasy_leagues', activeLeagueId);
        await updateDoc(docRef, {
          draftDate: null
        });
        toast("Draft unscheduled");
        fetchLeagueDetails();
      } catch (err) {
        console.error(err);
        toast("Couldn't unschedule. Try again.", { tone: 'error' });
      }
    }
  };

  // LM Tools → Teams: team slots (4–12) and removing a team. Server checks the limits (functions/leagueManager.js).
  const handleChangeTeamCount = async (maxTeams) => {
    setTeamsSaving(true);
    try {
      await setLeagueTeamCount(activeLeagueId, maxTeams);
      toast(`${maxTeams} team slots`);
      await fetchLeagueDetails();
    } catch (err) {
      console.error(err);
      toast(userErrorMessage(err, "Couldn't change the team slots. Try again."), { tone: 'error' });
    } finally {
      setTeamsSaving(false);
    }
  };
  const handleRemoveTeam = async (team) => {
    const name = team.teamName || 'this team';
    const ok = await confirm({
      title: `Remove ${name}?`,
      body: 'Its manager leaves the league. They can join again with the invite code.',
      confirmLabel: 'Remove',
      tone: 'danger',
    });
    if (!ok) return;
    setTeamsSaving(true);
    try {
      await removeLeagueTeam(activeLeagueId, team.id);
      setTeams(prev => prev.filter(t => t.id !== team.id));
      toast(`${name} removed`);
      await fetchLeagueDetails();
    } catch (err) {
      console.error(err);
      toast(userErrorMessage(err, "Couldn't remove the team. Try again."), { tone: 'error' });
    } finally {
      setTeamsSaving(false);
    }
  };

  // LM Tools → Playoffs.
  const handleSavePlayoffTeams = async (playoffTeams) => {
    setPlayoffSaving(true);
    try {
      await setPlayoffTeams(activeLeagueId, playoffTeams);
      toast('Playoffs saved');
      await fetchLeagueDetails();
    } catch (err) {
      console.error(err);
      toast(userErrorMessage(err, "Couldn't save the playoffs. Try again."), { tone: 'error' });
    } finally {
      setPlayoffSaving(false);
    }
  };

  // Handle scheduling the draft (Full check enforces this!)
  const handleActivateLeague = async (e) => {
    e.preventDefault();
    setActivateError('');
    if (!isFull) {
      setActivateError("All teams must join first.");
      return;
    }
    if (!draftDate) {
      setActivateError("Pick a date and time.");
      return;
    }
    
    setActivating(true);
    try {
      const docRef = doc(db, 'fantasy_leagues', activeLeagueId);
      await updateDoc(docRef, {
        draftDate: new Date(draftDate).toISOString()
      });
      toast(`Draft set for ${new Date(draftDate).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`);
      fetchLeagueDetails();
    } catch (err) {
      console.error(err);
      setActivateError("Couldn't set the draft. Try again.");
    } finally {
      setActivating(false);
    }
  };

  // Commissioner renames the league. Allowed at any time (it changes no rules).
  const handleSaveLeagueName = async (e) => {
    e.preventDefault();
    const name = leagueNameInput.trim();
    if (!name || name === leagueData?.name) return;
    setSavingLeagueName(true);
    setLeagueNameStatus('');
    try {
      await saveLeagueName(activeLeagueId, name); // the server's name filter (setLeagueName)
      setLeagueNameStatus('saved');
      // Updates the league name in the header switcher.
      if (setActiveLeagueId) setActiveLeagueId(activeLeagueId, name);
    } catch (err) {
      console.error(err);
      setLeagueNameStatus(err?.code === 'functions/invalid-argument' ? err.message : 'Could not save the league name. Try again.');
    } finally {
      setSavingLeagueName(false);
    }
  };

  // Handle Deleting the league
  const handleDeleteLeague = async () => {
    if (await confirm({
      title: `Delete ${leagueData?.name || 'this league'}?`,
      body: 'All teams and rosters are removed. This cannot be undone.',
      confirmLabel: 'Delete league',
      tone: 'danger'
    })) {
      try {
        await deleteLeague(activeLeagueId);
        toast("League deleted");
        if (setActiveLeagueId) {
          setActiveLeagueId(null, '');
        }
      } catch (err) {
        console.error(err);
        toast("Couldn't delete league. Try again.", { tone: 'error' });
      }
    }
  };

  // ── Trade and claim actions (moved from inline buttons; same calls, confirms and toasts) ──

  const handleAcceptTrade = async (trade) => {
    // Check if accepting causes net extra players on full roster
    if (requiredDropsFor(trade) > 0) {
      setAcceptTradeTarget(trade);
      setReceiverDrops([]);
    } else {
      // LG-03: one tap no longer accepts a trade without a confirm.
      if (!(await confirm({ title: 'Accept this trade?', confirmLabel: 'Accept' }))) return;
      try {
        await respondToTrade(activeLeagueId, trade.id, currentUser.uid, 'accept');
        toast("Trade accepted");
        fetchLeagueDetails();
      } catch (err) {
        console.error(err);
        toast(userErrorMessage(err, "Couldn't accept trade. Try again."), { tone: 'error' });
      }
    }
  };

  const handleRejectTrade = async (trade) => {
    if (!(await confirm({ title: 'Reject this trade?', confirmLabel: 'Reject', cancelLabel: 'Keep', tone: 'danger' }))) return;
    try {
      await respondToTrade(activeLeagueId, trade.id, currentUser.uid, 'reject');
      toast("Trade rejected");
      fetchLeagueDetails();
    } catch (err) {
      console.error(err);
      toast(userErrorMessage(err, "Couldn't reject trade. Try again."), { tone: 'error' });
    }
  };

  const handleVetoTrade = async (trade) => {
    const vetoThreshold = leagueData?.tradeSettings?.vetoThreshold ?? 3;
    const vetoesCount = (trade.vetoes || []).length;
    if (await confirm({ title: 'Veto this trade?', body: `${vetoesCount + 1} of ${vetoThreshold} votes`, confirmLabel: 'Veto', tone: 'danger' })) {
      try {
        await vetoTrade(activeLeagueId, trade.id, currentUser.uid);
        toast("Veto counted");
        fetchLeagueDetails();
      } catch (err) {
        console.error(err);
        toast(userErrorMessage(err, "Couldn't veto. Try again."), { tone: 'error' });
      }
    }
  };

  const handleCancelTrade = async (trade) => {
    if (!(await confirm({ title: 'Cancel this trade?', confirmLabel: 'Cancel trade', cancelLabel: 'Keep', tone: 'danger' }))) return;
    try {
      await cancelTradeProposal(activeLeagueId, trade.id, currentUser.uid);
      toast("Trade cancelled");
      fetchLeagueDetails();
    } catch (err) {
      console.error(err);
      toast(userErrorMessage(err, "Couldn't cancel trade. Try again."), { tone: 'error' });
    }
  };

  const handleCancelClaim = async (claim, addP) => {
    if (await confirm({ title: `Cancel claim for ${addP.name}?`, confirmLabel: 'Cancel claim', cancelLabel: 'Keep', tone: 'danger' })) {
      try {
        await cancelWaiverClaim(activeLeagueId, myTeam.id, currentUser.uid, claim.playerId);
        fetchLeagueDetails();
      } catch (err) {
        console.error(err);
        toast(userErrorMessage(err, "Couldn't cancel claim. Try again."), { tone: 'error' });
      }
    }
  };

  const closeAcceptDrops = () => {
    setAcceptTradeTarget(null);
    setReceiverDrops([]);
  };

  const handleAcceptWithDrops = async () => {
    if (acceptSubmitting) return;
    setAcceptSubmitting(true);
    try {
      await respondToTrade(activeLeagueId, acceptTradeTarget.id, currentUser.uid, 'accept', receiverDrops);
      toast("Trade accepted");
      setAcceptTradeTarget(null);
      setReceiverDrops([]);
      fetchLeagueDetails();
    } catch (err) {
      console.error(err);
      toast(userErrorMessage(err, "Couldn't accept trade. Try again."), { tone: 'error' });
    } finally {
      setAcceptSubmitting(false);
    }
  };

  const handleCopyInvite = () => {
    navigator.clipboard.writeText(leagueData.inviteCode).then(() => {
      setInviteCopied(true);
      setTimeout(() => setInviteCopied(false), 2000);
    }).catch((err) => {
      console.error(err);
      toast("Couldn't copy. Try again.", { tone: 'error' });
    });
  };

  // Scoring inputs for the rules form (same state and setters as before).
  const skaterSetters = {
    goals: [skaterGoals, setSkaterGoals],
    assists: [skaterAssists, setSkaterAssists],
    plusMinus: [skaterPlusMinus, setSkaterPlusMinus],
    ppp: [skaterPpp, setSkaterPpp],
    shp: [skaterShp, setSkaterShp],
    sog: [skaterSog, setSkaterSog],
    hits: [skaterHits, setSkaterHits],
    blocks: [skaterBlocks, setSkaterBlocks],
    defensePoints: [skaterDefensePoints, setSkaterDefensePoints],
  };
  const goalieSetters = {
    wins: [goalieWins, setGoalieWins],
    otl: [goalieOtl, setGoalieOtl],
    ga: [goalieGa, setGoalieGa],
    saves: [goalieSaves, setGoalieSaves],
    shutouts: [goalieShutouts, setGoalieShutouts],
  };
  const withState = (fields, setters) => fields.map(f => ({ ...f, val: setters[f.key][0], set: setters[f.key][1] }));

  const rulesForm = (
    <RulesForm
      locked={isDraftScheduled}
      saving={savingSettings}
      onSubmit={handleSaveLeagueSettings}
      matchupWeeksInput={matchupWeeksInput}
      setMatchupWeeksInput={setMatchupWeeksInput}
      roster={[
        { key: 'forwards', label: 'F', name: 'Forwards',
          starters: { val: forwardsStarters, set: setForwardsStarters, min: 1, max: 15 },
          max: { val: forwardsMax, set: setForwardsMax, min: 1, max: 20 } },
        { key: 'defense', label: 'D', name: 'Defense',
          starters: { val: defenseStarters, set: setDefenseStarters, min: 1, max: 10 },
          max: { val: defenseMax, set: setDefenseMax, min: 1, max: 15 } },
        { key: 'goalies', label: 'G', name: 'Goalies',
          starters: { val: goaliesStarters, set: setGoaliesStarters, min: 1, max: 5 },
          max: { val: goaliesMax, set: setGoaliesMax, min: 1, max: 10 } },
      ]}
      benchSize={benchSize}
      setBenchSize={setBenchSize}
      skaters={withState(SKATER_SCORING, skaterSetters)}
      goalies={withState(GOALIE_SCORING, goalieSetters)}
      tradeReviewHours={tradeReviewHours}
      setTradeReviewHours={setTradeReviewHours}
      vetoThreshold={vetoThreshold}
      setVetoThreshold={setVetoThreshold}
      enableVetoes={enableVetoes}
      setEnableVetoes={setEnableVetoes}
      notifyAcceptedTrades={notifyAcceptedTrades}
      setNotifyAcceptedTrades={setNotifyAcceptedTrades}
      isCommissioner={isCommissioner}
    />
  );

  return (
    <div className="flex flex-col gap-4 text-[var(--text-primary)]">
      <h1 className="sr-only">{leagueData.name}</h1>
      {loading && (
        <div className="flex justify-end -mb-2">
          <UpdatingIndicator />
        </div>
      )}

      {initialTab === 'standings' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {(leagueData.playoffs?.status === 'complete' || leagueData.playoffs?.championTeamId) && (
            <CelebrationCard
              title="Champion"
              name={teams.find(t => t.id === leagueData.playoffs?.championTeamId)?.teamName}
              className="lg:col-span-12"
            />
          )}
          <StandingsTable
            rankedTeams={rankedTeams}
            myTeamId={myTeam?.id}
            playoffTeams={Math.min(leagueData.scheduleSettings?.playoffTeams ?? 4, 8)}
            onOpenTeam={t => setRosterTeamId(t.id)}
            className="lg:col-span-7"
          />
          <PlayoffBracket leagueData={leagueData} teams={teams} rankedTeams={rankedTeams} playoffMatchups={playoffMatchups} myTeamId={myTeam?.id} />
        </div>
      )}

      {initialTab === 'transactions' && (
        <MovesView
          activeLeagueId={activeLeagueId}
          leagueData={leagueData}
          teams={teams}
          myTeam={myTeam}
          currentUserId={currentUser?.uid}
          trades={trades}
          waiverClaims={waiverClaims}
          playersMap={playersMap}
          onOpenTradeBuilder={() => setShowProposeModal(true)}
          onAcceptTrade={handleAcceptTrade}
          onRejectTrade={handleRejectTrade}
          onVetoTrade={handleVetoTrade}
          onCancelTrade={handleCancelTrade}
          onCancelClaim={handleCancelClaim}
        />
      )}

      {initialTab === 'schedule' && (
        <ScheduleView activeLeagueId={activeLeagueId} leagueData={leagueData} teams={teams} myTeam={myTeam} />
      )}

      {initialTab === 'activity' && (
        <ActivityView activeLeagueId={activeLeagueId} leagueData={leagueData} teams={teams} />
      )}

      {initialTab === 'draft_recap' && (
        <DraftRecapView activeLeagueId={activeLeagueId} leagueData={leagueData} teams={teams} />
      )}

      {initialTab === 'league_info' && isPending && (
        <TeamsView
          leagueData={leagueData}
          teams={teams}
          myUid={currentUser?.uid}
          inviteCopied={inviteCopied}
          onCopyInvite={handleCopyInvite}
          onOpenTeam={t => setRosterTeamId(t.id)}
        />
      )}

      {initialTab === 'league_info' && (
        <LeagueInfoView leagueData={leagueData} leagueId={activeLeagueId} teams={teams} myUid={currentUser?.uid} />
      )}

      {initialTab === 'manager' && isCommish && (
        <ToolsView
          leagueId={activeLeagueId}
          leagueData={leagueData}
          teams={teams}
          isPending={isPending}
          isDraftUnderway={isDraftUnderway}
          isFull={isFull}
          isDraftScheduled={isDraftScheduled}
          memberCount={memberCount}
          draftDate={draftDate}
          setDraftDate={setDraftDate}
          activating={activating}
          activateError={activateError}
          onActivate={handleActivateLeague}
          onUnschedule={handleUnscheduleDraft}
          randomizing={randomizing}
          onRandomize={handleRandomizeOrder}
          leagueNameInput={leagueNameInput}
          setLeagueNameInput={setLeagueNameInput}
          setLeagueNameStatus={setLeagueNameStatus}
          savingLeagueName={savingLeagueName}
          leagueNameStatus={leagueNameStatus}
          onSaveLeagueName={handleSaveLeagueName}
          inviteCopied={inviteCopied}
          onCopyInvite={handleCopyInvite}
          onDeleteLeague={handleDeleteLeague}
          teamsSaving={teamsSaving}
          onChangeTeamCount={handleChangeTeamCount}
          onRemoveTeam={handleRemoveTeam}
          playoffSaving={playoffSaving}
          onSavePlayoffTeams={handleSavePlayoffTeams}
          rulesForm={rulesForm}
          onOpenTeam={t => setRosterTeamId(t.id)}
          onOwnerNameSaved={fetchLeagueDetails}
        />
      )}

      <TeamRosterSheet
        leagueId={activeLeagueId}
        league={leagueData}
        team={teams.find(t => t.id === rosterTeamId) || null}
        myTeam={myTeam}
        onClose={() => setRosterTeamId(null)}
        onTradeSent={fetchLeagueDetails}
      />

      <TradeBuilder
        open={showProposeModal && !!myTeam}
        onClose={() => setShowProposeModal(false)}
        leagueData={leagueData}
        teams={teams}
        myTeam={myTeam}
        playersMap={playersMap}
        tradePartnerId={tradePartnerId}
        setTradePartnerId={setTradePartnerId}
        tradeSends={tradeSends}
        setTradeSends={setTradeSends}
        tradeReceives={tradeReceives}
        setTradeReceives={setTradeReceives}
        proposerDrops={proposerDrops}
        setProposerDrops={setProposerDrops}
        tradeSubmitting={tradeSubmitting}
        onSubmit={handleProposeTrade}
      />

      <AcceptDropsSheet
        trade={acceptTradeTarget}
        myTeam={myTeam}
        leagueData={leagueData}
        playersMap={playersMap}
        required={requiredDropsFor(acceptTradeTarget)}
        receiverDrops={receiverDrops}
        setReceiverDrops={setReceiverDrops}
        submitting={acceptSubmitting}
        onAccept={handleAcceptWithDrops}
        onClose={closeAcceptDrops}
      />
    </div>
  );
}
