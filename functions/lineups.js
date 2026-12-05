/**
 * Daily lineup saves, on the server (Phase 2 speed plan; CEO 2026-12-04: "lineup saves run on the server",
 * one small warm instance).
 *
 * Before, the browser saved lineups itself and firestore.rules could check only ownership and the date: a rule
 * cannot read each player's position (one read per player; the rule read limit is about 10). Now this callable
 * checks everything and the rules make `daily_lineups` server-only:
 *   - the caller owns the team;
 *   - the day is today or later (the league's simulation date, else the global one while test mode is on,
 *     else today in Pacific time — rosterActions.leagueNow);
 *   - every player is on the team;
 *   - each starter is in a slot of her position, and starter limits hold;
 *   - on today, no player whose slot changes has a game that has started.
 *
 * The lineup a change is compared with is the one that scores: the day's, else the last saved before it, else the
 * default from `activePlayers` — resolveLineup below, a copy of src/services/leagueService.js#resolveLineup.
 * KEEP THE TWO IN STEP (test-daily-lineups.js reads with the browser copy and saves through this one).
 */
const { HttpsError } = require("firebase-functions/v2/https");
const { normalizePosition } = require("./dailyGameStats");
const { leagueNow, resolvePosition } = require("./rosterActions");
const { pacificDateStr } = require("./dates");

const fail = (code, message) => new HttpsError(code, message);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const SLOT_RE = /^[FDG][1-9][0-9]?$/;

function teamPlayerIds(teamData) {
  return (teamData?.players || []).map(p => String(typeof p === "object" && p !== null ? (p.id || p.player_id || p) : p));
}

function rosterLimits(league) {
  const rs = league?.rosterSettings || {};
  return { F: rs.forwards?.starters ?? 6, D: rs.defense?.starters ?? 4, G: rs.goalies?.starters ?? 1 };
}

/** Same rule as the browser copy: day's lineup, else last saved, else default; cleaned against the team. */
function resolveLineup({ dayData, prevData, teamData, league, info }) {
  const owned = teamPlayerIds(teamData);
  const ownedSet = new Set(owned);
  const limits = rosterLimits(league);
  const posOf = (id) => info[String(id)]?.pos || "F";

  let rawActive = {};
  let rawBench = [];
  const base = dayData || prevData;
  if (base) {
    rawActive = base.activeLineup || {};
    rawBench = base.bench || [];
  } else {
    const counts = { F: 0, D: 0, G: 0 };
    (teamData?.activePlayers || []).map(String).forEach(pId => {
      const pos = posOf(pId);
      if (counts[pos] < limits[pos]) { counts[pos]++; rawActive[`${pos}${counts[pos]}`] = pId; }
      else rawBench.push(pId);
    });
    rawBench.push(...(teamData?.benchPlayers || []).map(String));
  }

  const activeLineup = {};
  const placed = new Set();
  Object.entries(rawActive).forEach(([slot, id]) => {
    if (!id) return;
    const pId = String(id);
    if (!ownedSet.has(pId) || placed.has(pId)) return;
    if (posOf(pId) !== slot.charAt(0)) return;
    activeLineup[slot] = pId;
    placed.add(pId);
  });
  const bench = [];
  [...rawBench.map(String), ...Object.values(rawActive).filter(Boolean).map(String), ...owned].forEach(pId => {
    if (ownedSet.has(pId) && !placed.has(pId)) { bench.push(pId); placed.add(pId); }
  });
  return { activeLineup, bench };
}

// A game's start, from the same fields as the screen (Roster.jsx#gameStartOf). A bare date is noon Pacific.
function gameStartMs(game) {
  const raw = String(game.GameDateISO8601 || game.date_time_played || game.date_played || game.date || "");
  if (DATE_RE.test(raw)) return new Date(`${raw}T12:00:00-08:00`).getTime();
  const ms = new Date(raw).getTime();
  return Number.isNaN(ms) ? Infinity : ms;
}

/** Player positions and PWHL teams for the league's season; the any-season fallback via resolvePosition. */
async function readPlayers(db, seasonId, ids) {
  const info = {};
  if (ids.length === 0) return info;
  const refs = ids.map(id => db.collection("pwhl_players").doc(`${seasonId}_${id}`));
  const snaps = await db.getAll(...refs);
  await Promise.all(snaps.map(async (snap, i) => {
    const id = ids[i];
    if (snap.exists) {
      const d = snap.data();
      info[id] = {
        pos: normalizePosition(d.position || d.pos),
        teamId: String(d.current_team_id || d.team_id || ""),
        name: d.name || `${d.first_name || ""} ${d.last_name || ""}`.trim() || id,
      };
      return;
    }
    // Not in the season (shown as team FA, so no game and never locked).
    info[id] = { pos: (await resolvePosition(db, null, null, id)) || "F", teamId: "", name: id };
  }));
  return info;
}

