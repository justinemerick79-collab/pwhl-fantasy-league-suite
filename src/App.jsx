import { useState, useEffect, useCallback, useRef } from 'react';
import { isOptedOut, setOptOut } from './services/analytics';
import './index.css';
import AuthModal from './components/AuthModal';
import AdminPanel from './components/AdminPanel';
import GetStarted from './components/GetStarted';
import AppHeader from './components/shell/AppHeader';
import TabBar from './components/shell/TabBar';
import { LEAGUE_TABS, LEAGUE_PAGE_TABS, resolveDisplayTab } from './components/shell/navigation';
import DraftBanner from './components/shell/DraftBanner';
import SimulationBar from './components/shell/SimulationBar';
import { LeagueSheet, AccountSheet } from './components/shell/ShellSheets';
import { Button } from './components/ui/Button';
import { ErrorState, Skeleton } from './components/ui/States';
import { SegmentedControl } from './components/ui/Form';
import { ChevronLeft } from 'lucide-react';
import Matchup from './components/Matchup';
import Roster from './components/Roster';
import Players from './components/Players';
import League from './components/League';
import DraftRoom from './components/DraftRoom';
import { useAuth } from './contexts/AuthContext';
import { useTimeTravel } from './contexts/TimeTravelContext';
import { useToast, useConfirm } from './contexts/FeedbackContext';
import { db, functions } from './firebase.js';
import { collection, query, where, getDocs, doc, getDoc, updateDoc, onSnapshot } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { getLeagueStage, isPreDraftStage } from './services/leagueStage';

// Every tab a URL path may name ('settings' is the old name of League info).
const VALID_TABS = ['matchup', 'roster', 'players', 'draft_room', ...LEAGUE_TABS, 'settings'];

// 'YYYY-MM-DD' (or ISO) → 'Dec 3'. Noon avoids a UTC-midnight day shift.
const shortDate = (str) => {
  const d = new Date(`${String(str).slice(0, 10)}T12:00:00`);
  return isNaN(d) ? String(str) : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};

// The league this account last opened (per account, so a shared device does not mix them up).
const lastLeagueKey = (uid) => `jb_last_league_${uid}`;
const readLastLeague = (uid) => {
  try { return localStorage.getItem(lastLeagueKey(uid)); } catch (e) { return null; }
};
const writeLastLeague = (uid, id) => {
  try { localStorage.setItem(lastLeagueKey(uid), id); } catch (e) { /* storage blocked: default rule still works */ }
};

// createdAt may be a Firestore Timestamp, a Date, an ISO string, a number, or missing (→ oldest).
const createdMs = (league) => {
  const v = league?.createdAt;
  if (!v) return 0;
  if (typeof v === 'number') return v;
  if (typeof v.toMillis === 'function') return v.toMillis();
  if (v instanceof Date) return v.getTime();
  if (typeof v.seconds === 'number') return v.seconds * 1000;
  const ms = Date.parse(v);
  return Number.isNaN(ms) ? 0 : ms;
};

// CEO, 2026-12-01: a league whose draft is live, else the one this account last opened, else the newest.
const pickDefaultLeague = (leagues, uid) => {
  const drafting = leagues.find(l => l.status === 'drafting');
  if (drafting) return drafting;
  const lastId = readLastLeague(uid);
  const last = lastId && leagues.find(l => l.id === lastId);
  if (last) return last;
  return [...leagues].sort((a, b) => createdMs(b) - createdMs(a))[0];
};

