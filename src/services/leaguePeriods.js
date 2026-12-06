// A league's matchup weeks ("periods"), as the screens show them. Pure: no reads.
//
// functions/schedule.js stores them on the league when it plans the season (league.schedule.periods, since
// 2026-12-05): [{ n, weeks, start, end, playoff, extended, reason }]. n is the league's own week number (1, 2, …);
// weeks lists the season's calendar weeks it covers (pwhl_seasons/{S}.weeks) — two when a short calendar week (the
// opening weekend, a stub before a break) joined its neighbour (functions/matchupPeriods.js). A matchup is stored
// under its period's last calendar week.
//
// Leagues scheduled before that have no periods: every scheduled calendar week (regularSeasonWeeks, then
// playoffWeeks) is one period, numbered from 1. Leagues with no schedule at all (simulations) get none, and the
// screens keep the calendar week numbers.

const pacificDay = (value) => {
  if (!value) return '';
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
};

/**
 * @param {object} league         fantasy_leagues doc
 * @param {Array}  [seasonWeeks]  pwhl_seasons/{S}.weeks (needed only for leagues without stored periods)
 * @returns {Array<{n:number, weeks:number[], start:string, end:string, startDay:string, endDay:string,
 *   lastWeek:number, playoff:boolean, extended:boolean}>}
 */
export function leaguePeriods(league, seasonWeeks = []) {
  const schedule = league?.schedule;
  let raw = Array.isArray(schedule?.periods) ? schedule.periods : null;
  if (!raw || raw.length === 0) {
    const regular = (schedule?.regularSeasonWeeks || []).map(w => ({ w: Number(w), playoff: false }));
    const playoff = (schedule?.playoffWeeks || []).map(w => ({ w: Number(w), playoff: true }));
    raw = [...regular, ...playoff].map(({ w, playoff: po }, i) => {
      const wk = (seasonWeeks || []).find(x => Number(x.week) === w);
      return { n: i + 1, weeks: [w], start: wk?.start || null, end: wk?.end || null, playoff: po, extended: false };
    });
  }
  return raw.map((p, i) => {
    const weeks = (p.weeks || []).map(Number);
    return {
      n: Number(p.n) || i + 1,
      weeks,
      start: p.start || null,
      end: p.end || null,
      startDay: pacificDay(p.start),
      endDay: pacificDay(p.end),
      lastWeek: weeks[weeks.length - 1],
      playoff: Boolean(p.playoff),
      extended: Boolean(p.extended ?? weeks.length > 1),
    };
  });
}

/** The period whose days (Pacific) contain `day` ("YYYY-MM-DD"), or null. */
export function periodForDay(periods, day) {
  if (!day) return null;
  return (periods || []).find(p => p.startDay && p.endDay && p.startDay <= day && day <= p.endDay) || null;
}

/** The period that covers calendar week `week`, or null. */
export function periodForWeek(periods, week) {
  return (periods || []).find(p => p.weeks.includes(Number(week))) || null;
}

/** "Week N" for a calendar week: the league's number when a period covers it, else the calendar number. */
export function leagueWeekLabel(periods, week) {
  const p = periodForWeek(periods, week);
  return `Week ${p ? p.n : week}`;
}

/** Every day ("YYYY-MM-DD") of a period, in order. */
export function periodDays(period) {
  if (!period?.startDay || !period?.endDay) return [];
  const days = [];
  const [y, m, d] = period.startDay.split('-').map(Number);
  for (let t = Date.UTC(y, m - 1, d); ; t += 86400000) {
    const day = new Date(t).toISOString().slice(0, 10);
    if (day > period.endDay) break;
    days.push(day);
  }
  return days;
}
