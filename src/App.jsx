import { useState, useEffect, useCallback, useRef } from 'react';
import { isOptedOut, setOptOut } from './services/analytics';
import './index.css';
import AuthModal from './components/AuthModal';
import AdminPanel from './components/AdminPanel';
import GetStarted from './components/GetStarted';
import AppHeader from './components/shell/AppHeader';
import TabBar from './components/shell/TabBar';
import { LEAGUE_TABS } from './components/shell/navigation';
import SimulationBar from './components/shell/SimulationBar';
import { LeagueSheet, AccountSheet } from './components/shell/ShellSheets';
import { Button } from './components/ui/Button';
import { ErrorState, Skeleton } from './components/ui/States';
import { SegmentedControl } from './components/ui/Form';
import Matchup from './components/Matchup';
import Roster from './components/Roster';
import Players from './components/Players';
import League from './components/League';
import DraftRoom from './components/DraftRoom';
import { useAuth } from './contexts/AuthContext';
import { useTimeTravel } from './contexts/TimeTravelContext';
import { useToast, useConfirm } from './contexts/FeedbackContext';
import { db, functions } from './firebase.js';
import { collection, query, where, getDocs, doc, getDoc, updateDoc } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';

// 'YYYY-MM-DD' (or ISO) → 'Dec 3'. Noon avoids a UTC-midnight day shift.
const shortDate = (str) => {
  const d = new Date(`${String(str).slice(0, 10)}T12:00:00`);
  return isNaN(d) ? String(str) : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};

function App() {
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState('login'); // 'login' | 'signup'
  
  // Top-Level navigation tabs: 'matchup', 'roster', 'players', 'standings', 'settings', 'manager'
  const [currentTab, setCurrentTab] = useState('matchup'); 
  const [isAdminView, setIsAdminView] = useState(false);
  
  const [activeLeagueId, setActiveLeagueId] = useState(localStorage.getItem('pwhl_active_league') || null);
  const [activeLeagueName, setActiveLeagueName] = useState('Select League');
  const [activeLeagueData, setActiveLeagueData] = useState(null);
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

  const { simulationState, leagueSimState, activeSeasonName, setActiveLeagueId: setTimeTravelLeagueId } = useTimeTravel();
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
      const validTabs = ['matchup', 'roster', 'players', 'standings', 'transactions', 'settings', 'manager', 'draft_room'];
      if (validTabs.includes(tabName)) {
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
  const handleSetActiveLeague = useCallback(async (id, name) => {
    setShowGetStarted(false);
    setActiveLeagueId(id);
    // Sync per-league simulation context
    if (setTimeTravelLeagueId) setTimeTravelLeagueId(id);
    if (id) {
      localStorage.setItem('pwhl_active_league', id);
      setActiveLeagueName(name);
      // Keeps the switcher list current after a rename (League → LM Toolset).
      if (name) setMyLeagues(prev => prev.map(l => (l.id === id && l.name !== name ? { ...l, name } : l)));
      try {
        const lSnap = await withTimeout(getDoc(doc(db, 'fantasy_leagues', id)), 5000);
        if (lSnap.exists()) {
          setActiveLeagueData(lSnap.data());
        }
      } catch (e) {
        console.error(e);
        if (e.message && e.message.includes("timed out")) {
          toast("Can't reach the server. Reload to try again.", { tone: 'error' });
        }
      }
    } else {
      localStorage.removeItem('pwhl_active_league');
      setActiveLeagueName('Select League');
      setActiveLeagueData(null);
    }
    setIsSwitchMenuOpen(false);
  }, [setTimeTravelLeagueId, toast]);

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
        let selected = leagues.find(l => l.id === activeLeagueId);
        
        // Auto-Active Default: If no active league is set, automatically default to the first league
        if (!selected) {
          selected = leagues[0];
          handleSetActiveLeague(selected.id, selected.name);
        } else {
          setActiveLeagueName(selected.name);
          setActiveLeagueData(selected);
        }
      } else {
        // Clear active league if user is in 0 leagues
        setActiveLeagueId(null);
        localStorage.removeItem('pwhl_active_league');
        setActiveLeagueName('Select League');
        setActiveLeagueData(null);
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

  const isCommissioner = activeLeagueData && currentUser && currentUser.uid === activeLeagueData.ownerId;

  const showTabs = Boolean(currentUser && activeLeagueId && !isAdminView && !showGetStarted);
  const isLeagueTab = LEAGUE_TABS.includes(currentTab);
  const leagueSubTabs = [
    { value: 'standings', label: 'Standings' },
    { value: 'transactions', label: 'Moves' },
    { value: 'settings', label: 'Settings' },
    ...(isCommissioner ? [{ value: 'manager', label: 'Tools' }] : []),
  ];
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
        leagueName={activeLeagueName}
        onOpenLeagues={() => setIsSwitchMenuOpen(true)}
        onOpenAccount={() => setIsAccountMenuOpen(true)}
        accountInitial={currentUser?.email ? currentUser.email.charAt(0).toUpperCase() : 'U'}
      />

      {showTabs && (
        <TabBar
          currentTab={currentTab}
          onSelect={selectTab}
          onMore={() => setIsAccountMenuOpen(true)}
          moreOpen={isAccountMenuOpen}
        />
      )}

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
          {isLeagueTab && (
            <SegmentedControl
              label="League"
              options={leagueSubTabs}
              value={currentTab}
              onChange={selectTab}
              fullWidth
              className="mb-4 md:max-w-md"
            />
          )}

          {currentTab === 'matchup' && <Matchup activeLeagueId={activeLeagueId} setCurrentTab={setCurrentTab} />}
          {currentTab === 'roster' && <Roster activeLeagueId={activeLeagueId} />}
          {currentTab === 'players' && (
            <Players
              activeLeagueId={activeLeagueId}
              onProposeTrade={(_targetPlayer) => {
                setCurrentTab('transactions');
              }}
            />
          )}
          {currentTab === 'standings' && <League activeLeagueId={activeLeagueId} initialTab="standings" setActiveLeagueId={handleSetActiveLeague} />}
          {currentTab === 'transactions' && <League activeLeagueId={activeLeagueId} initialTab="transactions" setActiveLeagueId={handleSetActiveLeague} />}
          {currentTab === 'settings' && <League activeLeagueId={activeLeagueId} initialTab="schedule" setActiveLeagueId={handleSetActiveLeague} />}
          {currentTab === 'manager' && isCommissioner && <League activeLeagueId={activeLeagueId} initialTab="manager" setActiveLeagueId={handleSetActiveLeague} />}
          {currentTab === 'draft_room' && <DraftRoom activeLeagueId={activeLeagueId} setCurrentTab={setCurrentTab} />}
        </main>
      )}

      <LeagueSheet
        open={isSwitchMenuOpen}
        onClose={() => setIsSwitchMenuOpen(false)}
        leagues={myLeagues}
        activeLeagueId={activeLeagueId}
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
