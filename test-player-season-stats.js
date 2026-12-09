/**
 * test-player-season-stats.js
 *
 * Server-made season stats (functions/playerSeasonStats.js, mobile speed plan B1) against the old browser code they
 * replace, over the same box scores: the saved final of game 358 plus three changed copies (other stat values, power-play
 * and short-handed goals, "+2" style plus/minus, a goalie split over two entries, a goalie with no time, and a game
 * after the test cutoff). Checks:
 *   1. pwhl_season_stats totals = statsEngine.fetchAggregatedStats (every player, every field)
 *   2. the card's totals from pwhl_player_seasons (playerSeasonStats.totalsFromGames) = the same, with and without a cutoff
 *   3. the card's last 5 games (historyFromGames) = pwhlService.fetchPlayerGameHistory (ids, results, stats, points)
 *   4. statsEngine.fetchSeasonStats reads the server doc; a season with no build falls back
 *   5. the dirty mark and the scheduled rebuild (rebuild once, then nothing); a player with no game left is removed
 *   6. rules: signed-in users read both collections, nobody writes them
 * Writes only to the emulator and removes what it wrote. No network.
 *
 *   firebase emulators:exec --only firestore,auth "npx tsx test-player-season-stats.js"
 */
import fs from "node:fs";
import { createRequire } from "module";
import { connectAuthEmulator, createUserWithEmailAndPassword, signInWithEmailAndPassword } from "firebase/auth";
import { connectFirestoreEmulator, doc as cDoc, setDoc as cSetDoc, getDoc as cGetDoc } from "firebase/firestore";
import { requireEmulator, emulatorHosts } from "./test-support.js";
import { db as clientDb, auth } from "./src/firebase.js";
import { fetchAggregatedStats, fetchSeasonStats } from "./src/services/statsEngine.js";
import { fetchPlayerGameHistory } from "./src/services/pwhlService.js";
import { loadPlayerSeasonGames, totalsFromGames, historyFromGames } from "./src/services/playerSeasonStats.js";

// The browser services read localStorage for the active league; under Node there is none (no league = no simulation).
globalThis.localStorage ??= { getItem: () => null, setItem: () => {}, removeItem: () => {} };

requireEmulator("test-player-season-stats.js");
const hosts = emulatorHosts();
connectFirestoreEmulator(clientDb, hosts.firestore.host, hosts.firestore.port);
connectAuthEmulator(auth, hosts.authUrl, { disableWarnings: true });

process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || "pwhl-fantasy-mobile-26";
const require = createRequire(import.meta.url);
const fnRequire = createRequire(new URL("./functions/index.js", import.meta.url));
const { initializeApp } = fnRequire("firebase-admin/app");
const { getFirestore } = fnRequire("firebase-admin/firestore");
const adb = getFirestore(initializeApp({ projectId: process.env.GCLOUD_PROJECT }, "test-player-season-stats"));
const { rebuildSeasonStats, markSeasonStatsDirty, rebuildDirtySeasons } = require("./functions/playerSeasonStats.js");

const S = "9960";
const UNBUILT = "9961";
const SCORING = {
  skaters: { goals: 3, assists: 2, plusMinus: 1, ppp: 1, shp: 2, sog: 0.2, hits: 0.3, blocks: 0.4, defensePoints: 1 },
  goalies: { wins: 5, otl: 2, ga: -1, saves: 0.1, shutouts: 4 },
};

let failures = 0;
const check = (ok, label) => { console.log(`${ok ? "✅" : "❌"} ${label}`); if (!ok) failures++; };
function same(a, b) {
  const ok = JSON.stringify(sortKeys(a)) === JSON.stringify(sortKeys(b));
  if (!ok) {
    for (const k of new Set([...Object.keys(a || {}), ...Object.keys(b || {})])) {
      if (JSON.stringify(sortKeys(a?.[k])) !== JSON.stringify(sortKeys(b?.[k]))) { console.log("   differs at", k, JSON.stringify(a?.[k]), "vs", JSON.stringify(b?.[k])); break; }
    }
  }
  return ok;
}
function sortKeys(v) {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === "object") return Object.fromEntries(Object.keys(v).sort().map(k => [k, sortKeys(v[k])]));
  return v;
}

// The browser keeps an all-zero row for a goalie who dressed but never played; the screens read a missing row as {}.
const playedOnly = (rows) => Object.fromEntries(Object.entries(rows).filter(([, t]) => t.gamesPlayed > 0));

// ── Fixtures ──
const base = JSON.parse(fs.readFileSync("test-fixtures/gamesummary-358-final.json", "utf8")).GC.Gamesummary;
const clone = (o) => JSON.parse(JSON.stringify(o));
const HOME = "TOR", AWAY = "BOS";

