import { useEffect, useMemo, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import { useAuth } from '../contexts/AuthContext';
import { maskTeams } from '../services/hiddenTeams';

// The ids of the teams this member hid in a league (services/hiddenTeams.js). The snapshot is stamped with the
// league and user it came from, so a league switch never shows the previous league's list (CLAUDE.md, "Mirroring
// Firestore data into state").
export function useHiddenTeamIds(leagueId) {
  const { currentUser } = useAuth();
  const uid = currentUser?.uid;
  const key = leagueId && uid ? `${leagueId}/${uid}` : null;
  const [snap, setSnap] = useState({ key: null, ids: [] });

  useEffect(() => {
    if (!key) return undefined;
    return onSnapshot(
      doc(db, `fantasy_leagues/${leagueId}/hidden_teams`, uid),
      (s) => setSnap({ key, ids: s.exists() ? s.data().teamIds || [] : [] }),
      () => setSnap({ key, ids: [] }),
    );
  }, [key, leagueId, uid]);

  return snap.key === key ? snap.ids : [];
}

/** `teams` as this member sees them: hidden teams show "Team N" and initials. */
export function useMaskedTeams(leagueId, teams) {
  const hiddenIds = useHiddenTeamIds(leagueId);
  return useMemo(() => maskTeams(teams, hiddenIds), [teams, hiddenIds]);
}
