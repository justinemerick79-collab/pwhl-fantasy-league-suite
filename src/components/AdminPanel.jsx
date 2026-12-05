import { useState, useEffect } from 'react';
import { db, functions } from '../firebase';
import { collection, getDocs, doc, updateDoc, onSnapshot, setDoc } from 'firebase/firestore';
import { autoGenerateMissingWeeks } from '../services/pwhlService';
import DataHub from './DataHub';
import { useTimeTravel } from '../contexts/TimeTravelContext';
import { httpsCallable } from 'firebase/functions';
import { useToast, useConfirm } from '../contexts/FeedbackContext';
import { Button } from './ui/Button';
import { SegmentedControl, TextField } from './ui/Form';
import { StatusPill } from './ui/StatusPill';
import { ErrorState, Skeleton } from './ui/States';
import AdminCard from './admin/AdminCard';
import SeasonSelect from './admin/SeasonSelect';
import UsersList from './admin/UsersList';
import LogoReportsCard from './admin/LogoReportsCard';
import ClientErrorsCard from './admin/ClientErrorsCard';
import NameReportsCard from './admin/NameReportsCard';
import SupportRequests from './admin/SupportRequests';
import SuggestionsAdmin from './admin/SuggestionsAdmin';
import { useAuth } from '../contexts/AuthContext';

// The owner account's role cannot be changed here. AuthContext does not expose an owner flag yet (AD-10).
const OWNER_EMAIL = 'justinemerick79@gmail.com';

// 'YYYY-MM-DD' (or ISO) → 'Dec 6'. Noon avoids a UTC-midnight day shift.
const shortDate = (str) => {
  const d = new Date(`${String(str).slice(0, 10)}T12:00:00`);
  return isNaN(d) ? String(str) : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};

