import { useState, useEffect, useCallback, useRef, useMemo, lazy, Suspense } from 'react';
import { isOptedOut, setOptOut } from './services/analytics';
import './index.css';
import AuthModal from './components/AuthModal';
import GetStarted from './components/GetStarted';
import AppHeader from './components/shell/AppHeader';
import TabBar from './components/shell/TabBar';
import { LEAGUE_TABS, LEAGUE_LANDING_TAB, resolveDisplayTab } from './components/shell/navigation';
import LeagueNav from './components/shell/LeagueNav';
import DraftBanner from './components/shell/DraftBanner';
import SimulationBar from './components/shell/SimulationBar';
import { LeagueSheet, AccountSheet } from './components/shell/ShellSheets';
import Home from './components/home/Home';
import { helpPath } from './components/help/helpContent';
import ContactSupportSheet from './components/support/ContactSupportSheet';
import { SkeletonRows } from './components/ui/States';
import { useAuth } from './contexts/AuthContext';
import { useTimeTravel } from './contexts/TimeTravelContext';
import { useToast, useConfirm } from './contexts/FeedbackContext';
import { db, functions } from './firebase.js';
import { collection, query, where, getDocsFromServer, doc, getDoc, updateDoc, onSnapshot } from 'firebase/firestore';
import { withRetry } from './services/retry';
import { timeTrace } from './services/perf';
import { readHomeLeagues, saveHomeLeagues } from './services/homeSnapshot';
import { httpsCallable } from 'firebase/functions';
import { getLeagueStage, isPreDraftStage } from './services/leagueStage';
import { setErrorContext } from './services/errorReporting';
import { ErrorBoundary } from './components/ErrorBoundary';

// Every tab a URL path may name ('settings', 'teams', 'league_menu': old names that now open League info).
// 'home' is the base URL '/' (CEO, 2026-12-02): login lands there; other paths still open their page.
const HOME_TAB = 'home';
const VALID_TABS = [HOME_TAB, 'matchup', 'roster', 'players', 'draft_room', ...LEAGUE_TABS, 'settings', 'teams', 'league_menu'];

// Pages outside any league (CEO, 2026-12-04): the help centre (/help, /help/<section>, /help/<section>/<article>;
// public) and Suggestions (/suggestions; signed in only — signed out it goes to '/').
// → { kind: 'help', section, article } | { kind: 'suggestions' } | null
const parseSitePath = (path) => {
  const parts = path.split('/').filter(Boolean);
  if (parts[0] === 'help' && parts.length <= 3) return { kind: 'help', section: parts[1] || null, article: parts[2] || null };
  if (parts[0] === 'suggestions' && parts.length === 1) return { kind: 'suggestions' };
  return null;
};
const sitePath = (page) => (page.kind === 'help' ? helpPath(page) : '/suggestions');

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

// Screens load their code when first opened (Phase 2 speed plan, 2026-12-04): the first download carries only the
// shell and Home. League screens are fetched in the background once a league is open (see the prefetch effect).
const loadMatchup = () => import('./components/Matchup');
const loadRoster = () => import('./components/Roster');
const loadPlayers = () => import('./components/Players');
const loadLeague = () => import('./components/League');
const Matchup = lazy(loadMatchup);
const Roster = lazy(loadRoster);
const Players = lazy(loadPlayers);
const League = lazy(loadLeague);
const DraftRoom = lazy(() => import('./components/DraftRoom'));
const AdminPanel = lazy(() => import('./components/AdminPanel'));
const HelpCenter = lazy(() => import('./components/help/HelpCenter'));
const Suggestions = lazy(() => import('./components/suggestions/Suggestions'));

function ScreenFallback() {
  return <div className="pt-2" aria-busy="true"><SkeletonRows count={8} /></div>;
}

