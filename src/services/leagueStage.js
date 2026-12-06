// Where a league is in its life, one answer for every screen (CEO, 2026-12-01: the first tab reads
// "Draft" until the draft is done, then "Matchup"; each screen shows what matters at the stage).
//
//   filling      not every team has joined
//   unscheduled  full, no draft time yet
//   scheduled    draft time set, more than an hour away
//   lobby        draft starts within the hour (or its time has passed and it has not started)
//   drafting     the draft is running (status 'drafting')
//   preseason    drafted; the first scheduled week has not started
//   in_season    weekly matchups (includes off weeks, byes and playoffs)
//   complete     playoffs finished, champion decided
//
// Built on leagueStatus.js (status is the source of truth for pre-draft vs in season). Needs no extra reads:
// the league doc, plus the season's `weeks` array when the caller has it (for preseason).

import { isLeaguePreDraft, leagueMemberIds } from './leagueStatus';

export const PRE_DRAFT_STAGES = ['filling', 'unscheduled', 'scheduled', 'lobby', 'drafting'];
const LOBBY_MS = 60 * 60 * 1000;

const toMs = (value) => {
  if (!value) return NaN;
  if (typeof value === 'number') return value;
  if (typeof value.toMillis === 'function') return value.toMillis(); // Firestore Timestamp
  if (value instanceof Date) return value.getTime();
  return Date.parse(value);
};

/**
 * @param {object|null} league   fantasy_leagues doc data
 * @param {object} [opts]
 * @param {Date|number} [opts.now]          the league's "now" (getSimulatedDate()), default real time
 * @param {Array} [opts.seasonWeeks]        pwhl_seasons/{id}.weeks — needed to tell preseason from in season
 * @returns {string|null} one of the stages above, or null without a league
 */
export function getLeagueStage(league, { now = Date.now(), seasonWeeks } = {}) {
  if (!league) return null;
  const nowMs = toMs(now);

  if (league.status === 'drafting') return 'drafting';

  if (isLeaguePreDraft(league)) {
    if (leagueMemberIds(league).length < (league.maxTeams || 0)) return 'filling';
    const draftMs = toMs(league.draftDate);
    if (Number.isNaN(draftMs)) return 'unscheduled';
    return nowMs >= draftMs - LOBBY_MS ? 'lobby' : 'scheduled';
  }

  // Playoffs done, or none to play (status 'none': no playoffs chosen, or no weeks left) once the regular season ends.
  if (league.playoffs?.status === 'complete' || league.playoffs?.status === 'none' || league.playoffs?.championTeamId) return 'complete';

  // Preseason until the first matchup period starts (its first game day when the season opens mid-week).
  const firstPeriod = league.schedule?.periods?.[0];
  const firstWeek = league.schedule?.regularSeasonWeeks?.[0];
  if (firstPeriod?.start) {
    const startMs = toMs(firstPeriod.start);
    if (!Number.isNaN(startMs) && nowMs < startMs) return 'preseason';
  } else if (firstWeek != null && Array.isArray(seasonWeeks)) {
    const wk = seasonWeeks.find(w => Number(w.week) === Number(firstWeek));
    const startMs = toMs(wk?.start);
    if (!Number.isNaN(startMs) && nowMs < startMs) return 'preseason';
  }
  return 'in_season';
}

export function isPreDraftStage(stage) {
  return PRE_DRAFT_STAGES.includes(stage);
}

/** Short status line for a league in the Leagues sheet ("Draft live", "3 of 4 teams", "Week 6", …). */
export function leagueStageLine(league, opts) {
  const stage = getLeagueStage(league, opts);
  switch (stage) {
    case 'filling': return `${leagueMemberIds(league).length} of ${league.maxTeams} teams`;
    case 'unscheduled': return 'Draft not set';
    case 'scheduled': {
      const d = new Date(toMs(league.draftDate));
      return `Draft ${d.toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })}`;
    }
    case 'lobby': return 'Draft soon';
    case 'drafting': return 'Draft live';
    case 'preseason': return 'Season starts soon';
    case 'complete': return 'Season over';
    case 'in_season': {
      // currentWeek is a calendar week; show the league's own number for it (its matchup period).
      if (!league.currentWeek) return 'In season';
      const p = (league.schedule?.periods || []).find(x => (x.weeks || []).map(Number).includes(Number(league.currentWeek)));
      const regular = league.schedule?.regularSeasonWeeks || [];
      const idx = regular.map(Number).indexOf(Number(league.currentWeek));
      return `Week ${p ? p.n : (idx >= 0 ? idx + 1 : league.currentWeek)}`;
    }
    default: return '';
  }
}