export default function AdminPanel() {
  const toast = useToast();
  const confirm = useConfirm();
  // Admins see Controls, Data and Customer Support; the support tier only Data and Customer Support (CEO, 2026-12-04).
  const { isAdmin } = useAuth();
  const [mainTab, setMainTab] = useState(isAdmin ? 'controls' : 'support'); // 'controls' | 'datahub' | 'support'
  const [supportView, setSupportView] = useState('requests'); // 'requests' | 'suggestions'
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(isAdmin);
  const [error, setError] = useState('');
  
  const [syncLog, setSyncLog] = useState('');
  const [isSyncing, setIsSyncing] = useState(false);
  const [newsLog, setNewsLog] = useState('');
  const [isRefreshingNews, setIsRefreshingNews] = useState(false);
  const [logoLog, setLogoLog] = useState('');
  const [isCheckingLogos, setIsCheckingLogos] = useState(false);
  const [isCheckingNames, setIsCheckingNames] = useState(false);
  
  const [seasons, setSeasons] = useState([]);
  const [syncTargetSeason, setSyncTargetSeason] = useState('all');

  const [isSimulating, setIsSimulating] = useState(false);
  const [simLog, setSimLog] = useState('');

  const [simulationState, setSimulationState] = useState({
    testModeActive: false,
    current_simulated_date: '',
    active_test_league_id: ''
  });
  const [jumpDate, setJumpDate] = useState('');
  const [isUpdatingDate, setIsUpdatingDate] = useState(false);

  const { activeSeasonId } = useTimeTravel();
  const [localActiveSeasonId, setLocalActiveSeasonId] = useState('5');
  const [isApplyingSeason, setIsApplyingSeason] = useState(false);

  const [projectionsSeasonId, setProjectionsSeasonId] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [projectionsLog, setProjectionsLog] = useState('');

  // Automatically generate missing calendar weeks for existing seasons on mount
  useEffect(() => {
    if (!isAdmin) return; // writes pwhl_seasons, which only admins may
    autoGenerateMissingWeeks().then((count) => {
      if (count > 0) {
        console.log(`[Admin] Automatically generated missing calendar weeks for ${count} seasons.`);
      }
    }).catch(console.error);
  }, [isAdmin]);

  useEffect(() => {
    if (activeSeasonId) {
      setLocalActiveSeasonId(activeSeasonId);
    }
  }, [activeSeasonId]);

  // The projections dropdown starts on the app's active season (not the first season in the list,
  // which after a reload silently pointed Generate Projections at "2027 Playoffs").
  const selectedProjectionsSeasonId = projectionsSeasonId || String(activeSeasonId || seasons[0]?.season_id || '');

  const handleApplyActiveSeason = async () => {
    const selected = seasons.find(s => String(s.season_id) === String(localActiveSeasonId));
    const sName = selected ? selected.season_name : `Season ${localActiveSeasonId}`;
    const ok = await confirm({ title: `Make ${sName} the active season?`, confirmLabel: 'Apply' });
    if (!ok) return;
    setIsApplyingSeason(true);
    try {
      await setDoc(doc(db, 'app_settings', 'active_season'), {
        active_season_id: localActiveSeasonId,
        active_season_name: sName
      }, { merge: true });
      
      toast('Active season set');
    } catch (err) {
      toast("Couldn't change the season. Try again.", { tone: 'error' });
      console.error("Active Season Save Error:", err);
    } finally {
      setIsApplyingSeason(false);
    }
  };

  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, "admin_settings", "simulation_state"), 
      (docSnap) => {
        if (docSnap.exists()) {
          const data = docSnap.data();
          setSimulationState(data);
          if (data.current_simulated_date) {
            setJumpDate(data.current_simulated_date);
          }
        }
      },
      (err) => {
        console.warn("Time Machine subscription error (doc may not exist or permission denied):", err);
      }
    );
    return () => unsub();
  }, []);

  useEffect(() => {
    async function getDocsWithTimeout(colRef, timeoutMs = 5000) {
      return Promise.race([
        getDocs(colRef),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error("Connection timed out. This often happens if the browser is using a cached connection to a non-running Firestore emulator.")), timeoutMs)
        )
      ]);
    }

    async function fetchUsersAndSeasons() {
      try {
        const querySnapshot = await getDocsWithTimeout(collection(db, "users"), 5000);
        const usersList = querySnapshot.docs.map(doc => ({
          id: doc.id,
          ...doc.data()
        }));
        setUsers(usersList);
        
        const seasonsSnap = await getDocsWithTimeout(collection(db, 'pwhl_seasons'), 5000);
        const seasonList = seasonsSnap.docs.map(d => ({id: d.id, ...d.data()}));
        seasonList.sort((a, b) => new Date(b.start_date) - new Date(a.start_date));
        setSeasons(seasonList);
      } catch (err) {
        console.error("[AdminPanel] fetchUsersAndSeasons error:", err);
        if (err.message && err.message.includes("Connection timed out")) {
          setError('Connection timed out. Hard-refresh the page.');
        } else {
          setError('Could not load users. Check admin access.');
        }
      } finally {
        setLoading(false);
      }
    }
    // Users and seasons feed the Controls tab, which only admins have (support staff may not read users).
    if (isAdmin) fetchUsersAndSeasons();
  }, [isAdmin]);

  // users/{uid}.role: 'user' (manager) · 'support' (Admin console: Data and Customer Support only) · 'admin'.
  async function changeRole(userId, newRole, email) {
    const titles = {
      admin: { title: `Make ${email} an admin?`, confirmLabel: 'Make admin' },
      support: { title: `Make ${email} support staff?`, body: 'They can open the Admin console with only Data and Customer Support.', confirmLabel: 'Make support' },
      user: { title: `Make ${email} a manager only?`, body: 'They lose Admin console access.', confirmLabel: 'Remove access', tone: 'danger' },
    };
    const ok = await confirm(titles[newRole]);
    if (!ok) return;
    try {
      await updateDoc(doc(db, "users", userId), { role: newRole });
      setUsers(users.map(user => 
        user.id === userId ? { ...user, role: newRole } : user
      ));
    } catch (err) {
      console.error(err);
      toast("Couldn't change the role. Try again.", { tone: 'error' });
    }
  }

  async function handleSync() {
    setIsSyncing(true);
    setSyncLog(`Starting Sync for ${syncTargetSeason === 'all' ? 'All Seasons' : 'Season ' + syncTargetSeason}...`);
    try {
      // Runs on the server (functions/dataSync.js), so it works on the deployed site.
      setSyncLog(prev => prev + '\nRunning on the server — this can take a few minutes...');
      const res = await httpsCallable(functions, 'runDataSync', { timeout: 1800000 })({ seasonId: syncTargetSeason });
      setSyncLog(prev => prev + '\n' + (res.data?.log || []).join('\n'));
      toast('Sync done');
    } catch (err) {
      setSyncLog(prev => prev + '\nError: ' + err.message);
      console.error(err);
      toast("Couldn't sync. Try again.", { tone: 'error' });
    } finally {
      setIsSyncing(false);
    }
  }

  async function handleStartTestSeason() {
    setIsSimulating(true);
    setSimLog('Triggering backend initialization...');
    try {
      const initializeTestEnvironment = httpsCallable(functions, 'initializeTestEnvironment');
      const res = await initializeTestEnvironment();
      
      if (res.data?.success) {
        const newLeagueId = res.data.active_test_league_id;
        setSimLog(`Success! Test League Created: ${newLeagueId}`);
        toast('Sandbox ready');
        localStorage.setItem('pwhl_active_league', newLeagueId);
        window.location.reload();
      } else {
        throw new Error(res.data?.error || 'Failed to initialize test environment.');
      }
    } catch (err) {
      setSimLog(`Error: ${err.message}`);
      toast("Couldn't start the sandbox. Try again.", { tone: 'error' });
      console.error("Simulation Initialization Error:", err);
    } finally {
      setIsSimulating(false);
    }
  }

  async function handleJumpToDate() {
    if (!jumpDate) return; // the Jump button is disabled without a date
    const ok = await confirm({
      title: 'Set the clock for all leagues?',
      body: shortDate(jumpDate),
      confirmLabel: 'Set clock',
    });
    if (!ok) return;
    setIsUpdatingDate(true);
    try {
      const simStateRef = doc(db, "admin_settings", "simulation_state");
      await setDoc(simStateRef, {
        testModeActive: true,
        current_simulated_date: jumpDate
      }, { merge: true });
      toast(`Clock set to ${shortDate(jumpDate)}`);
    } catch (err) {
      toast("Couldn't set the clock. Try again.", { tone: 'error' });
      console.error(err);
    } finally {
      setIsUpdatingDate(false);
    }
  }

  // Home news (functions/news.js). The server also runs this every 30 minutes.
  const handleRefreshNews = async () => {
    setIsRefreshingNews(true);
    try {
      const res = await httpsCallable(functions, 'runNewsSync', { timeout: 120000 })();
      const { added = 0, updated = 0, removed = 0, errors = {} } = res.data || {};
      const failed = Object.entries(errors).map(([source, msg]) => `${source}: ${msg}`);
      setNewsLog([`${added} new, ${updated} updated, ${removed} removed.`, ...failed].join('\n'));
    } catch (err) {
      setNewsLog(`Error: ${err.message}`);
    } finally {
      setIsRefreshingNews(false);
    }
  };

  // Team logos (functions/teamLogos.js#rescanTeamLogos): one safety check over every stored logo image.
  const handleCheckLogos = async () => {
    setIsCheckingLogos(true);
    try {
      const res = await httpsCallable(functions, 'rescanTeamLogos', { timeout: 540000 })();
      const { images = 0, passed = 0, refused = 0, missingFile = 0, unchecked = 0, refusedTeams = [] } = res.data || {};
      setLogoLog([
        `${images} image logos: ${passed} passed, ${refused} reset to initials, ${missingFile} missing file, ${unchecked} not checked.`,
        ...refusedTeams.map(t => `Reset: league ${t.leagueId}, team ${t.teamId} (${t.blocked.join(', ')})`),
        unchecked ? 'Some logos could not be checked. Run it again later.' : '',
      ].filter(Boolean).join('\n'));
    } catch (err) {
      setLogoLog(`Error: ${err.message}`);
    } finally {
      setIsCheckingLogos(false);
    }
  };

  // Team and league names (functions/teamNames.js#rescanNames): a preview first, then the reset after a confirm.
  // The server keeps each old name in name_resets, so a wrong reset can be undone by hand.
  const handleCheckNames = async () => {
    setIsCheckingNames(true);
    try {
      const rescan = httpsCallable(functions, 'rescanNames', { timeout: 300000 });
      const found = (await rescan({ preview: true })).data || {};
      const list = (found.reset || []).map(r => `${r.kind === 'league' ? 'League' : 'Team'} "${r.oldName}" → "${r.newName}"`);
      const head = `Names: ${found.leagues || 0} leagues, ${found.teams || 0} teams checked.`;
      if (!list.length) {
        setLogoLog(`${head} No names to reset.`);
        return;
      }
      setLogoLog([`${head} To reset:`, ...list].join('\n'));
      const ok = await confirm({
        title: `Reset ${list.length} ${list.length === 1 ? 'name' : 'names'}?`,
        body: [...list.slice(0, 6), list.length > 6 ? `…and ${list.length - 6} more (see the log)` : '', 'Old names are saved.'].filter(Boolean).join('\n'),
        confirmLabel: 'Reset',
        tone: 'danger',
      });
      if (!ok) {
        setLogoLog([`${head} Not reset:`, ...list].join('\n'));
        return;
      }
      const done = (await rescan({})).data || {};
      setLogoLog([
        `${head} Reset ${done.leaguesReset || 0} league, ${done.teamsReset || 0} team names.`,
        ...(done.reset || []).map(r => `${r.kind === 'league' ? 'League' : 'Team'} "${r.oldName}" → "${r.newName}"`),
      ].join('\n'));
    } catch (err) {
      setLogoLog(`Error: ${err.message}`);
    } finally {
      setIsCheckingNames(false);
    }
  };

  const handleExternalSync = async () => {
    setIsProcessing(true);
    setProjectionsLog('Syncing outside-league stats (NCAA, SDHL, Olympics)... about 3 minutes.');
    try {
      const res = await httpsCallable(functions, 'runExternalSync', { timeout: 540000 })({ scope: 'all' });
      const { rows, errors, log = [] } = res.data || {};
      setProjectionsLog(`Outside stats: ${rows} rows saved, ${errors} page error(s).\n${log.filter(l => /failed|kept/.test(l)).join('\n')}`.trim());
    } catch (err) {
      setProjectionsLog(`Error: ${err.message}`);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleGenerateProjections = async () => {
    if (!selectedProjectionsSeasonId) {
      toast('Pick a season first.', { tone: 'error' });
      return;
    }
    setIsProcessing(true);
    setProjectionsLog('Running projections engine...');
    try {
      // One engine, on the server (functions/projections). There is no browser fallback: a
      // failure shows its error instead of silently writing different numbers.
      const res = await httpsCallable(functions, 'generateSeasonProjections', { timeout: 300000 })({ seasonId: selectedProjectionsSeasonId });
      const resData = res.data;
      if (resData?.success) {
        const { processedCount, baselines, linked, unmatchedDraftees = [], draftedNotOnRoster = [], ambiguousCount = 0 } = resData;
        const gaps = (unmatchedDraftees.length ? `\nDraftees with no PWHL player yet: ${unmatchedDraftees.map(d => d.name).join(', ')}` : '')
          + (draftedNotOnRoster.length ? `\nDrafted but on no roster (free agent, projected 0): ${draftedNotOnRoster.map(d => `${d.name}${d.playingElsewhere ? ` — playing in ${d.playingElsewhere}` : ' — not playing elsewhere'}`).join('; ')}` : '');
        const successMsg = `Successfully processed ${processedCount} players (${linked} linked to outside data or a draft pick, ${ambiguousCount} ambiguous names).\nBaselines - F: ${baselines.forward}, D: ${baselines.defense}, G: ${baselines.goalie}${gaps}`;
        setProjectionsLog(successMsg);
        toast('Projections saved');
      } else {
        throw new Error(resData?.error || 'Failed to generate projections.');
      }
    } catch (err) {
      setProjectionsLog(`Error: ${err.message}`);
      toast("Couldn't make projections. Try again.", { tone: 'error' });
      console.error("Projections Generation Error:", err);
    } finally {
      setIsProcessing(false);
    }
  };

  const page = 'max-w-[1240px] mx-auto px-4 sm:px-6 py-6 flex flex-col gap-6';

  if (loading) {
    return (
      <div className={page} role="status" aria-label="Loading">
        <Skeleton className="h-8 w-32" />
        <Skeleton className="h-12 w-56" />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[0, 1, 2, 3].map(i => <Skeleton key={i} className="h-44" />)}
        </div>
      </div>
    );
  }

  const simulatedLabel = simulationState.testModeActive && simulationState.current_simulated_date
    ? simulationState.current_simulated_date
    : 'Real clock';

  return (
    <div className={page}>
      <div className="flex flex-col gap-4">
        <h1 className="font-sports text-2xl font-bold text-[var(--text-primary)]">Admin</h1>
        <SegmentedControl
          label="Admin section"
          options={[
            ...(isAdmin ? [{ value: 'controls', label: 'Controls' }] : []),
            { value: 'datahub', label: 'Data' },
            { value: 'support', label: 'Customer Support' },
          ]}
          value={mainTab}
          onChange={setMainTab}
          className="self-start"
        />
      </div>

      {error && <ErrorState title={error} className="py-6" />}

      {mainTab === 'controls' && isAdmin && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
          <AdminCard
            title="Data pipeline"
            log={syncLog}
            logPlaceholder="No runs yet"
            logTone={syncLog.includes('\nError:') ? 'danger' : 'neutral'}
          >
            <div className="flex flex-col sm:flex-row sm:items-end gap-3">
              <SeasonSelect
                className="flex-1"
                value={syncTargetSeason}
                onChange={setSyncTargetSeason}
                seasons={seasons}
                includeAll
              />
              <Button variant="primary" onClick={handleSync} loading={isSyncing}>
                {isSyncing ? 'Syncing…' : 'Sync'}
              </Button>
            </div>
          </AdminCard>

          <AdminCard
            title="News"
            hint="Home news. Refreshes every 30 minutes."
            log={newsLog}
            logPlaceholder="No runs yet"
            logTone={newsLog.startsWith('Error') || newsLog.includes(': ') ? 'danger' : 'neutral'}
          >
            <Button onClick={handleRefreshNews} loading={isRefreshingNews} className="self-start">
              {isRefreshingNews ? 'Refreshing…' : 'Refresh news'}
            </Button>
          </AdminCard>

          <AdminCard
            title="Team names and logos"
            hint="Checks every saved name and logo. A refused one gets a default name or initials."
            log={logoLog}
            logPlaceholder="No runs yet"
            logTone={logoLog.startsWith('Error') || logoLog.includes('not be checked') ? 'danger' : 'neutral'}
          >
            <div className="flex flex-wrap gap-2">
              <Button onClick={handleCheckLogos} loading={isCheckingLogos} disabled={isCheckingNames}>
                {isCheckingLogos ? 'Checking…' : 'Check logos'}
              </Button>
              <Button onClick={handleCheckNames} loading={isCheckingNames} disabled={isCheckingLogos}>
                {isCheckingNames ? 'Checking…' : 'Check names'}
              </Button>
            </div>
          </AdminCard>

          <ClientErrorsCard />

          <LogoReportsCard />

          <NameReportsCard />

          <AdminCard title="Active season" hint="Used by all leagues.">
            <div className="flex flex-col sm:flex-row sm:items-end gap-3">
              <SeasonSelect
                className="flex-1"
                value={localActiveSeasonId}
                onChange={setLocalActiveSeasonId}
                seasons={seasons}
              />
              <Button onClick={handleApplyActiveSeason} loading={isApplyingSeason}>
                {isApplyingSeason ? 'Applying…' : 'Apply'}
              </Button>
            </div>
          </AdminCard>

          <AdminCard
            title="Sandbox"
            log={simLog}
            logTone={simLog.startsWith('Error') ? 'danger' : 'neutral'}
          >
            <Button onClick={handleStartTestSeason} loading={isSimulating} className="self-start">
              {isSimulating ? 'Starting…' : 'Start sandbox'}
            </Button>
          </AdminCard>

          <AdminCard title="Clock" hint="Global clock (legacy).">
            <dl className="flex flex-col gap-2 text-sm">
              <div className="flex items-center justify-between gap-3">
                <dt className="text-[var(--text-secondary)]">Today</dt>
                <dd className="font-semibold tabular-nums text-[var(--text-primary)]">{new Date().toLocaleDateString()}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-[var(--text-secondary)]">Simulated</dt>
                <dd>
                  <StatusPill tone={simulationState.testModeActive ? 'brand' : 'neutral'}>{simulatedLabel}</StatusPill>
                </dd>
              </div>
            </dl>
            <div className="flex flex-col sm:flex-row sm:items-end gap-3">
              <TextField
                className="flex-1 min-w-0"
                label="Date"
                type="date"
                value={jumpDate}
                onChange={(e) => setJumpDate(e.target.value)}
              />
              <Button onClick={handleJumpToDate} loading={isUpdatingDate} disabled={!jumpDate}>
                {isUpdatingDate ? 'Saving…' : 'Set clock'}
              </Button>
            </div>
          </AdminCard>

          <AdminCard
            title="Projections"
            log={projectionsLog}
            logPlaceholder="No runs yet"
            logTone={projectionsLog.startsWith('Error') ? 'danger' : 'neutral'}
          >
            <SeasonSelect
              value={selectedProjectionsSeasonId}
              onChange={setProjectionsSeasonId}
              seasons={seasons}
            />
            <ol className="flex flex-col gap-2">
              <li>
                <Button fullWidth onClick={handleExternalSync} disabled={isProcessing}>
                  1. Sync outside stats
                </Button>
              </li>
              <li>
                <Button variant="primary" fullWidth onClick={handleGenerateProjections} loading={isProcessing}>
                  {isProcessing ? 'Working…' : '2. Generate'}
                </Button>
              </li>
            </ol>
          </AdminCard>

          <UsersList
            users={users}
            isOwner={user => user.email === OWNER_EMAIL}
            onChangeRole={changeRole}
          />
        </div>
      )}

      {mainTab === 'datahub' && <DataHub />}

      {mainTab === 'support' && (
        <div className="flex flex-col gap-4">
          <SegmentedControl
            label="Customer Support section"
            options={[{ value: 'requests', label: 'Requests' }, { value: 'suggestions', label: 'Suggestions' }]}
            value={supportView}
            onChange={setSupportView}
            className="self-start"
          />
          {supportView === 'requests' ? <SupportRequests /> : <SuggestionsAdmin />}
        </div>
      )}
    </div>
  );
}
