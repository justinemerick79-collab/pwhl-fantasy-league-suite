// A team's fantasy points over a range of days, as the Matchup screen shows them. Browser copy of the rule in
// functions/dailyGameStats.js#calculateTeamWeekScore (settlement and Home's live score) — keep in step;
// test-live-scores.js checks that both give the same score.
//
// Per day: the day's saved lineup, else the most recent earlier saved lineup (as the server), else a default
// lineup from the team's active players by position. Only active-lineup slots score.
// One difference is deliberate and known: the browser skips a player sitting in a slot of the wrong position;
// the server counts it. Lineup saves (moveRosterPlayer) keep positions valid, so real lineups score the same.

/** The lineup that counts on `day`: that day's saved lineup, else the latest saved before it, else null. */
export function lineupForDay(lineups = {}, day) {
  if (lineups[day]?.activeLineup) return lineups[day];
  const before = Object.keys(lineups).filter(d => d < day && lineups[d]?.activeLineup).sort();
  return before.length ? lineups[before[before.length - 1]] : null;
}

/**
 * @param {object} p
 * @param {string[]} p.dates            "YYYY-MM-DD" days to count
 * @param {object} p.lineups            { "YYYY-MM-DD": daily_lineups doc }
 * @param {object|null} p.team          team doc (activePlayers for the default lineup)
 * @param {object} p.playersMap         { playerId: { pos } }
 * @param {object} p.pointsByDate       { "YYYY-MM-DD": { playerId: points } }
 * @param {object} [p.rosterSettings]   league rosterSettings (starter counts)
 * @returns {number}
 */
export function teamScoreForDates({ dates, lineups = {}, team, playersMap = {}, pointsByDate = {}, rosterSettings }) {
  if (!team) return 0;
  const fLimit = rosterSettings?.forwards?.starters ?? 6;
  const dLimit = rosterSettings?.defense?.starters ?? 4;
  const gLimit = rosterSettings?.goalies?.starters ?? 1;

  let score = 0;
  for (const day of dates) {
    const saved = lineupForDay(lineups, day);

    const activeLineup = {};
    if (saved) {
      for (const [slot, pId] of Object.entries(saved.activeLineup)) {
        if (!pId) continue;
        const info = playersMap[pId];
        if (!info) { activeLineup[slot] = pId; continue; }
        const pos = info.pos || 'F';
        if (slot.startsWith(pos)) activeLineup[slot] = pId;
      }
    } else {
      let fc = 0, dc = 0, gc = 0;
      for (const pId of (team.activePlayers || []).map(String)) {
        const pos = playersMap[pId]?.pos || 'F';
        if (pos === 'F' && fc < fLimit) activeLineup[`F${++fc}`] = pId;
        else if (pos === 'D' && dc < dLimit) activeLineup[`D${++dc}`] = pId;
        else if (pos === 'G' && gc < gLimit) activeLineup[`G${++gc}`] = pId;
      }
    }
    for (const pId of Object.values(activeLineup)) {
      if (pId) score += pointsByDate[day]?.[String(pId)] || 0;
    }
  }
  return score;
}
