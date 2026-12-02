// Playoff bracket shape, for the league manager's preview (LM Tools → Playoffs) and the playoff-team choices.
// Browser copy of the rules in functions/playoffs.js (roundCount, pairRound, MAX_PLAYOFF_TEAMS) — keep in step;
// test-league-manager.js checks that both give the same first round.
//
//  - No playoffs (0), or 2 up to min(8, team slots). At most 3 rounds: 2 teams = 1 round, 3–4 = 2, 5–8 = 3.
//  - Byes: the top seeds skip round 1 until the field is a power of two (6 teams → seeds 1 and 2).
//  - Every round, the best remaining seed plays the worst remaining seed (re-seeded each round).

export const MAX_PLAYOFF_TEAMS = 8;
export const MIN_LEAGUE_TEAMS = 4;
export const MAX_LEAGUE_TEAMS = 12;

export function playoffRoundCount(n) {
  const t = Math.min(Number(n) || 0, MAX_PLAYOFF_TEAMS);
  return t >= 2 ? Math.ceil(Math.log2(t)) : 0;
}

/** Choices for a league with `maxTeams` slots: 0 (no playoffs), then 2 … min(8, maxTeams). */
export function playoffTeamChoices(maxTeams) {
  const max = Math.min(MAX_PLAYOFF_TEAMS, Number(maxTeams) || 0);
  return [0, ...Array.from({ length: Math.max(0, max - 1) }, (_, i) => i + 2)];
}

/**
 * The bracket for `n` playoff teams, by seed. A slot is a seed number, or null when it is decided by an
 * earlier round (shown as an empty tile).
 * @returns {Array<{ round: number, label: string, byes: number[], games: Array<[number|null, number|null]> }>}
 */
export function previewBracket(n) {
  const size = Math.min(Number(n) || 0, MAX_PLAYOFF_TEAMS);
  const rounds = playoffRoundCount(size);
  if (rounds === 0) return [];
  const byeCount = 2 ** rounds - size;
  const out = [];
  let alive = Array.from({ length: size }, (_, i) => i + 1); // known seeds, best first
  let unknown = 0; // winners still to be decided (always worse seeds than the teams with a bye)
  for (let r = 1; r <= rounds; r++) {
    const byes = r === 1 ? alive.slice(0, byeCount) : [];
    const field = [...(r === 1 ? alive.slice(byeCount) : alive), ...Array(unknown).fill(null)];
    const games = [];
    for (let i = 0; i < field.length / 2; i++) games.push([field[i], field[field.length - 1 - i]]);
    out.push({ round: r, label: r === rounds ? 'Final' : `Round ${r}`, byes, games });
    alive = byes;
    unknown = games.length;
  }
  return out;
}