function App() {
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState('login'); // 'login' | 'signup'
  
  // Start on the tab in the address, so a reload stays on its page; '/' (or an unknown path) is Home.
  const [currentTab, setCurrentTab] = useState(() => {
    const tab = window.location.pathname.slice(1);
    return VALID_TABS.includes(tab) ? tab : HOME_TAB;
  });
  // AuthProvider renders App only once auth and the role are known, so a cold load of /admin-console can open it here.
  // (The URL-sync effect runs before the path parser and would otherwise rewrite the address to '/'.)
  const { currentUser, isStaff, logout } = useAuth();
  const [isAdminView, setIsAdminView] = useState(() => Boolean(currentUser && isStaff && window.location.pathname === '/admin-console'));
  // Help centre or Suggestions, when one is open (see parseSitePath). Takes the screen; no league tab bar.
  const [sitePage, setSitePage] = useState(() => parseSitePath(window.location.pathname));
  const [isContactOpen, setIsContactOpen] = useState(false);
  
  const [activeLeagueId, setActiveLeagueId] = useState(localStorage.getItem('pwhl_active_league') || null);
  const [activeLeagueName, setActiveLeagueName] = useState('Select League');
  // Live copy of the active league doc, stamped with its id so a switch never serves the previous league.
  const [liveLeague, setLiveLeague] = useState({ id: null, data: null });
  const [myLeagues, setMyLeagues] = useState([]);
  const [loadingLeagues, setLoadingLeagues] = useState(false);
  // The account the league list was last loaded for (set after each fetch). Until it matches the signed-in user,
  // Home shows loading: loadingLeagues starts false, so right after login Home would see "no leagues" for a moment.
  const [leaguesLoadedFor, setLeaguesLoadedFor] = useState(null);
  const [leaguesError, setLeaguesError] = useState(false);
  
  // Sheets opened from the header and the tab bar
  const [isSwitchMenuOpen, setIsSwitchMenuOpen] = useState(false); // Leagues sheet
  const [isAccountMenuOpen, setIsAccountMenuOpen] = useState(false); // Account sheet (header avatar)
  const [shareUsageData, setShareUsageData] = useState(() => !isOptedOut());
  
  // Shows the inline Get Started screen (create / join), from Home's "Join or start a league" or the switcher.
  const [showGetStarted, setShowGetStarted] = useState(false);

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

  // Helper to sync the state to the URL path
  // Stable: reads nothing from component scope.
  // Home, and every page while no league is open, is '/'.
  const updateUrl = useCallback((adminView, tab, leagueId, page = null) => {
    let path = '/';
    if (page) {
      path = sitePath(page);
    } else if (adminView) {
      path = '/admin-console';
    } else if (leagueId && tab !== HOME_TAB) {
      path = `/${tab}`;
    }
    if (window.location.pathname !== path) {
      window.history.pushState(null, '', path);
    }
  }, []);

  // Helper to parse the current URL path and update the component state
  const parsePathAndSetState = useCallback((path) => {
    if (!currentUser) return;

    const page = parseSitePath(path);
    setSitePage(page);
    if (page) {
      setIsAdminView(false);
      setShowGetStarted(false);
      return;
    }
    
    if (path === '/admin-console') {
      // Admins and the support tier (CEO, 2026-12-04).
      if (isStaff) {
        setIsAdminView(true);
      } else {
        setIsAdminView(false);
        updateUrl(false, currentTab, activeLeagueId);
      }
    } else {
      setIsAdminView(false);
      const tabName = path.slice(1); // strip leading slash
      // '/' and unknown paths are Home.
      setCurrentTab(VALID_TABS.includes(tabName) ? tabName : HOME_TAB);
      if (tabName === HOME_TAB || !VALID_TABS.includes(tabName)) setShowGetStarted(false);
    }
  }, [currentUser, isStaff, currentTab, activeLeagueId, updateUrl]);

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
      setLeaguesLoadedFor(null);
      return;
    }
    setLoadingLeagues(true);
    setLeaguesError(false);
    try {
      const q = query(collection(db, 'fantasy_leagues'), where('members', 'array-contains', currentUser.uid));
      // Retries a slow or dropped read (services/retry.js): a slow first load used to leave Home empty.
      // From the server only: when the server is slow, getDocs answers from the local cache, which on Safari and
      // iPhone is in memory and empty, so a weak connection looked like "no leagues" and cleared the active league.
      const listTrace = timeTrace('league_list');
      const snap = await withRetry(() => getDocsFromServer(q), { label: 'League list' });
      listTrace.stop({ count: snap.size });
      const leagues = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      setMyLeagues(leagues);
      saveHomeLeagues(currentUser.uid, leagues); // Home's first paint next time (services/homeSnapshot.js)
      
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
      setLeaguesLoadedFor(currentUser.uid);
    }
  }, [currentUser, activeLeagueId, handleSetActiveLeague, toast]);

  // Sync state to URL changes
  // Signed out, only Home and the help centre exist; every other path (Suggestions too) goes to '/'.
  useEffect(() => {
    if (!currentUser) {
      const path = sitePage?.kind === 'help' ? sitePath(sitePage) : '/';
      if (window.location.pathname !== path) {
        if (path === '/') window.history.replaceState(null, '', path);
        else window.history.pushState(null, '', path);
      }
      return;
    }
    updateUrl(isAdminView, currentTab, activeLeagueId, sitePage);
  }, [isAdminView, currentTab, activeLeagueId, currentUser, updateUrl, sitePage]);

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
  }, [currentUser, activeLeagueId, isStaff]);

  // Listen for browser back/forward buttons (popstate)
  useEffect(() => {
    const handlePopState = () => {
      // Signed out the parser does nothing, so the help centre's back/forward is read here too.
      setSitePage(parseSitePath(window.location.pathname));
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

  // Once a league is open, fetch the league screens' code in the background, so a tab switch does not wait for it.
  useEffect(() => {
    if (!currentUser || !activeLeagueId) return undefined;
    const run = () => { loadMatchup(); loadRoster(); loadPlayers(); loadLeague(); };
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(run, { timeout: 4000 });
      return () => window.cancelIdleCallback(id);
    }
    const t = setTimeout(run, 1500);
    return () => clearTimeout(t);
  }, [currentUser, activeLeagueId]);

  // After a create or join on the Get Started screen: open the new league on
  // Matchup, which shows the invite code while the league fills.
  // Join opens the league's first tab; create opens LM Tools ('manager'), where the new commissioner
  // sets the league up (CEO, 2026-12-04).
  const handleLeagueReady = useCallback((leagueId, leagueName, tab = 'matchup') => {
    setShowGetStarted(false);
    setCurrentTab(tab);
    handleSetActiveLeague(leagueId, leagueName);
  }, [handleSetActiveLeague]);

  const handleSignOut = async () => {
    await logout();
    setSitePage(null);
    handleSetActiveLeague(null, '');
    setCurrentTab(HOME_TAB); // the next login lands on Home
    setIsAccountMenuOpen(false);
  };

  // The logo: the only way Home (no Home tab, CEO 2026-12-03).
  const handleNavHome = () => {
    setSitePage(null);
    setIsAdminView(false);
    setShowGetStarted(false);
    setIsAccountMenuOpen(false);
    setCurrentTab(HOME_TAB);
  };

  // A link on a Home card makes its league active and opens the page (Matchup, Roster, the draft room…).
  // Help centre, Suggestions, contact tray: from the account sheet, Home's footer and the help pages.
  const openSitePage = (page) => {
    setIsAdminView(false);
    setShowGetStarted(false);
    setIsAccountMenuOpen(false);
    setSitePage(page);
  };
  const openContact = () => {
    setIsAccountMenuOpen(false);
    setIsContactOpen(true);
  };

  const handleOpenLeagueFromHome = (id, name, tab = 'matchup') => {
    setSitePage(null);
    handleSetActiveLeague(id, name);
    setCurrentTab(tab);
  };

  // Active league doc: the live listener's copy for this league, else the list read's copy until it lands.
  const liveActiveData = liveLeague.id === activeLeagueId ? liveLeague.data : null;
  const activeLeagueData = liveActiveData || myLeagues.find(l => l.id === activeLeagueId) || null;
  const headerLeagueName = liveActiveData?.name || activeLeagueName;

  const isCommissioner = activeLeagueData && currentUser && currentUser.uid === activeLeagueData.ownerId;

  const stage = getLeagueStage(activeLeagueData, { now: getSimulatedDate() });
  const preDraft = isPreDraftStage(stage);
  const resolvedTab = resolveDisplayTab(currentTab, preDraft, Boolean(stage), { drafting: stage === 'drafting' });
  // LM Tools is the commissioner's only; anyone else lands on League info.
  const displayTab = resolvedTab === 'manager' && activeLeagueData && !isCommissioner ? LEAGUE_LANDING_TAB : resolvedTab;

  // Suggestions needs an account; signed out the URL effect sends it to '/', and this shows Home meanwhile.
  const activeSitePage = sitePage && (sitePage.kind === 'help' || currentUser) ? sitePage : null;
  const showTabs = Boolean(currentUser && activeLeagueId && !isAdminView && !showGetStarted && !activeSitePage);
  // Home: the landing page for everyone (CEO, 2026-12-02). Signed out it is the only screen; signed in it is where
  // the logo goes, and every screen while no league is open (Home holds "Join or start a league").
  const onHome = !activeSitePage && Boolean(!currentUser || (!isAdminView && !showGetStarted && (displayTab === HOME_TAB || !activeLeagueId)));
  // The league tab bar shows only on a league's own screens, never on Home (CEO, 2026-12-03).
  const showTabBar = showTabs && !onHome;
  const isLeagueTab = LEAGUE_TABS.includes(displayTab);
  // The switcher list, with the active league's live doc in place of its one-off read.
  const sheetLeagues = liveActiveData
    ? myLeagues.map(l => (l.id === activeLeagueId ? { id: l.id, ...liveActiveData } : l))
    : myLeagues;
  // Home shows the list saved on this device until this account's live list has loaded (B3).
  const savedHomeLeagues = useMemo(() => readHomeLeagues(currentUid), [currentUid]);
  // A failed list read keeps the saved list on screen (the card listeners keep retrying on their own).
  const liveListReady = leaguesLoadedFor === currentUid && !leaguesError;
  const homeLeagues = currentUid && !liveListReady && savedHomeLeagues ? savedHomeLeagues : sheetLeagues;
  const simDateStr = getCurrentSimDateStr();
  const simBusy = isDayAdvancing || isSkippingWeek || isTeardownLoading;

  // Where the manager is, for error reports (issue #19). Also the key that resets a screen's error boundary.
  const errorScreen = currentUser && isAdminView && !activeSitePage ? 'admin'
    : activeSitePage ? activeSitePage.kind
      : currentUser && showGetStarted ? 'get_started'
        : onHome ? 'home' : displayTab;
  useEffect(() => {
    setErrorContext({ uid: currentUid || null, screen: errorScreen, leagueId: activeLeagueId || null });
  }, [currentUid, errorScreen, activeLeagueId]);

  const selectTab = (key) => {
    setSitePage(null);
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
        onSignIn={() => { setAuthModalMode('login'); setIsAuthModalOpen(true); }}
        showLeague={Boolean(currentUser && activeLeagueId && !isAdminView && !onHome && !showGetStarted && !activeSitePage)}
        leagueName={headerLeagueName}
        onOpenLeagues={() => setIsSwitchMenuOpen(true)}
        onOpenAccount={() => setIsAccountMenuOpen(true)}
        accountInitial={currentUser?.email ? currentUser.email.charAt(0).toUpperCase() : 'U'}
      />

      {showTabBar && (
        <TabBar currentTab={displayTab} onSelect={selectTab} preDraft={preDraft} />
      )}

      <DraftBanner
        leagueId={activeLeagueId}
        // Not on Home, the draft room, or the Draft home, whose own card already says "Go to draft".
        show={showTabs && activeLeagueData?.status === 'drafting' && !['draft_room', 'matchup', HOME_TAB].includes(displayTab)}
        userId={currentUser?.uid}
        onGoToDraft={() => selectTab('draft_room')}
      />

      {currentUser && isAdminView && !activeSitePage && (
        <ErrorBoundary resetKey={errorScreen}><Suspense fallback={<ScreenFallback />}><AdminPanel /></Suspense></ErrorBoundary>
      )}

      {/* Help centre (public) and Suggestions (signed in). The logo goes Home; breadcrumbs go to the help home. */}
      {activeSitePage && (
        <main className="max-w-3xl mx-auto px-4 pt-4 md:pt-6 pb-[calc(40px+env(safe-area-inset-bottom))] md:pb-10">
          <ErrorBoundary resetKey={errorScreen}>
          <Suspense fallback={<ScreenFallback />}>
          {activeSitePage.kind === 'help' ? (
            <HelpCenter
              route={activeSitePage}
              onNavigate={(to) => setSitePage({ kind: 'help', section: to.section || null, article: to.article || null })}
              signedIn={Boolean(currentUser)}
              onContact={openContact}
              onSuggestions={() => openSitePage({ kind: 'suggestions' })}
              onSignIn={() => { setAuthModalMode('login'); setIsAuthModalOpen(true); }}
            />
          ) : (
            <Suggestions uid={currentUser.uid} />
          )}
          </Suspense>
          </ErrorBoundary>
        </main>
      )}

      {/* "Join or start a league" chosen on Home or in the switcher */}
      {currentUser && !isAdminView && showGetStarted && (
        <div className="py-6 md:py-12 min-h-[calc(100dvh-56px)]">
          <ErrorBoundary resetKey={errorScreen}>
            <GetStarted onLeagueReady={handleLeagueReady} onBack={handleNavHome} />
          </ErrorBoundary>
        </div>
      )}

      {/* Home, at '/'. No tab bar here; the bottom padding clears the iPhone home indicator. */}
      {onHome && (
        <main className="max-w-2xl mx-auto px-4 pt-4 md:pt-6 pb-[calc(40px+env(safe-area-inset-bottom))] md:pb-10">
          <ErrorBoundary resetKey={errorScreen}>
          <Home
            leagues={homeLeagues}
            loading={Boolean(currentUser) && (loadingLeagues || leaguesLoadedFor !== currentUser.uid)}
            error={leaguesError}
            onRetry={fetchUserLeagues}
            activeLeagueId={activeLeagueId}
            uid={currentUser?.uid}
            now={getSimulatedDate()}
            onOpenLeague={handleOpenLeagueFromHome}
            onJoinOrCreate={() => setShowGetStarted(true)}
            onAuth={(mode) => { setAuthModalMode(mode); setIsAuthModalOpen(true); }}
            onHelp={() => openSitePage({ kind: 'help' })}
            onSuggestions={() => openSitePage({ kind: 'suggestions' })}
            onContact={openContact}
          />
          </ErrorBoundary>
        </main>
      )}

      {/* League screens. Bottom padding clears the phone tab bar. */}
      {showTabBar && (
        <main className="max-w-6xl mx-auto px-4 pt-4 md:pt-6 pb-[calc(80px+env(safe-area-inset-bottom))] md:pb-10">
          {isLeagueTab && (
            <LeagueNav
              currentTab={displayTab}
              onSelect={selectTab}
              preDraft={preDraft}
              drafting={stage === 'drafting'}
              isCommissioner={Boolean(isCommissioner)}
              className="mb-4"
            />
          )}

          <ErrorBoundary resetKey={`${errorScreen}:${activeLeagueId || ''}`}>
          <Suspense fallback={<ScreenFallback />}>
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
          {isLeagueTab && (displayTab !== 'manager' || isCommissioner) && (
            <League activeLeagueId={activeLeagueId} initialTab={displayTab} setActiveLeagueId={handleSetActiveLeague} />
          )}
          {displayTab === 'draft_room' && <DraftRoom activeLeagueId={activeLeagueId} setCurrentTab={setCurrentTab} />}
          </Suspense>
          </ErrorBoundary>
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
        canOpenConsole={isStaff}
        isAdminView={isAdminView && !activeSitePage}
        onToggleAdmin={() => { setSitePage(null); setIsAdminView(!(isAdminView && !activeSitePage)); setIsAccountMenuOpen(false); }}
        onHelp={() => openSitePage({ kind: 'help' })}
        onSuggestions={() => openSitePage({ kind: 'suggestions' })}
        onContact={openContact}
        shareUsageData={shareUsageData}
        onShareUsageData={(next) => { setShareUsageData(next); setOptOut(!next); }}
        onSignOut={handleSignOut}
      />

      {currentUser && (
        <ContactSupportSheet
          open={isContactOpen}
          onClose={() => setIsContactOpen(false)}
          uid={currentUser.uid}
          page={window.location.pathname}
          leagueId={activeLeagueId}
        />
      )}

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
