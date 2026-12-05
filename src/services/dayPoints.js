// One day's fantasy points and stat lines from a `daily_game_stats/{date}` document (written by Cloud Functions).
// Shared by statsEngine.fetchDailyPlayerPointsFromSnapshot and the Roster screen, which already listens to the
// day's document (useLiveDay) and so needs no second read.

/**
 * @param {object|null} data      the document's data, or null when the day has no document
 * @param {string|null} leagueId  the league's own scoring (`leaguePoints[leagueId]`) wins when present
 * @returns {{ pointsMap: Object<string, number>, statsMap: Object<string, object> }}
 */
export function dayPointsFromDoc(data, leagueId = null) {
  const pointsMap = {};
  const statsMap = {};
  if (!data) return { pointsMap, statsMap };

  if (data.playerPoints) {
    for (const [playerId, entry] of Object.entries(data.playerPoints)) {
      if (typeof entry === 'object' && entry && entry.stats) statsMap[playerId] = entry.stats;
    }
  }

  if (leagueId && data.leaguePoints && data.leaguePoints[leagueId]) {
    Object.assign(pointsMap, data.leaguePoints[leagueId]);
  } else if (data.playerPoints) {
    for (const [playerId, entry] of Object.entries(data.playerPoints)) {
      // Backward compat: old documents stored a flat number.
      pointsMap[playerId] = (typeof entry === 'object' && entry && entry.fantasyPoints !== undefined) ? entry.fantasyPoints : entry;
    }
  }
  return { pointsMap, statsMap };
}