function App() {
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState('login'); // 'login' | 'signup'
  
  // Top-Level navigation tabs: 'matchup', 'roster', 'players', 'standings', 'settings', 'manager'
  // Start on the tab in the address, so a reload stays on its page. Starting on 'matchup' made the URL-sync effect
  // write /matchup over the address before the path was parsed (a league is open at once, from localStorage).
  const [currentTab, setCurrentTab] = useState(() => {
    const tab = window.location.pathname.slice(1);
    return VALID_TABS.includes(tab) ? tab : 'matchup';
  });
  const [isAdminView, setIsAdminView] = useState(false);
  
  const [activeLeagueId, setActiveLeagueId] = useState(localStorage.getItem('pwhl_active_league') || null);
  const [activeLeagueName, setActiveLeagueName] = useState('Select League');
  // Live copy of the active league doc, stamped with its id so a switch never serves the previous league.
  const [liveLeague, setLiveLeague] = useState({ id: null, data: null });
  const [myLeagues, setMyLeagues] = useState([]);
  const [loadingLeagues, setLoadingLeagues] = useState(false);
  const [leaguesError, setLeaguesError] = useState(false);
  
  // Sheets opened from the header and the tab bar
  const [isSwitchMenuOpen, setIsSwitchMenuOpen] = useState(false); // Leagues sheet
  const [isAccountMenuOpen, setIsAccountMenuOpen] = useState(false); // Account sheet ("More")
  const [shareUsageData, setShareUsageData] = useState(() => !isOptedOut());
  
  // Shows the inline Get Started screen (create / join) while a league is open.
  // With no league open it always shows.
  const [showGetStarted, setShowGetStarted] = useState(false);

  const { currentUser, isAdmin, logout } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();

  const { simulationState, leagueSimState, activeSeasonName, getSimulatedDate, setActiveLeagueId: setTimeTravelLeagueId } = useTimeTravel();
  const [isDayAdvancing, setIsDayAdvancing] = useState(false);
  const [isSkippingWeek, setIsSkippingWeek] = useState(false);
  const [isTeardownLoading, setIsTeardownLoading] = useState(false);
  const [isSyncingStats, setIsSyncingStats] = useState(false);

  const getDateStr = (date) => {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  };

  const getCurrentSimDateStr = () => {
    // Per-league simulation takes priority
    if (leagueSimState.isSimulation && leagueSimState.simulatedDate) {
      return leagueSimState.simulatedDate.split('T')[0];
    }
    // Fallback to global
    if (simulationState?.current_simulated_date) {
      return simulationState.current_simulated_date.split('T')[0];
    }
    return null;
  };

  const advanceSimulationDate = async (targetDateStr) => {
    // Per-league simulation: write to league doc
    if (leagueSimState.isSimulation && activeLeagueId) {
      const leagueRef = doc(db, "fantasy_leagues", activeLeagueId);
      await updateDoc(leagueRef, { simulatedDate: targetDateStr });
      console.log(`Advanced league ${activeLeagueId} simulation to: ${targetDateStr}`);
    }
    // Always update global simulation state so backend trigger fires
    const simStateRef = doc(db, "admin_settings", "simulation_state");
    await updateDoc(simStateRef, { current_simulated_date: targetDateStr });
    console.log("Advanced global simulation date to:", targetDateStr);
  };

  const handleAdvanceDay = async () => {
    setIsDayAdvancing(true);
    try {
      const currentDateStr = getCurrentSimDateStr();
      let baseDate;
      if (currentDateStr) {
        const [year, month, day] = currentDateStr.split('-').map(Number);
        baseDate = new Date(year, month - 1, day);
      } else {
        baseDate = new Date();
      }
      baseDate.setDate(baseDate.getDate() + 1);
      await advanceSimulationDate(getDateStr(baseDate));
    } catch (err) {
      console.error("Failed to advance simulated date:", err);
      toast("Couldn't change the date. Try again.", { tone: 'error' });
    } finally {
      setIsDayAdvancing(false);
    }
  };

  const handleSkipToEndOfWeek = async () => {
    setIsSkippingWeek(true);
    try {
      // Find the end of the current week from season data
      const currentDateStr = getCurrentSimDateStr();
      if (!currentDateStr) throw new Error("No simulated date set");

      const [year, month, day] = currentDateStr.split('-').map(Number);
      const currentDate = new Date(year, month - 1, day);

      // Try to find the week end from the league's season weeks
      let weekEndStr = null;
      if (activeLeagueData?.season_id) {
        const seasonRef = doc(db, "pwhl_seasons", String(activeLeagueData.season_id));
        const seasonSnap = await getDoc(seasonRef);
        if (seasonSnap.exists() && seasonSnap.data().weeks) {
          const weeks = seasonSnap.data().weeks;
          const matchedWeek = weeks.find(w => {
            const ws = new Date(w.start);
            const we = new Date(w.end);
            return currentDate >= ws && currentDate <= we;
          });
          if (matchedWeek) {
            weekEndStr = matchedWeek.end.split('T')[0];
          }
        }
      }

      // Fallback: advance to next Sunday
      if (!weekEndStr) {
        const daysUntilSunday = (7 - currentDate.getDay()) % 7 || 7;
        const sunday = new Date(currentDate);
        sunday.setDate(sunday.getDate() + daysUntilSunday);
        weekEndStr = getDateStr(sunday);
      }

      await advanceSimulationDate(weekEndStr);
    } catch (err) {
      console.error("Failed to skip to end of week:", err);
      toast("Couldn't change the date. Try again.", { tone: 'error' });
    } finally {
      setIsSkippingWeek(false);
    }
  };

  const handleDeactivateSimulation = async () => {
    const ok = await confirm({
      title: 'End simulation?',
      body: 'Deletes bots and the test league.',
      confirmLabel: 'End simulation',
      tone: 'danger',
    });
    if (!ok) {
      return;
    }
    setIsTeardownLoading(true);
    try {
      const deactivateSimulationFn = httpsCallable(functions, 'deactivateSimulation');
      const res = await deactivateSimulationFn();
      if (res.data?.success) {
        toast('Simulation ended');
        localStorage.removeItem('pwhl_active_league');
        window.location.reload();
      } else {
        throw new Error(res.data?.error || "Unknown error during teardown.");
      }
    } catch (err) {
      console.error("Simulation teardown failed:", err);
      toast("Couldn't end the simulation. Try again.", { tone: 'error' });
    } finally {
      setIsTeardownLoading(false);
    }
  };

  const handleTriggerSimulationDailySync = async () => {
    setIsSyncingStats(true);
    try {
      const triggerFn = httpsCallable(functions, 'triggerSimulationDailySync');
      const res = await triggerFn({ leagueId: activeLeagueId });
      if (res.data?.success) {
        toast(`Stats synced · ${shortDate(res.data.dateStr)}`);
        window.location.reload();
      } else {
        throw new Error(res.data?.error || "Unknown error during daily sync.");
      }
    } catch (err) {
      console.error("Simulation sync failed:", err);
      toast('Sync failed. Try again.', { tone: 'error' });
    } finally {
      setIsSyncingStats(false);
    }
  };

  // Helper to race a promise with a timeout to prevent hanging on cached emulator connections
  const withTimeout = (promise, timeoutMs = 5000) => {
    return Promise.race([
      promise,
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error("Firebase connection timed out. If you recently started/stopped Firebase emulators, please perform a hard refresh (Cmd+Shift+R or Ctrl+F5) to clear the browser's cached connections.")), timeoutMs)
      )
    ]);
  };

  // Helper to sync the state to the URL path
  // Stable: reads nothing from component scope.
  const updateUrl = useCallback((adminView, tab, leagueId) => {
    let path = '/';
    if (adminView) {
      path = '/admin-console';
    } else if (leagueId) {
      path = `/${tab}`;
    }
    if (window.location.pathname !== path) {
      window.history.pushState(null, '', path);
    }
  }, []);

  // Helper to parse the current URL path and update the component state
  const parsePathAndSetState = useCallback((path) => {
    if (!currentUser) return;
    
    if (path === '/admin-console') {
      if (isAdmin) {
        setIsAdminView(true);
      } else {
        setIsAdminView(false);
        updateUrl(false, currentTab, activeLeagueId);
      }
    } else {
      setIsAdminView(false);
      const tabName = path.slice(1); // strip leading slash
      if (VALID_TABS.includes(tabName)) {
        setCurrentTab(tabName);
      } else {
        // Fallback/Default path
        if (activeLeagueId) {
          setCurrentTab('matchup');
        }
      }
    }
  }, [currentUser, isAdmin, currentTab, activeLeagueId, updateUrl]);

  // Load user leagues list
  // The league doc itself arrives through the live listener below.
  const currentUid = currentUser?.uid;
  const handleSetActiveLeague = useCallback((id, name) => {
    setShowGetStarted(false);
    setActiveLeagueId(id);
    // Sync per-league simulation context
    if (setTimeTravelLeagueId) setTimeTravelLeagueId(id);
    if (id) {
      // Bridge key the service layer reads; plus this account's "last opened" for the default rule.
      localStorage.setItem('pwhl_active_league', id);
      if (currentUid) writeLastLeague(currentUid, id);
      setActiveLeagueName(name);
      // Keeps the switcher list current after a rename (League → LM Toolset).
      if (name) setMyLeagues(prev => prev.map(l => (l.id === id && l.name !== name ? { ...l, name } : l)));
    } else {
      localStorage.removeItem('pwhl_active_league');
      setActiveLeagueName('Select League');
    }
    setIsSwitchMenuOpen(false);
  }, [setTimeTravelLeagueId, currentUid]);

  // Which account the first-load league choice has been made for (see fetchUserLeagues).
  const initialPickForRef = useRef(null);
  const fetchUserLeagues = useCallback(async () => {
    if (!currentUser) {
      setMyLeagues([]);
      setLeaguesError(false);
      return;
    }
    setLoadingLeagues(true);
    setLeaguesError(false);
    try {
      const q = query(collection(db, 'fantasy_leagues'), where('members', 'array-contains', currentUser.uid));
      const snap = await withTimeout(getDocs(q), 5000);
      const leagues = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      setMyLeagues(leagues);
      
      if (leagues.length > 0) {
        // The stored league counts only if this account is a member (another account may have used this device).
        let selected = leagues.find(l => l.id === activeLeagueId);

        // First load for this account in this tab: a live draft wins over the remembered league (CEO,
        // 2026-12-01: live drafts first, then last opened, then newest). Later refetches never switch leagues.
        if (initialPickForRef.current !== currentUser.uid) {
          initialPickForRef.current = currentUser.uid;
          const live = leagues.find(l => l.status === 'drafting');
          if (live && selected?.id !== live.id) selected = null;
        }

        if (!selected) {
          selected = pickDefaultLeague(leagues, currentUser.uid);
          handleSetActiveLeague(selected.id, selected.name);
        } else {
          setActiveLeagueName(selected.name);
          writeLastLeague(currentUser.uid, selected.id);
        }
      } else {
        // Clear active league if user is in 0 leagues
        setActiveLeagueId(null);
        localStorage.removeItem('pwhl_active_league');
        setActiveLeagueName('Select League');
      }
    } catch (err) {
      console.error("Error loading leagues:", err);
      setLeaguesError(true);
      if (err.message && err.message.includes("timed out")) {
        toast("Can't reach the server. Reload to try again.", { tone: 'error' });
      }
    } finally {
      setLoadingLeagues(false);
    }
  }, [currentUser, activeLeagueId, handleSetActiveLeague, toast]);

  // Sync state to URL changes
  useEffect(() => {
    if (!currentUser) {
      if (window.location.pathname !== '/') {
        window.history.replaceState(null, '', '/');
      }
      return;
    }
    updateUrl(isAdminView, currentTab, activeLeagueId);
  }, [isAdminView, currentTab, activeLeagueId, currentUser, updateUrl]);

  // Hold the latest parser in a ref. parsePathAndSetState closes over currentTab,
  // so depending on it directly re-ran URL parsing on every tab change — which
  // re-read the URL and overwrote the tab the user had just navigated to. The URL
  // is only ever parsed in response to the URL changing, or to auth/league
  // changes, never in response to our own tab state.
  const parsePathRef = useRef(parsePathAndSetState);
  useEffect(() => {
    parsePathRef.current = parsePathAndSetState;
  }, [parsePathAndSetState]);

  // Handle URL path parsing on initial load and when auth/league context changes
  useEffect(() => {
    if (currentUser) {
      parsePathRef.current(window.location.pathname);
    }
  }, [currentUser, activeLeagueId, isAdmin]);

  // Listen for browser back/forward buttons (popstate)
  useEffect(() => {
    const handlePopState = () => {
      parsePathRef.current(window.location.pathname);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Sync activeLeagueId to Time Travel Context
  useEffect(() => {
    if (setTimeTravelLeagueId) {
      setTimeTravelLeagueId(activeLeagueId);
    }
  }, [activeLeagueId, setTimeTravelLeagueId]);

  useEffect(() => {
    fetchUserLeagues();
  }, [currentUser, activeLeagueId, fetchUserLeagues]);

  // Live active-league doc, so status changes (draft starts or completes, rename) reach the shell at once.
  // State is set only in the snapshot callback; members may read their league (firestore.rules).
  useEffect(() => {
    if (!currentUser || !activeLeagueId) return undefined;
    const unsub = onSnapshot(
      doc(db, 'fantasy_leagues', activeLeagueId),
      (snap) => setLiveLeague({ id: activeLeagueId, data: snap.exists() ? snap.data() : null }),
      (err) => console.error('Active league listener failed:', err),
    );
    return unsub;
  }, [currentUser, activeLeagueId]);

  // After a create or join on the Get Started screen: open the new league on
  // Matchup, which shows the invite code while the league fills.
  const handleLeagueReady = useCallback((leagueId, leagueName) => {
    setShowGetStarted(false);
    setCurrentTab('matchup');
    handleSetActiveLeague(leagueId, leagueName);
  }, [handleSetActiveLeague]);

  const handleSignOut = async () => {
    await logout();
    handleSetActiveLeague(null, '');
    setIsAccountMenuOpen(false);
  };

  // Handler for clicking the brand/home link
  const handleNavHome = () => {
    setIsAdminView(false);
    if (activeLeagueId) {
      setCurrentTab('matchup');
      updateUrl(false, 'matchup', activeLeagueId);
    } else {
      updateUrl(false, 'matchup', null);
    }
  };

  // Active league doc: the live listener's copy for this league, else the list read's copy until it lands.
  const liveActiveData = liveLeague.id === activeLeagueId ? liveLeague.data : null;
  const activeLeagueData = liveActiveData || myLeagues.find(l => l.id === activeLeagueId) || null;
  const headerLeagueName = liveActiveData?.name || activeLeagueName;

  const isCommissioner = activeLeagueData && currentUser && currentUser.uid === activeLeagueData.ownerId;

  const stage = getLeagueStage(activeLeagueData, { now: getSimulatedDate() });
  const preDraft = isPreDraftStage(stage);
  const resolvedTab = resolveDisplayTab(currentTab, preDraft, Boolean(stage), { drafting: stage === 'drafting' });
  // LM Tools is the commissioner's only; anyone else lands on the League menu.
  const displayTab = resolvedTab === 'manager' && activeLeagueData && !isCommissioner ? 'league_menu' : resolvedTab;

  const showTabs = Boolean(currentUser && activeLeagueId && !isAdminView && !showGetStarted);
  const isLeagueTab = LEAGUE_TABS.includes(displayTab);
  const leagueSubTabs = [
    ...(preDraft
      ? [{ value: 'teams', label: 'Teams' }]
      : [{ value: 'standings', label: 'Standings' }, { value: 'transactions', label: 'Moves' }]),
    { value: 'league_menu', label: 'Menu' },
  ];
  // League pages (info, schedule, activity, draft recap, LM Tools) show a back link to the menu instead.
  const isLeaguePage = LEAGUE_PAGE_TABS.includes(displayTab);
  // The switcher list, with the active league's live doc in place of its one-off read.
  const sheetLeagues = liveActiveData
    ? myLeagues.map(l => (l.id === activeLeagueId ? { id: l.id, ...liveActiveData } : l))
    : myLeagues;
  const simDateStr = getCurrentSimDateStr();
  const simBusy = isDayAdvancing || isSkippingWeek || isTeardownLoading;

  const selectTab = (key) => {
    setShowGetStarted(false);
    setIsAccountMenuOpen(false);
    setCurrentTab(key);
  };

  return (
    <div className="min-h-[100dvh] text-[var(--text-primary)] bg-[var(--bg-app)]">

      {(simulationState?.testModeActive || leagueSimState.isSimulation) && (
        <SimulationBar
          label={leagueSimState.isSimulation ? 'League simulation' : 'Simulation'}
          dateText={`${activeSeasonName ? `${activeSeasonName} · ` : ''}${shortDate(simDateStr || new Date().toISOString())}`}
          busy={simBusy}
          syncing={isSyncingStats}
          onAdvanceDay={handleAdvanceDay}
          onSkipWeek={handleSkipToEndOfWeek}
          onSync={handleTriggerSimulationDailySync}
          onEnd={handleDeactivateSimulation}
        />
      )}

      <AppHeader
        onHome={handleNavHome}
        signedIn={!!currentUser}
        showLeague={Boolean(currentUser && activeLeagueId && !isAdminView)}
        leagueName={headerLeagueName}
        onOpenLeagues={() => setIsSwitchMenuOpen(true)}
        onOpenAccount={() => setIsAccountMenuOpen(true)}
        accountInitial={currentUser?.email ? currentUser.email.charAt(0).toUpperCase() : 'U'}
      />

      {showTabs && (
        <TabBar
          currentTab={displayTab}
          onSelect={selectTab}
          onMore={() => setIsAccountMenuOpen(true)}
          moreOpen={isAccountMenuOpen}
          preDraft={preDraft}
        />
      )}

      <DraftBanner
        leagueId={activeLeagueId}
        // Not on the draft room, and not on the Draft home, whose own card already says "Go to draft".
        show={showTabs && activeLeagueData?.status === 'drafting' && displayTab !== 'draft_room' && displayTab !== 'matchup'}
        userId={currentUser?.uid}
        onGoToDraft={() => selectTab('draft_room')}
      />

      {/* Signed out: logo, name, two actions in the thumb zone */}
      {!currentUser && (
        <div className="max-w-sm mx-auto px-4 min-h-[calc(100dvh-56px)] flex flex-col justify-center gap-10 py-10 animate-fade-in">
          <div className="text-center">
            <img src="/brand/jailbreak-logo.png" alt="" className="w-56 sm:w-64 h-auto mx-auto" />
            <h1 className="font-sports text-3xl font-bold tracking-tight leading-tight mt-6">
              Jailbreak Fantasy Hockey
            </h1>
          </div>
          <div className="flex flex-col gap-3 pb-[env(safe-area-inset-bottom)]">
            <Button variant="primary" size="lg" fullWidth onClick={() => { setAuthModalMode('signup'); setIsAuthModalOpen(true); }}>
              Sign up
            </Button>
            <Button variant="secondary" size="lg" fullWidth onClick={() => { setAuthModalMode('login'); setIsAuthModalOpen(true); }}>
              Log in
            </Button>
          </div>
        </div>
      )}

      {currentUser && isAdminView && <AdminPanel />}

      {/* No league open, or "Join or start a league" chosen */}
      {currentUser && !isAdminView && (!activeLeagueId || showGetStarted) && (
        <div className="py-6 md:py-12 min-h-[calc(100dvh-56px)]">
          {loadingLeagues && !activeLeagueId ? (
            <div className="max-w-md mx-auto px-4 flex flex-col gap-3" role="status" aria-label="Loading">
              <Skeleton className="h-8 w-3/4" />
              <Skeleton className="h-12 w-full mt-4" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : leaguesError && !activeLeagueId ? (
            <ErrorState title="Couldn't load your leagues" onRetry={fetchUserLeagues} />
          ) : (
            <GetStarted
              onLeagueReady={handleLeagueReady}
              onBack={activeLeagueId ? () => setShowGetStarted(false) : undefined}
            />
          )}
        </div>
      )}

      {/* League screens. Bottom padding clears the phone tab bar. */}
      {showTabs && (
        <main className="max-w-6xl mx-auto px-4 pt-4 md:pt-6 pb-[calc(80px+env(safe-area-inset-bottom))] md:pb-10">
          {isLeagueTab && isLeaguePage && (
            <button
              type="button"
              onClick={() => selectTab('league_menu')}
              className="mb-3 -ml-2 inline-flex items-center gap-1 min-h-[44px] px-2 rounded-lg text-sm font-semibold
                text-[var(--brand-primary)] hover:bg-[var(--brand-primary-tint)] cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" aria-hidden="true" /> Menu
            </button>
          )}
          {isLeagueTab && !isLeaguePage && (
            <SegmentedControl
              label="League"
              options={leagueSubTabs}
              value={displayTab}
              onChange={selectTab}
              fullWidth
              className="mb-4 md:max-w-md"
            />
          )}

          {displayTab === 'matchup' && <Matchup activeLeagueId={activeLeagueId} setCurrentTab={setCurrentTab} />}
          {displayTab === 'roster' && <Roster activeLeagueId={activeLeagueId} />}
          {displayTab === 'players' && (
            <Players
              activeLeagueId={activeLeagueId}
              onProposeTrade={(_targetPlayer) => {
                setCurrentTab('transactions');
              }}
            />
          )}
          {displayTab === 'teams' && <League activeLeagueId={activeLeagueId} initialTab="teams" setActiveLeagueId={handleSetActiveLeague} />}
          {displayTab === 'standings' && <League activeLeagueId={activeLeagueId} initialTab="standings" setActiveLeagueId={handleSetActiveLeague} />}
          {displayTab === 'transactions' && <League activeLeagueId={activeLeagueId} initialTab="transactions" setActiveLeagueId={handleSetActiveLeague} />}
          {['league_menu', 'league_info', 'schedule', 'activity', 'draft_recap'].includes(displayTab) && (
            <League activeLeagueId={activeLeagueId} initialTab={displayTab} setActiveLeagueId={handleSetActiveLeague} onNavigate={selectTab} />
          )}
          {displayTab === 'manager' && isCommissioner && <League activeLeagueId={activeLeagueId} initialTab="manager" setActiveLeagueId={handleSetActiveLeague} />}
          {displayTab === 'draft_room' && <DraftRoom activeLeagueId={activeLeagueId} setCurrentTab={setCurrentTab} />}
        </main>
      )}

      <LeagueSheet
        open={isSwitchMenuOpen}
        onClose={() => setIsSwitchMenuOpen(false)}
        leagues={sheetLeagues}
        activeLeagueId={activeLeagueId}
        now={getSimulatedDate()}
        onSelect={(id, name) => { setShowGetStarted(false); handleSetActiveLeague(id, name); }}
        onAddLeague={() => { setShowGetStarted(true); setIsSwitchMenuOpen(false); }}
      />

      <AccountSheet
        open={isAccountMenuOpen}
        onClose={() => setIsAccountMenuOpen(false)}
        email={currentUser?.email}
        isAdmin={isAdmin}
        isAdminView={isAdminView}
        onToggleAdmin={() => { setIsAdminView(!isAdminView); setIsAccountMenuOpen(false); }}
        shareUsageData={shareUsageData}
        onShareUsageData={(next) => { setShareUsageData(next); setOptOut(!next); }}
        onSignOut={handleSignOut}
      />

      <AuthModal
        key={`${authModalMode}-${isAuthModalOpen}`}
        initialMode={authModalMode}
        isOpen={isAuthModalOpen}
        onClose={() => { setIsAuthModalOpen(false); fetchUserLeagues(); }}
      />
    </div>
  );
}

export default App;
