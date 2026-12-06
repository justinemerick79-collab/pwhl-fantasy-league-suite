import { db } from '../firebase.js';
import { doc, getDoc } from 'firebase/firestore';

// Server-made season stats (functions/playerSeasonStats.js, mobile speed plan B1, 2026-12-05).
//   pwhl_player_seasons/{S}_{id}: every game's line for one player → the player card (one small read).
//   pwhl_season_stats/{S}: season totals of all players → the Players screen (one read).
// Before, both screens downloaded every game and box score of the season (≈7 MB at season end). The line and total
// rules here are a browser copy of the server's; test-player-season-stats.js checks they match the old browser code.

const PACIFIC_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' });
/** "YYYY-MM-DD" of the Pacific day containing `date` (league days are Pacific). */
export function pacificDay(date) {
  return PACIFIC_DAY.format(date instanceof Date ? date : new Date(date));
}

/** "Built" marker: pwhl_seasons/{S}.statsBuiltAt is written after the first server build of that season. */
async function seasonIsBuilt(seasonId) {
  const snap = await getDoc(doc(db, 'pwhl_seasons', String(seasonId)));
  return Boolean(snap.exists() && snap.data().statsBuiltAt);
}

/**
 * One player's games for the card. → games array ([] = built, no games), or null when the season has no server
 * build yet (the caller then uses the old path).
 */
export async function loadPlayerSeasonGames(seasonId, playerId) {
  const [snap, built] = await Promise.all([
    getDoc(doc(db, 'pwhl_player_seasons', `${seasonId}_${playerId}`)),
    seasonIsBuilt(seasonId),
  ]);
  if (snap.exists()) return snap.data().games || [];
  return built ? [] : null;
}

/** All players' season totals for the Players screen → { skaters, goalies }, or null when not built yet. */
export async function loadSeasonTotals(seasonId) {
  const snap = await getDoc(doc(db, 'pwhl_season_stats', String(seasonId)));
  if (!snap.exists()) return null;
  const d = snap.data();
  return { skaters: d.skaters || {}, goalies: d.goalies || {} };
}

// ── Totals from game lines (copy of functions/playerSeasonStats.js addSkaterLine / addGoalieLine) ──

const emptySkater = () => ({
  gamesPlayed: 0, goals: 0, assists: 0,
  powerPlayGoals: 0, powerPlayAssists: 0, powerPlayPoints: 0,
  shortHandedGoals: 0, shortHandedAssists: 0, shortHandedPoints: 0,
  pim: 0, plusMinus: 0, shotsOnGoal: 0, blockedShots: 0, hits: 0,
  timeOnIce: 0, averageTimeOnIce: 0,
});
const emptyGoalie = () => ({
  gamesPlayed: 0, wins: 0, losses: 0, overtimeLosses: 0,
  shotsSaved: 0, goalsAgainst: 0, shutouts: 0,
  timeOnIce: 0, averageTimeOnIce: 0,
});

/**
 * Season totals of one player from her games dated on or before `cutoffDay` ("YYYY-MM-DD", Pacific), in the shape of
 * fetchAggregatedStats' skaters[id] / goalies[id].
 */
export function totalsFromGames(games, cutoffDay, isGoalie) {
  const t = isGoalie ? emptyGoalie() : emptySkater();
  for (const g of games || []) {
    if (cutoffDay && g.date > cutoffDay) continue;
    const l = isGoalie ? g.goalie : g.skater;
    if (!l) continue;
    t.gamesPlayed += 1;
    if (isGoalie) {
      t.shotsSaved += l.saves;
      t.goalsAgainst += l.goalsAgainst;
      t.wins += l.wins;
      t.losses += l.losses;
      t.overtimeLosses += l.overtimeLosses;
      t.shutouts += l.shutouts;
      t.timeOnIce += l.timeOnIce;
    } else {
      t.goals += l.goals;
      t.assists += l.assists;
      t.powerPlayGoals += l.powerPlayGoals;
      t.powerPlayAssists += l.powerPlayAssists;
      t.shortHandedGoals += l.shortHandedGoals;
      t.shortHandedAssists += l.shortHandedAssists;
      t.pim += l.pim;
      t.plusMinus += l.plusMinus;
      t.shotsOnGoal += l.shotsOnGoal;
      t.blockedShots += l.blockedShots;
      t.hits += l.hits;
      t.powerPlayPoints = t.powerPlayGoals + t.powerPlayAssists;
      t.shortHandedPoints = t.shortHandedGoals + t.shortHandedAssists;
    }
  }
  t.averageTimeOnIce = t.gamesPlayed > 0 ? Math.round(t.timeOnIce / t.gamesPlayed) : 0;
  return t;
}