function variantA() { return clone(base); }
function variantB() {
  const s = clone(base);
  s.home_team_lineup.players.forEach((p, i) => {
    p.goals = String((i % 3 === 0) ? 1 : 0);
    p.shots_on = String(i % 5);
    p.hits = String((i * 7) % 4);
    p.shots_blocked_by_player = String(i % 2);
    p.plusminus = i % 2 ? `+${i % 3}` : `-${i % 2 + 1}`;
  });
  s.visitor_team_lineup.players.forEach((p, i) => { p.plusminus = i % 4 === 0 ? "" : String(i % 3 - 1); p.pim = String(i % 3 * 2); });
  s.goals.forEach((g, i) => { g.power_play = i % 3 === 0 ? "1" : "0"; g.short_handed = i % 4 === 1 ? 1 : "0"; });
  return s;
}
function variantC() {
  const s = clone(base);
  // Home goalie's game split over two entries (merged per game); a visitor goalie entry with no time (did not play).
  const g = s.goalies.home[0];
  const half = Math.floor(Number(g.seconds || 0) / 2);
  s.goalies.home = [
    { ...g, seconds: String(half), secs: String(half), saves: "10", goals_against: "1", win: "1" },
    { ...g, seconds: String(half), secs: String(half), saves: "7", goals_against: "2", win: "0" },
  ];
  s.goalies.visitor.push({ ...s.goalies.visitor[0], player_id: "999001", seconds: "0", secs: "0", secs_mmss: "0:00", saves: "0", goals_against: "0", win: "0", loss: "0" });
  s.goals.forEach((x, i) => { x.short_handed = i % 2 ? "1" : "0"; });
  return s;
}
const GAMES = [
  { id: "996001", date: "2026-11-25", summary: variantA(), home: 5, away: 3, ot: "0" },
  { id: "996002", date: "2026-11-28", summary: variantB(), home: 2, away: 3, ot: "1" },
  { id: "996003", date: "2026-12-02", summary: variantC(), home: 4, away: 4, ot: "0" },
];
const CUTOFF = new Date("2026-11-30T12:00:00");
const CUTOFF_DAY = "2026-11-30";
const FAR = new Date("2027-06-30T12:00:00");
const FAR_DAY = "2027-06-30";

async function seed() {
  const batch = adb.batch();
  for (const g of GAMES) {
    batch.set(adb.doc(`pwhl_games/${S}_${g.id}`), {
      game_id: g.id, season_id: S, status: "4", date_played: g.date, date_with_day: `Day, ${g.date}`,
      home_team: "3", visiting_team: "1", home_team_code: HOME, visiting_team_code: AWAY,
      home_goal_count: String(g.home), visiting_goal_count: String(g.away), overtime: g.ot, shootout: "0",
    });
    batch.set(adb.doc(`pwhl_game_summaries/${g.id}`), { ...g.summary, season_id: S, game_id: g.id });
  }
  // A game with no box score yet (counted nowhere).
  batch.set(adb.doc(`pwhl_games/${S}_996009`), { game_id: "996009", season_id: S, status: "1", date_played: "2026-12-20", home_team_code: HOME, visiting_team_code: AWAY });
  // An unplayed game with an empty box score (the feed's shape before puck drop; production holds one for every
  // scheduled game): adds nothing and is not counted.
  batch.set(adb.doc(`pwhl_games/${S}_996010`), { game_id: "996010", season_id: S, status: "1", date_played: "2026-12-21", home_team_code: HOME, visiting_team_code: AWAY });
  batch.set(adb.doc(`pwhl_game_summaries/996010`), { season_id: S, game_id: "996010", home_team_lineup: { players: [] }, visitor_team_lineup: { players: [] }, goalies: { home: [], visitor: [] }, goals: [], meta: { final: "0" } });
  batch.set(adb.doc(`pwhl_seasons/${S}`), { season_id: S, season_name: "Test season stats" });
  batch.set(adb.doc(`pwhl_seasons/${UNBUILT}`), { season_id: UNBUILT, season_name: "Test unbuilt" });
  await batch.commit();
}

async function wipe() {
  for (const [coll, field] of [["pwhl_games", "season_id"], ["pwhl_game_summaries", "season_id"], ["pwhl_player_seasons", "season_id"]]) {
    const snap = await adb.collection(coll).where(field, "in", [S, UNBUILT]).get();
    await Promise.all(snap.docs.map(d => d.ref.delete()));
  }
  await Promise.all([S, UNBUILT].flatMap(s => [adb.doc(`pwhl_season_stats/${s}`).delete(), adb.doc(`pwhl_seasons/${s}`).delete()]));
}

