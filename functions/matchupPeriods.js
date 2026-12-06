/**
 * Matchup periods: the "weeks" a fantasy league plays, built from the season's calendar week map.
 *
 * pwhl_seasons/{S}.weeks holds Monday–Sunday (Pacific) calendar weeks (seasonWeeks.js). Most become one matchup
 * period each. A calendar week with too little hockey to decide a matchup joins a neighbouring week instead, so the
 * matchup runs longer, the way ESPN and Yahoo extend a week around a short opening week or the NHL All-Star and
 * Olympic breaks (research 2026-12-05):
 *
 *  - A game week is SHORT when it has fewer than MIN_GAME_DAYS game days, or fewer than half the games of the
 *    season's median game week, or (the season's first game week only) its first game is on a Friday, Saturday or
 *    Sunday. Example: 2026-27 opens Saturday 2026-12-05 with games on 2 days, so week 1 runs Dec 5 – Dec 13.
 *  - A short week joins the neighbouring game week it touches (no off week between them) with fewer game days;
 *    on a tie, the next week. A period holds at most two calendar weeks, and a week already joined to another
 *    stays as it is. A short week with no touching neighbour (a stub between two breaks) stays alone.
 *  - A week with no games (a break) is never a period: leagues skip it, and it is not shown as a matchup week.
 *    Breaks are not bridged: a stub before a break joins the week before it, not the week after the break, so a
 *    matchup never spans weeks of no hockey.
 *  - The first period starts on its first game day (not the Monday before); the others start on Monday 00:00 and
 *    every period ends on a Sunday 23:59:59.999, Pacific.
 *
 * Pure: no Firestore. schedule.js uses it to plan a league's season; src/services/leaguePeriods.js only reads what
 * schedule.js stored on the league (league.schedule.periods), so there is no browser copy to keep in step.
 */
const { pacificMidnightMs } = require("./seasonWeeks");

const MIN_GAME_DAYS = 3;
const LATE_OPENER_DAYS = [5, 6, 0]; // Friday, Saturday, Sunday (Date#getUTCDay of a YYYY-MM-DD)

const weekdayOf = (day) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
};

function median(nums) {
  const s = [...nums].sort((a, b) => a - b);
  if (s.length === 0) return 0;
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** Game days of a calendar week. Week maps written before 2026-12-05 have no gameDays: null (unknown). */
const gameDaysOf = (w) => (Array.isArray(w.gameDays) ? w.gameDays : null);

/**
 * Why a game week is too short to be a matchup on its own, or null.
 * @param {object} w calendar week
 * @param {boolean} isFirst the season's first game week
 * @param {number} medianGames median games of the season's game weeks
 */
function shortReason(w, isFirst, medianGames) {
  const days = gameDaysOf(w);
  if (days && days.length < MIN_GAME_DAYS) return "few game days";
  if (w.gameCount != null && medianGames > 0 && w.gameCount < medianGames / 2) return "few games";
  if (isFirst && days && days.length && LATE_OPENER_DAYS.includes(weekdayOf(days[0]))) return "late opener";
  return null;
}

/**
 * @param {Array<{week:number,start:string,end:string,gameCount:number,isOffWeek:boolean,gameDays?:string[],
 *   firstGameAt?:string|null}>} seasonWeeks  pwhl_seasons/{S}.weeks
 * @returns {Array<{weeks:number[], start:string, end:string, firstGameAt:string, gameCount:number,
 *   gameDayCount:number|null, extended:boolean, reason:string|null}>}  in season order
 */
function buildMatchupPeriods(seasonWeeks) {
  const gameWeeks = (Array.isArray(seasonWeeks) ? seasonWeeks : [])
    // A week marked off, or with a game count of 0, is a break. A map with no counts (old fixtures) uses isOffWeek.
    .filter(w => !w.isOffWeek && (w.gameCount == null || w.gameCount > 0))
    .sort((a, b) => a.week - b.week);
  if (gameWeeks.length === 0) return [];

  const medianGames = median(gameWeeks.filter(w => w.gameCount != null).map(w => w.gameCount));
  // group[i] = index of the first game week of the period week i belongs to.
  const group = gameWeeks.map((_, i) => i);
  const reasons = {};
  const single = (i) => i >= 0 && i < gameWeeks.length && group.filter(g => g === group[i]).length === 1;
  const touches = (a, b) => Math.abs(gameWeeks[a].week - gameWeeks[b].week) === 1;
  const dayCount = (i) => gameDaysOf(gameWeeks[i])?.length ?? MIN_GAME_DAYS;

  gameWeeks.forEach((w, i) => {
    if (!single(i)) return;
    const reason = shortReason(w, i === 0, medianGames);
    if (!reason) return;
    const prev = i - 1 >= 0 && touches(i - 1, i) && single(i - 1) ? i - 1 : null;
    const next = i + 1 < gameWeeks.length && touches(i, i + 1) && single(i + 1) ? i + 1 : null;
    const partner = prev !== null && next !== null ? (dayCount(prev) < dayCount(next) ? prev : next) : (prev ?? next);
    if (partner === null) return;
    const first = Math.min(i, partner);
    group[i] = first;
    group[partner] = first;
    reasons[first] = `week ${w.week}: ${reason}`;
  });

  const periods = [];
  gameWeeks.forEach((w, i) => {
    if (group[i] !== i) {
      const p = periods[periods.length - 1];
      p.weeks.push(w.week);
      p.end = w.end;
      p.gameCount += w.gameCount || 0;
      const days = gameDaysOf(w);
      p.gameDayCount = p.gameDayCount === null || !days ? null : p.gameDayCount + days.length;
      return;
    }
    const days = gameDaysOf(w);
    periods.push({
      weeks: [w.week],
      start: w.start,
      end: w.end,
      firstGameAt: w.firstGameAt || null,
      gameCount: w.gameCount || 0,
      gameDayCount: days ? days.length : null,
      extended: false,
      reason: reasons[i] || null,
    });
  });
  periods.forEach(p => { p.extended = p.weeks.length > 1; });

  // The season's first period starts on its first game day.
  const firstDay = gameDaysOf(gameWeeks[0])?.[0];
  if (firstDay) periods[0].start = new Date(pacificMidnightMs(firstDay)).toISOString();
  // A period with no known puck drop counts from its start.
  periods.forEach(p => { if (!p.firstGameAt) p.firstGameAt = p.start; });
  return periods;
}

module.exports = { buildMatchupPeriods, shortReason, MIN_GAME_DAYS };
