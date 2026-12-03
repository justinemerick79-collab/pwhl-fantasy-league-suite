// League VORP (src/services/leagueValue.js). Pure logic, no emulator: npx tsx test-league-value.js
import { rosteredCounts, leagueValues } from './src/services/leagueValue.js';

let failed = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`); if (!ok) failed++; };

const eight = rosteredCounts(null, 8);
check('8 teams, default roster: 65 F / 44 D / 11 G', eight.F === 65 && eight.D === 44 && eight.G === 11, JSON.stringify(eight));
const four = rosteredCounts({ rosterSettings: { forwards: { starters: 6 }, defense: { starters: 4 }, goalies: { starters: 1 }, bench: 4 } }, 4);
check('fewer teams roster fewer players', four.F < eight.F && four.G < eight.G, JSON.stringify(four));
const noBench = rosteredCounts({ rosterSettings: { forwards: { starters: 6 }, defense: { starters: 4 }, goalies: { starters: 2 }, bench: 0 } }, 6);
check('no bench: teams × starters', noBench.F === 36 && noBench.D === 24 && noBench.G === 12, JSON.stringify(noBench));

const entries = [];
for (let i = 0; i < 100; i++) entries.push({ id: `f${i}`, pos: 'F', points: 100 - i });
for (let i = 0; i < 20; i++) entries.push({ id: `g${i}`, pos: 'G', points: 150 - 5 * i });
const board = leagueValues(entries, null, 8);
check('replacement forward = the 66th', board.get('f0').replacement === 35 && board.get('f65').vorp === 0);
check('replacement goalie = the 12th', board.get('g0').replacement === 95 && board.get('g11').vorp === 0);
check('rank follows VORP, not raw points', board.get('f0').rank === 1 && board.get('g0').rank > 1,
  `f0 ${board.get('f0').rank}, g0 ${board.get('g0').rank}`);
const small = leagueValues(entries, null, 4);
check('a smaller league has a better replacement, so lower VORP', small.get('g0').vorp < board.get('g0').vorp && small.get('f0').vorp < board.get('f0').vorp);
check('an empty list gives an empty board', leagueValues([], null, 8).size === 0);

console.log(failed ? `\n${failed} check(s) failed` : '\nAll league value checks passed');
process.exit(failed ? 1 : 0);
