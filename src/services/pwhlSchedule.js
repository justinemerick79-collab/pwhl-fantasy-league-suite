/**
 * Home's PWHL schedule (CEO, 2026-12-02): which games to show, in what order, and what each card and tray says.
 * Pure, no Firestore: `test-pwhl-schedule.js` runs it directly.
 *
 * Data: pwhl_games rows (the HockeyTech schedule feed, synced by functions/dataSync.js), live_state/current
 * (today's games, kept current by the live poller) and game_box_scores/{gameId} (per-player stats while live).
 * Status rule, the same as Matchup: '2' live, '3' final (unofficial), '4' final, anything else scheduled.
 * The schedule is the real PWHL: it uses the real clock, never the simulated date.
 */

import { boxPlayerPoints, scoringStatLine } from './scoring.js';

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
export const clockLabel = (c) => {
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

/** Heading for a goal's period in the tray: "1st Period" … "3rd Period", "Overtime", then "2OT", "3OT" (playoffs). */
export function goalPeriodTitle(period) {
  const p = num(period) || 1;
  if (p <= 3) return `${['1st', '2nd', '3rd'][p - 1]} Period`;
  return p === 4 ? 'Overtime' : `${p - 3}OT`;
}

/**
 * The tray's goal rows from game_box_scores/{id}.goals (functions/boxScore.js#scoringPlays), grouped by period, each
 * with the score after it: [{ period, title, goals: [{ key, time, team, scorer, assists, tags, away, home }] }].
 * null when the box score has no goal list (saved before 2026-12-08): the tray then shows the old scorer list.
 */
export function goalTimeline(box) {
  if (!Array.isArray(box?.goals)) return null;
  const score = { home: 0, visitor: 0 };
  const groups = [];
  box.goals
    .filter(g => g && (g.team === 'home' || g.team === 'visitor') && g.scorer)
    .map((g, i) => ({ g, i }))
    .sort((a, b) => num(a.g.period) - num(b.g.period) || num(a.g.sec) - num(b.g.sec) || a.i - b.i)
    .forEach(({ g, i }) => {
      score[g.team] += 1;
      const period = num(g.period) || 1;
      let group = groups[groups.length - 1];
      if (!group || group.period !== period) groups.push(group = { period, title: goalPeriodTitle(period), goals: [] });
      group.goals.push({
        key: `${period}-${str(g.time)}-${str(g.scorer.id) || i}`,
        time: str(g.time),
        team: g.team,
        scorer: str(g.scorer.name),
        assists: (Array.isArray(g.assists) ? g.assists : []).map(a => str(a?.name)).filter(Boolean).slice(0, 2),
        tags: [g.pp && 'PPG', g.sh && 'SHG', g.en && 'ENG', g.ps && 'PS'].filter(Boolean),
        away: score.visitor,
        home: score.home,
      });
    });
  return groups;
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

/**
 * A player's game is live: { period: 'P2', clock: '12:34' } from live_state/current (useLiveGames), else null.
 * Only for the day the live state is about (`live.date`), and only while the feed says in progress (status '2').
 * Roster and Matchup rows show it as "LIVE · P2 12:34".
 */
export function liveGameTag(game, live, dateStr) {
  if (!game || !live || live.date !== dateStr) return null;
  const lg = live.byId?.[str(game.game_id || game.id)];
  if (!lg || str(lg.status) !== '2') return null;
  return { period: periodLabel(lg.period), clock: clockLabel(lg.clock) };
}

/**
 * One side's players in a game, for the tray's team tabs: the goalies who played, then the skaters, each with the
 * stats that score and their fantasy points under `scoringSettings` (default scoring when none), best first.
 * @param {object|null} box game_box_scores/{id}
 * @param {'home'|'visitor'} side
 * @returns {{ goalies: Row[], skaters: Row[] }} Row = { id, name, pos, line, points }
 */
export function teamFantasyRows(box, side, scoringSettings) {
  const byPoints = (a, b) => b.points - a.points || a.name.localeCompare(b.name);
  const goalies = Object.entries(box?.goalies || {})
    .filter(([, g]) => g?.team === side)
    .map(([id, g]) => ({ id, name: str(g.name), pos: 'G', line: scoringStatLine('G', g, scoringSettings), points: boxPlayerPoints('goalies', g, scoringSettings, 'G') }))
    .filter(r => r.points !== null)
    .sort(byPoints);
  const skaters = Object.entries(box?.skaters || {})
    .filter(([, p]) => p?.team === side)
    .map(([id, p]) => {
      const pos = p.pos === 'D' ? 'D' : 'F';
      return { id, name: str(p.name), pos, line: scoringStatLine(pos, p, scoringSettings), points: boxPlayerPoints('skaters', p, scoringSettings, pos) };
    })
    .sort(byPoints);
  return { goalies, skaters };
}
