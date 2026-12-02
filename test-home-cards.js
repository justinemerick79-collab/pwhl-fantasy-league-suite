// Home league cards: what each card shows at each stage (src/services/homeCard.js#homeCardState).
// Pure logic, no emulator or network:  npx tsx test-home-cards.js
import { homeCardState, weekForDate, rankTeams } from './src/services/homeCard.js';

let failures = 0;
const check = (name, cond, detail = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${!cond && detail ? ` — ${detail}` : ''}`);
  if (!cond) failures++;
};

const ME = 'u1';
const teams = [
  { id: 't1', ownerId: 'u1', teamName: 'Mine', wins: 3, losses: 1, ties: 0, points: 300 },
  { id: 't2', ownerId: 'u2', teamName: 'Two', wins: 4, losses: 0, ties: 0, points: 320 },
  { id: 't3', ownerId: 'u3', teamName: 'Three', wins: 1, losses: 3, ties: 0, points: 250 },
  { id: 't4', ownerId: 'u4', teamName: 'Four', wins: 0, losses: 4, ties: 0, points: 200 },
];
const weeks = [
  { week: 1, start: '2027-01-04T08:00:00.000Z', end: '2027-01-11T07:59:59.999Z', isOffWeek: false },
  { week: 2, start: '2027-01-11T08:00:00.000Z', end: '2027-01-18T07:59:59.999Z', isOffWeek: false },
  { week: 3, start: '2027-01-18T08:00:00.000Z', end: '2027-01-25T07:59:59.999Z', isOffWeek: true },
  { week: 4, start: '2027-01-25T08:00:00.000Z', end: '2027-02-01T07:59:59.999Z', isOffWeek: false },
  { week: 5, start: '2027-02-01T08:00:00.000Z', end: '2027-02-08T07:59:59.999Z', isOffWeek: false },
];
const at = (day) => new Date(`${day}T12:00:00-08:00`);
const members = ['u1', 'u2', 'u3', 'u4'];
const active = { id: 'L', name: 'L', status: 'active', members, maxTeams: 4, ownerId: 'u2', schedule: { regularSeasonWeeks: [1, 2, 4] } };
const state = (league, extra = {}) => homeCardState({ league, uid: ME, teams, seasonWeeks: weeks, now: at('2027-01-13'), ...extra });

// Helpers
check('weekForDate: Wednesday of week 2', weekForDate(weeks, at('2027-01-13')).week === 2);
check('weekForDate: Sunday night Pacific is still week 2', weekForDate(weeks, new Date('2027-01-18T07:00:00Z')).week === 2);
check('weekForDate: outside the map uses the fallback', weekForDate(weeks, at('2027-03-01'), 7).week === 7);
check('rankTeams: win % then points', rankTeams(teams).map(t => t.id).join() === 't2,t1,t3,t4');

// Pre-draft
let s = state({ ...active, status: 'pending', members: ['u1', 'u2'], inviteCode: '123456' });
check('filling: 2 of 4, invite code, Matchup off', s.kind === 'filling' && s.joined === 2 && s.inviteCode === '123456' && !s.matchupEnabled);
s = state({ ...active, status: 'pending', ownerId: 'u1' });
check('unscheduled: commissioner can set the draft', s.kind === 'unscheduled' && s.isCommissioner === true);
s = state({ ...active, status: 'pending' });
check('unscheduled: others wait', s.kind === 'unscheduled' && s.isCommissioner === false);
s = state({ ...active, status: 'pending', draftDate: '2027-01-20T02:00:00Z' });
check('scheduled: countdown target', s.kind === 'scheduled' && s.draftDate === '2027-01-20T02:00:00Z');
s = state({ ...active, status: 'pending', draftDate: new Date(at('2027-01-13').getTime() + 30 * 60000).toISOString() });
check('lobby: draft within the hour', s.kind === 'lobby');
s = state({ ...active, status: 'drafting' }, { draft: { currentTeamOnClock: 'u1', currentPickIndex: 3 } });
check("drafting: you're up, pick 4", s.kind === 'drafting' && s.myTurn && s.pick === 4);
s = state({ ...active, status: 'drafting' }, { draft: { currentTeamOnClock: 'u3', currentPickIndex: 5 } });
check('drafting: someone else on the clock', s.kind === 'drafting' && !s.myTurn && s.pick === 6);

// Preseason
s = state(active, { now: at('2026-12-28'), matchups: [{ week: 1, homeTeamId: 't3', awayTeamId: 't1' }] });
check('preseason: week 1 opponent and start date', s.kind === 'preseason' && s.opponent?.id === 't3' && s.startDate === weeks[0].start && !s.matchupEnabled);

// In season
const w2 = [{ week: 2, homeTeamId: 't1', awayTeamId: 't2', status: 'pending', homeScore: 0, awayScore: 0 }, { week: 2, homeTeamId: 't3', awayTeamId: 't4' }];
s = state(active, { matchups: w2 });
check('matchup: opponent, not scored yet, Matchup on', s.kind === 'matchup' && s.opponent?.id === 't2' && s.myScore === null && s.matchupEnabled);
check('matchup: record rank 2nd', s.rank === 2);
s = state(active, { matchups: [{ ...w2[0], liveScore: { home: 41.5, away: 38 } }, w2[1]] });
check('matchup: live score when present', s.myScore === 41.5 && s.oppScore === 38 && !s.final);
s = state(active, { matchups: [{ week: 2, homeTeamId: 't2', awayTeamId: 't1', status: 'completed', homeScore: 50, awayScore: 60 }] });
check('matchup: final score, away side', s.final && s.myScore === 60 && s.oppScore === 50);
s = state(active, { matchups: [{ week: 2, homeTeamId: 't2', awayTeamId: 't3' }] });
check('bye: others play, I do not', s.kind === 'bye' && !s.playoff && !s.matchupEnabled && s.matchupReason === 'Bye this week');
s = state(active, { now: at('2027-01-20'), matchups: [] });
check('off week: no PWHL games', s.kind === 'off_week' && s.matchupReason === 'No games this week');

// Playoffs
const po = { ...active, playoffs: { status: 'in_progress', seeds: ['t2', 't1', 't3', 't4'], alive: ['t2', 't1', 't3'], byes: [], round: 1, totalRounds: 2 } };
s = state(po, { now: at('2027-02-03'), matchups: [{ week: 5, isPlayoff: true, round: 1, roundWeeks: [5], homeTeamId: 't1', awayTeamId: 't3' }] });
check('playoffs: round 1 label', s.kind === 'matchup' && s.playoffLabel === 'Playoffs · Round 1');
s = state({ ...po, playoffs: { ...po.playoffs, round: 2 } }, { now: at('2027-02-03'), matchups: [{ week: 6, isPlayoff: true, round: 2, roundWeeks: [5, 6], homeTeamId: 't2', awayTeamId: 't1' }] });
check('playoffs: a two-week final is found in its first week', s.kind === 'matchup' && s.playoffLabel === 'Final');
s = state({ ...po, playoffs: { ...po.playoffs, byes: ['t1'] } }, { now: at('2027-02-03'), matchups: [{ week: 5, isPlayoff: true, round: 1, roundWeeks: [5], homeTeamId: 't3', awayTeamId: 't2' }] });
check('playoffs: first-round bye', s.kind === 'bye' && s.playoff);
s = state({ ...po, playoffs: { ...po.playoffs, alive: ['t2', 't3'] } }, { now: at('2027-02-03'), matchups: [] });
check('playoffs: eliminated', s.kind === 'eliminated' && !s.matchupEnabled);

// Complete
s = state({ ...active, playoffs: { status: 'complete', championTeamId: 't1' } });
check('complete: champion', s.kind === 'complete' && s.isChampion);
s = state({ ...active, playoffs: { status: 'complete', championTeamId: 't2' } });
check('complete: place and champion name', s.kind === 'complete' && !s.isChampion && s.place === '2nd' && s.champion?.id === 't2');
s = state({ ...active, playoffs: { status: 'none', reason: 'off' } });
check('complete: no playoffs, top of standings is champion', s.kind === 'complete' && s.champion?.id === 't2');

// No team found (league doc only) never throws
s = homeCardState({ league: active, uid: 'nobody', teams, seasonWeeks: weeks, now: at('2027-01-13'), matchups: w2 });
check('not on a team: bye, no crash', s.kind === 'bye' && s.myTeam === null);

console.log(failures ? `\n${failures} failed` : '\nAll passed');
process.exit(failures ? 1 : 0);
