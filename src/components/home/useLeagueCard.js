import { useEffect, useState } from 'react';
import { useMaskedTeams } from '../../hooks/useHiddenTeams';
import { collection, doc, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../../firebase.js';
import { weekForDate } from '../../services/homeCard';

// Live data for one league card on Home: the league doc, its teams, the matchups around this week, the season's
// week map, and the draft state while the draft runs. Every listener's result is stamped with what it was asked
// for, and read only when the stamp still matches, so a changed week or league never shows stale data
// (CLAUDE.md, "Mirroring Firestore data into state"). State is set only in snapshot callbacks.
//
// Reads per card: 1 league + ≤ 12 teams + ≤ ~18 matchups (3 weeks) + 1 season + 1 draft state.

const stamped = (key, data) => ({ key, data });
const pick = (s, key) => (s.key === key ? s.data : undefined);

// A bare "YYYY-MM-DD" is 08:00 Pacific, as in TimeTravelContext.getSimulatedDate().
const parseSimDate = (v) => {
  if (!v) return null;
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T08:00:00-08:00` : v);
  return Number.isNaN(d.getTime()) ? null : d;
};

export function useLeagueCard(initialLeague, globalNow) {
  const leagueId = initialLeague.id;
  const [leagueSnap, setLeagueSnap] = useState(stamped(null, null));
  const [teamsSnap, setTeamsSnap] = useState(stamped(null, null));
  const [seasonSnap, setSeasonSnap] = useState(stamped(null, null));
  const [matchupsSnap, setMatchupsSnap] = useState(stamped(null, null));
  const [draftSnap, setDraftSnap] = useState(stamped(null, null));

  useEffect(() => onSnapshot(
    doc(db, 'fantasy_leagues', leagueId),
    (s) => setLeagueSnap(stamped(leagueId, s.exists() ? { id: s.id, ...s.data() } : null)),
    (err) => { console.error('Home card league listener failed:', err); setLeagueSnap(stamped(leagueId, null)); },
  ), [leagueId]);

  const league = pick(leagueSnap, leagueId) ?? initialLeague;
  const seasonId = league.season_id != null ? String(league.season_id) : null;
  const status = league.status;

  useEffect(() => onSnapshot(
    collection(db, 'fantasy_leagues', leagueId, 'teams'),
    (s) => setTeamsSnap(stamped(leagueId, s.docs.map(d => ({ id: d.id, ...d.data() })))),
    (err) => { console.error('Home card teams listener failed:', err); setTeamsSnap(stamped(leagueId, [])); },
  ), [leagueId]);

  useEffect(() => {
    if (!seasonId) return undefined;
    return onSnapshot(
      doc(db, 'pwhl_seasons', seasonId),
      (s) => setSeasonSnap(stamped(seasonId, s.exists() ? s.data().weeks || [] : [])),
      (err) => { console.error('Home card season listener failed:', err); setSeasonSnap(stamped(seasonId, [])); },
    );
  }, [seasonId]);

  const seasonWeeks = seasonId ? pick(seasonSnap, seasonId) : [];
  const now = (league.isSimulation && parseSimDate(league.simulatedDate)) || globalNow;
  const drafted = status === 'active' || status === 'active_full';
  // Before the season: the first scheduled week. In season: this week. Playoff rounds are stored under their
  // last week, so the next two weeks are read too.
  const firstWeek = league.schedule?.regularSeasonWeeks?.[0];
  const thisWeek = weekForDate(seasonWeeks, now, league.currentWeek).week;
  const targetWeek = drafted && seasonWeeks !== undefined ? Number(thisWeek ?? firstWeek ?? 0) : null;
  const startWeek = targetWeek && firstWeek != null && targetWeek < Number(firstWeek) ? Number(firstWeek) : targetWeek;
  const matchupsKey = startWeek ? `${leagueId}:${startWeek}` : null;

  useEffect(() => {
    if (!matchupsKey) return undefined;
    const w = Number(matchupsKey.split(':')[1]);
    const weeks = [w, w + 1, w + 2];
    return onSnapshot(
      query(collection(db, 'fantasy_leagues', leagueId, 'matchups'), where('week', 'in', [...weeks, ...weeks.map(String)])),
      (s) => setMatchupsSnap(stamped(matchupsKey, s.docs.map(d => ({ id: d.id, ...d.data() })))),
      (err) => { console.error('Home card matchups listener failed:', err); setMatchupsSnap(stamped(matchupsKey, [])); },
    );
  }, [leagueId, matchupsKey]);

  const draftKey = status === 'drafting' ? leagueId : null;
  useEffect(() => {
    if (!draftKey) return undefined;
    return onSnapshot(
      doc(db, 'fantasy_leagues', draftKey, 'draft', 'state'),
      (s) => setDraftSnap(stamped(draftKey, s.exists() ? s.data() : null)),
      (err) => { console.error('Home card draft listener failed:', err); setDraftSnap(stamped(draftKey, null)); },
    );
  }, [draftKey]);

  const teams = useMaskedTeams(leagueId, pick(teamsSnap, leagueId)); // teams this member hid show as "Team N"
  const matchups = matchupsKey ? pick(matchupsSnap, matchupsKey) : [];
  const draft = draftKey ? pick(draftSnap, draftKey) : null;
  const loading = teams === undefined || seasonWeeks === undefined || matchups === undefined;

  return { league, teams: teams || [], matchups: matchups || [], seasonWeeks: seasonWeeks || [], draft, now, loading };
}