function cleanLineupInput(data) {
  const date = String(data.date || "");
  if (!DATE_RE.test(date)) throw fail("invalid-argument", "A lineup date (YYYY-MM-DD) is required.");
  const rawActive = data.activeLineup && typeof data.activeLineup === "object" ? data.activeLineup : {};
  const activeLineup = {};
  for (const [slot, id] of Object.entries(rawActive)) {
    if (!SLOT_RE.test(slot)) throw fail("invalid-argument", `Unknown lineup slot ${slot}.`);
    activeLineup[slot] = id === null || id === undefined || id === "" ? null : String(id);
  }
  if (!Array.isArray(data.bench) || data.bench.length > 40) throw fail("invalid-argument", "The bench must be a list of player ids.");
  const bench = data.bench.filter(v => v !== null && v !== undefined && v !== "").map(String);
  return { date, activeLineup, bench };
}

async function saveLineup(db, auth, data) {
  const leagueId = String(data.leagueId || "");
  const teamId = String(data.teamId || "");
  if (!leagueId || !teamId) throw fail("invalid-argument", "League and team are required.");
  const { date, activeLineup, bench } = cleanLineupInput(data);

  const leagueRef = db.collection("fantasy_leagues").doc(leagueId);
  const teamRef = leagueRef.collection("teams").doc(teamId);
  const lineups = teamRef.collection("daily_lineups");
  const dayRef = lineups.doc(date);

  const [leagueSnap, teamSnap, gamesSnap] = await Promise.all([
    leagueRef.get(),
    teamRef.get(),
    db.collection("pwhl_games").where("date_played", ">=", date).where("date_played", "<=", `${date}`).limit(50).get(),
  ]);
  if (!leagueSnap.exists || !teamSnap.exists) throw fail("not-found", "League or team not found.");
  const league = leagueSnap.data();
  if (teamSnap.data().ownerId !== auth.uid) throw fail("permission-denied", "You can change only your own lineup.");

  const now = await leagueNow(db, league);
  const today = pacificDateStr(now.getTime());
  if (date < today) throw fail("failed-precondition", "Cannot modify a roster lineup for a past date.");

  const newActiveIds = Object.values(activeLineup).filter(Boolean);
  // Ownership first (checked again inside the transaction against the latest team doc).
  const ownedNow = new Set(teamPlayerIds(teamSnap.data()));
  for (const pId of [...newActiveIds, ...bench]) {
    if (!ownedNow.has(pId)) throw fail("failed-precondition", `Player ${pId} is not on your master franchise roster.`);
  }
  const seasonId = String(league.season_id || "1");
  const info = await readPlayers(db, seasonId, [...new Set([...teamPlayerIds(teamSnap.data()), ...newActiveIds, ...bench])]);

  const limits = rosterLimits(league);
  const counts = { F: 0, D: 0, G: 0 };
  for (const [slot, pId] of Object.entries(activeLineup)) {
    if (!pId) continue;
    const slotPos = slot.charAt(0);
    const p = info[pId];
    if (p && p.pos !== slotPos) {
      throw fail("failed-precondition",
        `Cannot place ${p.name} in slot ${slot}: only ${slotPos === "F" ? "forwards" : slotPos === "D" ? "defenders" : "goalies"} fit.`);
    }
    counts[slotPos]++;
  }
  if (counts.F > limits.F) throw fail("failed-precondition", `Forwards limit exceeded. Max active forwards: ${limits.F}.`);
  if (counts.D > limits.D) throw fail("failed-precondition", `Defensemen limit exceeded. Max active defensemen: ${limits.D}.`);
  if (counts.G > limits.G) throw fail("failed-precondition", `Goalies limit exceeded. Max active goalies: ${limits.G}.`);

  const games = gamesSnap.docs.map(d => d.data());
  await db.runTransaction(async (tx) => {
    const [teamNow, dayNow, prevSnap] = await Promise.all([
      tx.get(teamRef),
      tx.get(dayRef),
      tx.get(lineups.where("date", "<", date).orderBy("date", "desc").limit(1)),
    ]);
    const teamData = teamNow.data();
    const owned = teamPlayerIds(teamData);
    for (const pId of [...newActiveIds, ...bench]) {
      if (!owned.includes(pId)) throw fail("failed-precondition", `Player ${pId} is not on your master franchise roster.`);
    }

    if (date === today) {
      const existing = resolveLineup({
        dayData: dayNow.exists ? dayNow.data() : null,
        prevData: prevSnap.empty ? null : prevSnap.docs[0].data(),
        teamData, league, info,
      });
      const slotOf = (lineup, benchIds, pId) => (benchIds.includes(pId) ? "bench"
        : (Object.keys(lineup).find(k => String(lineup[k]) === pId) || "none"));
      for (const pId of owned) {
        if (slotOf(existing.activeLineup, existing.bench, pId) === slotOf(activeLineup, bench, pId)) continue;
        const p = info[pId];
        if (!p?.teamId) continue;
        const game = games.find(g => String(g.home_team) === p.teamId || String(g.visiting_team) === p.teamId);
        if (game && now.getTime() >= gameStartMs(game)) {
          throw fail("failed-precondition", `Cannot swap ${p.name}. Their game has already started.`);
        }
      }
    }

    tx.set(dayRef, { date, activeLineup, bench, source: "user" });
  });
  return { ok: true };
}

module.exports = { saveLineup, resolveLineup, gameStartMs };
