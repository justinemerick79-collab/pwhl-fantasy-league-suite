import { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import { db } from '../firebase';
import { doc, onSnapshot } from 'firebase/firestore';
import { useAuth } from './AuthContext';

const EMPTY_LEAGUE_SIM = { isSimulation: false, simulatedDate: null, leagueId: null };

const TimeTravelContext = createContext();

export function useTimeTravel() {
  return useContext(TimeTravelContext);
}

export function TimeTravelProvider({ children }) {
  // Global simulation state (backward compatibility)
  const [simulationState, setSimulationState] = useState({
    testModeActive: false,
    current_simulated_date: null,
    active_test_league_id: ''
  });

  // Per-league simulation state (new architecture). Held raw and stamped with the
  // league it came from; `leagueSimState` below narrows it to the active league.
  const [rawLeagueSimState, setRawLeagueSimState] = useState(EMPTY_LEAGUE_SIM);

  const [activeSeasonId, setActiveSeasonId] = useState('5');
  const [activeSeasonName, setActiveSeasonName] = useState('2024-25 Regular Season');
  // The uid whose app_settings/active_season snapshot has arrived. Until then activeSeasonId is only the placeholder
  // '5', and screens must not load that season (Phase 1 speed plan: it downloaded a whole wrong season first).
  const [activeSeasonLoadedFor, setActiveSeasonLoadedFor] = useState(null);
  const [activeLeagueId, setActiveLeagueId] = useState(localStorage.getItem('pwhl_active_league') || null);

  // The rules let only signed-in users read the clock and leagues. A listener started while signed out fails once
  // and never retries, so these listeners restart when the user changes. Before this, the app kept the real date
  // after a login until the page was reloaded (the simulation bar was missing and Matchup showed the wrong week).
  const { currentUser } = useAuth();
  const uid = currentUser?.uid || null;

  useEffect(() => {
    // Listen to global app_settings/active_season document. Signed in only: the rules refuse it signed out and a
    // refused listener never retries, so it restarts when the user changes (signed-out Home, then Sign in).
    if (!uid) return undefined;
    const docRef = doc(db, 'app_settings', 'active_season');
    const unsubscribe = onSnapshot(docRef, (snap) => {
      if (snap.exists()) {
        const data = snap.data();
        setActiveSeasonId(data.active_season_id ? String(data.active_season_id) : '5');
        setActiveSeasonName(data.active_season_name || '2024-25 Regular Season');
        setActiveSeasonLoadedFor(uid);
      } else if (!snap.metadata.fromCache) {
        // Missing on the server: keep the placeholder and stop waiting. Never write a default here. Until 2026-12-08
        // this wrote season '5': refused for managers (rules: admin only), and for an admin a cache-only "missing"
        // answer (offline, weak connection) could have reset the real active season. Admin console → Active season sets it.
        console.error('app_settings/active_season is missing. Set it in Admin console → Active season.');
        setActiveSeasonLoadedFor(uid);
      }
      // A cache-only "missing" answer is not "nothing there": wait for the server.
    }, (error) => {
      console.error("TimeTravelContext active_season onSnapshot error:", error);
    });

    return () => unsubscribe();
  }, [uid]);

  useEffect(() => {
    // Listen to global admin_settings/simulation_state document (backward compatibility)
    if (!uid) return undefined;
    const docRef = doc(db, 'admin_settings', 'simulation_state');
    const unsubscribe = onSnapshot(docRef, (snap) => {
      if (snap.exists()) {
        setSimulationState(snap.data());
      }
    }, (error) => {
      console.warn("TimeTravelContext simulation_state onSnapshot error:", error);
    });

    return () => unsubscribe();
  }, [uid]);

  // Per-league simulation listener: watches the active league doc for simulation fields
  useEffect(() => {
    if (!activeLeagueId || !uid) return;

    const leagueRef = doc(db, 'fantasy_leagues', activeLeagueId);
    const unsubscribe = onSnapshot(leagueRef, (snap) => {
      if (snap.exists()) {
        const data = snap.data();
        if (data.isSimulation) {
          setRawLeagueSimState({
            isSimulation: true,
            simulatedDate: data.simulatedDate || null,
            leagueId: activeLeagueId
          });
        } else {
          setRawLeagueSimState({ isSimulation: false, simulatedDate: null, leagueId: activeLeagueId });
        }
      }
    }, (error) => {
      console.warn("TimeTravelContext league sim onSnapshot error:", error);
    });

    return () => unsubscribe();
  }, [activeLeagueId, uid]);

  // Only trust simulation state that belongs to the currently active league.
  // Switching leagues leaves the previous league's snapshot in state until the
  // new subscription delivers, and serving that stale value would make
  // getSimulatedDate() report the old league's simulated clock.
  const leagueSimState = useMemo(() => (
    activeLeagueId && rawLeagueSimState.leagueId === activeLeagueId
      ? rawLeagueSimState
      : EMPTY_LEAGUE_SIM
  ), [activeLeagueId, rawLeagueSimState]);

  /**
   * Returns the current simulated date as a Date object.
   * Priority:
   *   1. Per-league simulation date (if active league is a simulation)
   *   2. Global simulation state (backward compatibility)
   *   3. Real Date.now()
   */
  const getSimulatedDate = useCallback(() => {
    // 1. Per-league simulation
    if (leagueSimState.isSimulation && leagueSimState.simulatedDate) {
      return leagueSimState.simulatedDate.includes('T')
        ? new Date(leagueSimState.simulatedDate)
        : new Date(`${leagueSimState.simulatedDate}T08:00:00-08:00`);
    }

    // 2. Global simulation (backward compat)
    if (simulationState.testModeActive) {
      if (simulationState.current_simulated_date) {
        return simulationState.current_simulated_date.includes('T')
          ? new Date(simulationState.current_simulated_date)
          : new Date(`${simulationState.current_simulated_date}T08:00:00-08:00`);
      }
    }

    // 3. Real time
    return new Date();
  }, [
    leagueSimState.isSimulation,
    leagueSimState.simulatedDate,
    simulationState.testModeActive,
    simulationState.current_simulated_date
  ]);

  /**
   * Returns true if the current context is in any simulation mode
   * (either per-league or global).
   */
  const isSimulationActive = useCallback(() => {
    return leagueSimState.isSimulation || simulationState.testModeActive;
  }, [leagueSimState.isSimulation, simulationState.testModeActive]);

  const value = {
    simulationState,
    leagueSimState,
    getSimulatedDate,
    isSimulationActive,
    activeSeasonId,
    activeSeasonName,
    // True once activeSeasonId is the real active season for the signed-in user, not the '5' placeholder.
    activeSeasonReady: Boolean(uid) && activeSeasonLoadedFor === uid,
    activeLeagueId,
    setActiveLeagueId
  };

  return (
    <TimeTravelContext.Provider value={value}>
      {children}
    </TimeTravelContext.Provider>
  );
}