try {
  await wipe();
  await seed();
  const email = "season_stats_test@example.com";
  try { await createUserWithEmailAndPassword(auth, email, "TempPassword123!"); } catch { await signInWithEmailAndPassword(auth, email, "TempPassword123!"); }

  // ── 1. Season totals doc = browser aggregation ──
  const r = await rebuildSeasonStats(adb, S, { log: () => {} });
  check(r.games === 3 && r.players > 30, `build: 3 games (an empty box score not counted), ${r.players} players`);
  const doc = (await adb.doc(`pwhl_season_stats/${S}`).get()).data();
  const old = await fetchAggregatedStats(S, FAR);
  check(Object.keys(old.skaters).length > 30 && same(doc.skaters, old.skaters), `skater totals match the browser (${Object.keys(doc.skaters).length} players)`);
  check(Object.keys(old.goalies).length >= 2 && same(doc.goalies, playedOnly(old.goalies)), `goalie totals match the browser (${Object.keys(doc.goalies).length} goalies; the browser's 0-game rows read the same as no row)`);
  check(!doc.goalies["999001"], "a goalie with no time is not counted");

  // ── 2 and 3. The card's record, per player ──
  const oldCut = await fetchAggregatedStats(S, CUTOFF);
  const ids = (await adb.collection("pwhl_player_seasons").where("season_id", "==", S).get()).docs.map(d => d.data().player_id);
  let totalsOk = 0, cutOk = 0, histOk = 0;
  const mismatches = [];
  for (const id of ids) {
    const games = await loadPlayerSeasonGames(S, id);
    const isGoalie = Boolean(old.goalies[id]);
    const pos = isGoalie ? "G" : (Number(id) % 3 === 0 ? "D" : "F"); // D on some, to cover the defence bonus
    const want = (isGoalie ? old.goalies[id] : old.skaters[id]) || null;
    if (want && same(totalsFromGames(games, FAR_DAY, isGoalie), want)) totalsOk++; else mismatches.push(`totals ${id}`);
    const wantCut = (isGoalie ? oldCut.goalies[id] : oldCut.skaters[id]);
    const gotCut = totalsFromGames(games, CUTOFF_DAY, isGoalie);
    if (wantCut ? same(gotCut, wantCut) : gotCut.gamesPlayed === 0) cutOk++; else mismatches.push(`cutoff ${id}`);
    // Old history labels by the player's team code; all fixture players keep their side, so pass that side's code.
    const side = games.find(g => (isGoalie ? g.goalie : g.skater))?.home ? HOME : AWAY;
    const oldHist = await fetchPlayerGameHistory(id, pos, side, S, FAR, SCORING);
    const newHist = historyFromGames(games, FAR_DAY, pos, SCORING);
    const strip = (rows) => rows.map(x => ({ gameId: String(x.gameId), label: x.matchupLabel, result: x.result, stats: x.stats, points: x.points }));
    if (same(strip(oldHist), strip(newHist))) histOk++; else mismatches.push(`history ${id}`);
  }
  check(totalsOk === ids.length, `card totals match the browser for ${totalsOk}/${ids.length} players`);
  check(cutOk === ids.length, `card totals up to a cutoff date match for ${cutOk}/${ids.length} players`);
  check(histOk === ids.length, `last 5 games match (ids, labels, results, stats, points) for ${histOk}/${ids.length} players`);
  if (mismatches.length) console.log("   mismatches:", mismatches.slice(0, 8).join(", "));

  // ── 4. Players screen reader ──
  const viaDoc = await fetchSeasonStats(S, FAR);
  check(same(viaDoc.skaters, doc.skaters), "fetchSeasonStats reads the server doc");
  check(await loadPlayerSeasonGames(UNBUILT, "1") === null, "a season with no build → null (the card uses the old path)");

  // ── 5. Dirty mark and scheduled rebuild ──
  await markSeasonStatsDirty(adb, S);
  let runs = await rebuildDirtySeasons(adb, { log: () => {} });
  check(runs.some(x => x.seasonId === S), "a marked season is rebuilt by the scheduled job");
  check((await loadPlayerSeasonGames(S, "123456789")).length === 0, "after a build, a player with no game → [] (no stats, not the old path)");
  runs = await rebuildDirtySeasons(adb, { log: () => {} });
  check(!runs.some(x => x.seasonId === S), "an unchanged season is not rebuilt again");
  // Remove one game: a player who played only there loses the record.
  const onlyIn3 = "999002";
  const s3 = clone(GAMES[2].summary);
  s3.visitor_team_lineup.players.push({ ...s3.visitor_team_lineup.players[0], player_id: onlyIn3 });
  await adb.doc(`pwhl_game_summaries/${GAMES[2].id}`).set({ ...s3, season_id: S, game_id: GAMES[2].id });
  await rebuildSeasonStats(adb, S, { log: () => {} });
  check((await adb.doc(`pwhl_player_seasons/${S}_${onlyIn3}`).get()).exists, "a new player gets a record");
  await adb.doc(`pwhl_game_summaries/${GAMES[2].id}`).delete();
  const r2 = await rebuildSeasonStats(adb, S, { log: () => {} });
  check(!(await adb.doc(`pwhl_player_seasons/${S}_${onlyIn3}`).get()).exists && r2.removed >= 1, "a player with no game left loses the record");

  // ── 6. Rules ──
  check((await cGetDoc(cDoc(clientDb, "pwhl_season_stats", S))).exists(), "signed in: can read pwhl_season_stats");
  let refused = 0;
  for (const path of [`pwhl_season_stats/${S}`, `pwhl_player_seasons/${S}_1`]) {
    try { await cSetDoc(cDoc(clientDb, path), { hacked: true }); } catch (e) { if (e.code === "permission-denied") refused++; }
  }
  check(refused === 2, "signed in: cannot write either collection");
} catch (err) {
  console.error(err);
  failures++;
} finally {
  await wipe();
}

console.log(failures ? `\n${failures} failed` : "\nAll passed");
process.exit(failures ? 1 : 0);