// ── One game in the card's "Last 5 games" (shared with pwhlService.fetchPlayerGameHistory) ──

export const DEFAULT_GAME_SCORING = {
  skaters: { goals: 2, assists: 1, plusMinus: 0.5, ppp: 0.5, shp: 0.5, sog: 0.1, hits: 0.1, blocks: 0.5, defensePoints: 0.5 },
  goalies: { wins: 4, otl: 1, ga: -2, saves: 0.2, shutouts: 3 },
};

/** Fantasy points of one game line ({goals, assists, plusminus, ppp, shp, shots, blocks, hits} or the goalie line). */
export function gameFantasyPoints(stats, pos, scoringSettings) {
  const scoring = scoringSettings || DEFAULT_GAME_SCORING;
  let pts = 0;
  if (pos === 'G') {
    const m = scoring.goalies || DEFAULT_GAME_SCORING.goalies;
    pts += stats.wins * (m.wins || 0);
    pts += stats.otl * (m.otl || 0);
    pts += stats.ga * (m.ga || 0);
    pts += stats.saves * (m.saves || 0);
    pts += stats.shutouts * (m.shutouts || 0);
  } else {
    const m = scoring.skaters || DEFAULT_GAME_SCORING.skaters;
    pts += stats.goals * (m.goals || 0);
    pts += stats.assists * (m.assists || 0);
    pts += stats.plusminus * (m.plusMinus || 0);
    pts += stats.ppp * (m.ppp || 0);
    pts += stats.shp * (m.shp || 0);
    pts += stats.shots * (m.sog || 0);
    pts += stats.hits * (m.hits || 0);
    pts += stats.blocks * (m.blocks || 0);
    if (pos === 'D' || pos === 'Defense') pts += (stats.goals + stats.assists) * (m.defensePoints || 0);
  }
  return Math.round(pts * 100) / 100;
}

/** "W 3-2" / "OTL 2-3" / "L 1-4" / "T 2-2", or undefined when a score is missing. */
export function gameResultText(myScore, oppScore, overtimeOrShootout) {
  if (myScore == null || oppScore == null || Number.isNaN(myScore) || Number.isNaN(oppScore)) return undefined;
  if (myScore > oppScore) return `W ${myScore}-${oppScore}`;
  if (myScore < oppScore) return `${overtimeOrShootout ? 'OTL' : 'L'} ${myScore}-${oppScore}`;
  return `T ${myScore}-${oppScore}`;
}

/** The card's last 5 games (newest first) from the server's game list, in fetchPlayerGameHistory's row shape. */
export function historyFromGames(games, cutoffDay, pos, scoringSettings) {
  const isGoalie = pos === 'G';
  const rows = [];
  for (const g of games || []) {
    if (cutoffDay && g.date > cutoffDay) continue;
    const l = isGoalie ? g.goalie : g.skater;
    if (!l) continue;
    const stats = isGoalie
      ? { wins: l.wins, otl: l.overtimeLosses, ga: l.goalsAgainst, saves: l.saves, shutouts: l.shutouts }
      : {
        goals: l.goals, assists: l.assists, plusminus: l.plusMinus,
        ppp: l.powerPlayGoals + l.powerPlayAssists, shp: l.shortHandedGoals + l.shortHandedAssists,
        shots: l.shotsOnGoal, blocks: l.blockedShots, hits: l.hits,
      };
    rows.push({
      gameId: g.gameId,
      date: g.date,
      dateWithDay: g.dateWithDay || g.date,
      matchupLabel: g.home ? `vs ${g.opp}` : `@ ${g.opp}`,
      result: gameResultText(g.ownGoals, g.oppGoals, g.otOrSo),
      stats,
      points: gameFantasyPoints(stats, pos, scoringSettings),
      gameDate: new Date(`${g.date}T12:00:00`),
    });
  }
  rows.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  return rows.slice(0, 5);
}
