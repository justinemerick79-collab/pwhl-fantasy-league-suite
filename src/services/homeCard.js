// What a league card on Home shows (CEO, 2026-12-02). Pure: no reads, so test-home-cards.js can check every
// stage. The card (components/home/LeagueCard.jsx) loads the data; this decides the words and buttons.
//
// Returns { kind, ... } — one of:
//   filling      { joined, maxTeams, inviteCode }
//   unscheduled  { isCommissioner }
//   scheduled    { draftDate }
//   lobby        { draftDate }
//   drafting     { myTurn, pick }
//   preseason    { opponent, startDate }
//   matchup      { me, opponent, myScore, oppScore, final, playoffLabel }   (scores null = not scored yet)
//   bye          { playoff }   my team has no matchup, others play (or a playoff bye)
//   off_week     {}            no PWHL games / no matchups this week
//   eliminated   { place }
//   complete     { champion, isChampion, place }
// plus, on every kind: { matchupEnabled, matchupReason } for the Matchup button.

import { getLeagueStage } from './leagueStage';
import { leagueMemberIds } from './leagueStatus';
import { leaguePeriods, periodForWeek } from './leaguePeriods';

const pacificDay = (value) => {
  if (!value) return '';
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value).slice(0, 10);
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
};

/** The season week containing `now` (Pacific days), else the league's stored currentWeek. */
export function weekForDate(seasonWeeks, now, fallback) {
  const today = pacificDay(now instanceof Date ? now : new Date(now));
  const wk = (seasonWeeks || []).find(w => pacificDay(w.start) <= today && today <= pacificDay(w.end));
  return wk ? { week: Number(wk.week), isOffWeek: Boolean(wk.isOffWeek) } : { week: Number(fallback) || null, isOffWeek: false };
}

/** Standings order, the same as the Standings table: win % (tie = half a win), then points, then id. */
export function rankTeams(teams) {
  const pct = (t) => {
    const gp = (t.wins || 0) + (t.losses || 0) + (t.ties || 0);
    return gp ? ((t.wins || 0) + 0.5 * (t.ties || 0)) / gp : 0;
  };
  return [...teams].sort((a, b) => pct(b) - pct(a) || (b.points || 0) - (a.points || 0) || String(a.id).localeCompare(String(b.id)));
}

/** 1 → "1st", 2 → "2nd", 11 → "11th". */
export const ordinal = (n) => {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
};

/**
 * A matchup counts for `week` if it is stored under it, or it covers it: a two-week matchup period (the opening
 * weekend joined to week 2, functions/matchupPeriods.js) or a multi-week playoff round lists every week in roundWeeks.
 */
export function matchupCoversWeek(m, week) {
  if (Number(m.week) === Number(week)) return true;
  return Boolean(Array.isArray(m.roundWeeks) && m.roundWeeks.map(Number).includes(Number(week)));
}

/**
 * @param {object} p
 * @param {object} p.league        fantasy_leagues doc (with id)
 * @param {string} p.uid           signed-in user
 * @param {Array}  p.teams         the league's team docs (with id)
 * @param {Array}  p.matchups      matchup docs that may cover this week
 * @param {Array}  [p.seasonWeeks] pwhl_seasons/{id}.weeks
 * @param {object} [p.draft]       draft/state doc while drafting
 * @param {Date}   p.now           the league's "now" (simulated date)
 */
