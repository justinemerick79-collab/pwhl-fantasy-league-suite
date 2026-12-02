/**
 * Home's PWHL schedule (CEO, 2026-12-02): which games to show, in what order, and what each card and tray says.
 * Pure, no Firestore: `test-pwhl-schedule.js` runs it directly.
 *
 * Data: pwhl_games rows (the HockeyTech schedule feed, synced by functions/dataSync.js), live_state/current
 * (today's games, kept current by the live poller) and game_box_scores/{gameId} (per-player stats while live).
 * Status rule, the same as Matchup: '2' live, '3' final (unofficial), '4' final, anything else scheduled.
 * The schedule is the real PWHL: it uses the real clock, never the simulated date.
 */

export const SHOW_GAMES = 12;

const str = (v) => (v === undefined || v === null ? '' : String(v));
const num = (v) => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : 0; };
const https = (u) => { try { return new URL(u).protocol === 'https:' ? String(u) : null; } catch (e) { return null; } };

/** Start time in ms: the feed's ISO time with offset, else the UTC time, else noon Pacific of the day. */
export function gameStartMs(g) {
  for (const v of [g.GameDateISO8601, g.date_time_played]) {
    const ms = Date.parse(v || '');
    if (Number.isFinite(ms)) return ms;
  }
  const ms = Date.parse(`${g.date_played}T12:00:00-08:00`);
  return Number.isFinite(ms) ? ms : null;
}

export function periodLabel(period) {
  const p = num(period) || 1;
  return p >= 5 ? 'SO' : p === 4 ? 'OT' : `P${p}`;
}

/** "12:34" from "00:12:34" or "12:34"; nothing for an empty or zero clock (the feed's default before puck drop). */
const clockLabel = (c) => {
  const t = str(c).replace(/^00:/, '').replace(/^0(\d:)/, '$1');
  return /^[0:]*$/.test(t) ? '' : t;
};

function teamOf(g, side, teamsById) {
  const pre = side === 'home' ? 'home' : 'visiting';
  const id = str(g[`${pre}_team`]);
  const team = teamsById?.[id] || {};
  return {
    id,
    code: str(g[`${pre}_team_code`]) || str(team.code) || '?',
    name: str(g[`${pre}_team_name`]) || str(team.name) || str(g[`${pre}_team_code`]),
    logo: https(team.logo),
  };
}

/**
 * One game as the card and tray show it.
 * @param {object} g a pwhl_games row
 * @param {{ live?: {date, byId}, teamsById?: object }} ctx
 */
export function gameView(g, { live, teamsById } = {}) {
  const id = str(g.game_id || g.id);
  const lg = live && live.date === g.date_played ? live.byId?.[id] : null;
  const status = str(lg?.status ?? g.status);
  const state = status === '2' ? 'live' : status === '3' ? 'unofficial' : status === '4' ? 'final' : 'scheduled';
  const period = lg?.period ?? g.period;
  const overtime = str(g.overtime) === '1' || num(period) === 4;
  const shootout = str(g.shootout) === '1' || num(period) >= 5;
  return {
    id,
    date: str(g.date_played),
    startMs: gameStartMs(g),
    state,
    started: state !== 'scheduled',
    period: periodLabel(period),
    clock: state === 'live' ? clockLabel(lg?.clock ?? g.game_clock) : '',
    finalLabel: shootout ? 'Final/SO' : overtime ? 'Final/OT' : 'Final',
    homeGoals: num(lg?.homeGoals ?? g.home_goal_count),
    awayGoals: num(lg?.visitorGoals ?? g.visiting_goal_count),
    home: teamOf(g, 'home', teamsById),
    away: teamOf(g, 'away', teamsById),
    gameType: str(g.game_type),
    venue: str(g.venue_name).split('|')[0].trim(),
    location: str(g.venue_location),
    broadcasters: Object.values(g.broadcasters || {}).flat().map(b => str(b?.name)).filter(Boolean)
      .filter((n, i, a) => a.indexOf(n) === i),
    ticketsUrl: https(g.tickets_url),
    calendarUrl: https(g.mobile_calendar),
  };
}

/**
 * The games to show: from today (Pacific) on, today's finished games kept until the day ends, ordered by start
 * time, at most SHOW_GAMES. A game with no start time is left out.
 */
export function scheduleGames(rows, { todayPST, live, teamsById, limit = SHOW_GAMES } = {}) {
  const seen = new Set();
  return rows
    .filter(g => str(g.date_played) >= todayPST && str(g.date_tbd) !== '1')
    .map(g => gameView(g, { live, teamsById }))
    .filter(v => v.startMs !== null && !seen.has(v.id) && seen.add(v.id))
    .filter(v => v.state === 'scheduled' || v.state === 'live' || v.date === todayPST)
    .sort((a, b) => a.startMs - b.startMs || a.id.localeCompare(b.id))
    .slice(0, limit);
}

/** Tray summary from game_box_scores/{id}: shots per side, who scored or assisted, and the goalies. */
export function boxSummary(box) {
  const skaters = Object.values(box?.skaters || {});
  const goalies = Object.values(box?.goalies || {});
  const shots = { home: 0, visitor: 0 };
  for (const s of skaters) if (s.team in shots) shots[s.team] += num(s.sog);
  const points = skaters
    .filter(s => num(s.goals) + num(s.assists) > 0)
    .map(s => ({ name: str(s.name), team: s.team, goals: num(s.goals), assists: num(s.assists) }))
    .sort((a, b) => (b.goals + b.assists) - (a.goals + a.assists) || b.goals - a.goals || a.name.localeCompare(b.name));
  const keepers = goalies
    .filter(g => num(g.shotsAgainst) > 0 || num(g.timeOnIce) > 0)
    .map(g => ({ name: str(g.name), team: g.team, saves: num(g.saves), shotsAgainst: num(g.shotsAgainst) }));
  return { shots, hasShots: shots.home + shots.visitor > 0, points, goalies: keepers };
}

/** "Today", "Tomorrow", or "Sat, Dec 5", in the viewer's time zone. */
export function dayLabel(ms, nowMs) {
  const d = new Date(ms);
  const key = (x) => `${x.getFullYear()}-${x.getMonth()}-${x.getDate()}`;
  const now = new Date(nowMs);
  const tomorrow = new Date(nowMs);
  tomorrow.setDate(tomorrow.getDate() + 1);
  if (key(d) === key(now)) return 'Today';
  if (key(d) === key(tomorrow)) return 'Tomorrow';
  return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

export const timeLabel = (ms) => new Date(ms).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
