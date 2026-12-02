// Small reads shared by the League pages (Schedule, Activity, Draft recap). Each page loads its own data.
import { db } from '../../firebase.js';
import { doc, getDoc } from 'firebase/firestore';

/** The league's PWHL season id: league.season_id, else app_settings/active_season (leagues made before it was stored). */
export async function leagueSeasonId(leagueData) {
  const s = leagueData?.season_id;
  if (s !== undefined && s !== null && s !== '') return String(s);
  const snap = await getDoc(doc(db, 'app_settings', 'active_season'));
  const id = snap.exists() ? snap.data().active_season_id : null;
  return id != null ? String(id) : null;
}

/** pwhl_seasons/{id}.weeks, or [] when the season has no week map. */
export async function loadSeasonWeeks(seasonId) {
  if (!seasonId) return [];
  const snap = await getDoc(doc(db, 'pwhl_seasons', String(seasonId)));
  return snap.exists() && Array.isArray(snap.data().weeks) ? snap.data().weeks : [];
}

/** "Jan 5 – 11" or "Dec 29 – Jan 4" for a week's start/end (shown in Pacific, the league's day). */
export function formatWeekRange(week) {
  if (!week?.start || !week?.end) return '';
  const opts = { month: 'short', day: 'numeric', timeZone: 'America/Los_Angeles' };
  const start = new Date(week.start);
  const end = new Date(week.end);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return '';
  const sameMonth = start.toLocaleDateString('en-US', { month: 'short', timeZone: 'America/Los_Angeles' })
    === end.toLocaleDateString('en-US', { month: 'short', timeZone: 'America/Los_Angeles' });
  const endText = sameMonth
    ? end.toLocaleDateString(undefined, { day: 'numeric', timeZone: 'America/Los_Angeles' })
    : end.toLocaleDateString(undefined, opts);
  return `${start.toLocaleDateString(undefined, opts)} – ${endText}`;
}

/** A fantasy score: one decimal. */
export const formatScore = (n) => (Number(n) || 0).toFixed(1);