export function homeCardState({ league, uid, teams = [], matchups = [], seasonWeeks, draft, now }) {
  const stage = getLeagueStage(league, { now, seasonWeeks });
  const myTeam = teams.find(t => t.ownerId === uid) || null;
  const rank = myTeam ? rankTeams(teams).findIndex(t => t.id === myTeam.id) + 1 : 0;
  const base = { stage, myTeam, rank: rank > 0 ? rank : null, matchupEnabled: false, matchupReason: '' };
  const commissioner = league.commissionerId || league.ownerId;

  switch (stage) {
    case 'filling':
      return { ...base, kind: 'filling', joined: leagueMemberIds(league).length, maxTeams: league.maxTeams, inviteCode: league.inviteCode, matchupReason: 'After the draft' };
    case 'unscheduled':
      return { ...base, kind: 'unscheduled', isCommissioner: commissioner === uid, matchupReason: 'After the draft' };
    case 'scheduled':
      return { ...base, kind: 'scheduled', draftDate: league.draftDate, matchupReason: 'After the draft' };
    case 'lobby':
      return { ...base, kind: 'lobby', draftDate: league.draftDate, matchupReason: 'After the draft' };
    case 'drafting': {
      const onClock = draft?.current_pick_owner_id || draft?.currentTeamOnClock;
      const idx = draft?.currentPickIndex ?? draft?.current_pick_index;
      return { ...base, kind: 'drafting', myTurn: Boolean(uid && onClock === uid), pick: idx != null ? Number(idx) + 1 : null, matchupReason: 'After the draft' };
    }
    default: break;
  }

  if (stage === 'complete') {
    const championId = league.playoffs?.championTeamId || null;
    const champion = championId ? teams.find(t => t.id === championId) || null : rankTeams(teams)[0] || null;
    return {
      ...base, kind: 'complete', champion, isChampion: Boolean(myTeam && champion && champion.id === myTeam.id),
      place: rank ? ordinal(rank) : null, matchupReason: 'Season over',
    };
  }

  const { week: calendarWeek, isOffWeek } = weekForDate(seasonWeeks, now, league.currentWeek);
  const weekMatchups = matchups.filter(m => matchupCoversWeek(m, calendarWeek));
  // The number the league shows ("Week 1" = its first matchup period), else the calendar week.
  const periods = leaguePeriods(league, seasonWeeks);
  const week = periodForWeek(periods, calendarWeek)?.n ?? calendarWeek;

  if (stage === 'preseason') {
    const firstPeriod = periods.find(p => !p.playoff) || null;
    const first = firstPeriod && matchups.find(m => Number(m.week) === Number(firstPeriod.lastWeek) && myTeam && (m.homeTeamId === myTeam.id || m.awayTeamId === myTeam.id));
    const oppId = first && (first.homeTeamId === myTeam.id ? first.awayTeamId : first.homeTeamId);
    return {
      ...base, kind: 'preseason', opponent: teams.find(t => t.id === oppId) || null,
      startDate: firstPeriod?.start || null, matchupReason: 'Season not started',
    };
  }

  // In season (regular weeks and playoffs).
  const playoffs = league.playoffs;
  if (myTeam && Array.isArray(playoffs?.alive) && playoffs.status === 'in_progress' && !playoffs.alive.includes(myTeam.id)) {
    return { ...base, kind: 'eliminated', place: rank ? ordinal(rank) : null, matchupReason: 'Out of the playoffs' };
  }
  const mine = myTeam && weekMatchups.find(m => m.homeTeamId === myTeam.id || m.awayTeamId === myTeam.id);
  if (mine) {
    const isHome = mine.homeTeamId === myTeam.id;
    const oppId = isHome ? mine.awayTeamId : mine.homeTeamId;
    const final = mine.status === 'completed';
    // Settled: homeScore/awayScore. During the week: liveScore, written by functions/liveMatchupScores.js.
    const live = mine.liveScore;
    const myScore = final ? (isHome ? mine.homeScore : mine.awayScore) : (live ? (isHome ? live.home : live.away) : null);
    const oppScore = final ? (isHome ? mine.awayScore : mine.homeScore) : (live ? (isHome ? live.away : live.home) : null);
    let playoffLabel = '';
    if (mine.isPlayoff) playoffLabel = mine.round === playoffs?.totalRounds ? 'Final' : `Playoffs · Round ${mine.round}`;
    return {
      ...base, kind: 'matchup', week, me: myTeam, opponent: teams.find(t => t.id === oppId) || null,
      myScore: myScore ?? null, oppScore: oppScore ?? null, final, playoffLabel, matchupEnabled: true,
    };
  }
  if (isOffWeek || weekMatchups.length === 0) {
    const playoffBye = Boolean(myTeam && playoffs?.byes?.includes(myTeam.id));
    if (playoffBye) return { ...base, kind: 'bye', playoff: true, week, matchupReason: 'Bye this round' };
    return { ...base, kind: 'off_week', week, matchupReason: 'No games this week' };
  }
  return { ...base, kind: 'bye', playoff: Boolean(myTeam && playoffs?.byes?.includes(myTeam.id)), week, matchupReason: 'Bye this week' };
}
