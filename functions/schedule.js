/**
 * Regular-season matchup schedule for real (non-simulation) leagues.
 *
 * Generated once, when a league's draft completes. Matchups are written to
 * fantasy_leagues/{id}/matchups/week_{W}_matchup_{i} in the same shape the
 * simulation league uses, so settlement (finalizeLeagueWeek) and the Matchup
 * screen read them unchanged.
 *
 * Week boundaries come from pwhl_seasons/{season_id}.weeks. There is no
 * default: a season without its week map is skipped loudly (see CLAUDE.md).
 *
 * A league plays MATCHUP PERIODS (matchupPeriods.js), not raw calendar weeks: a short calendar week (the opening
 * weekend, a stub before a break) joins its neighbour, so one matchup can cover two calendar weeks. A matchup is
 * stored under its period's LAST calendar week, with `roundWeeks` (every calendar week it covers) and `roundStart`
 * when it covers more than one — the same shape as a multi-week playoff round, so settlement and live scores score
 * it over the whole period. Every regular matchup also carries `leagueWeek` (1, 2, … — the number the app shows).
 * league.schedule.periods lists the league's periods for the screens (src/services/leaguePeriods.js).
 */
const { Timestamp } = require("firebase-admin/firestore");
const { resolveLeagueSeasonId } = require("./leagueSeason");
const { roundCount, bracketSize } = require("./playoffs");
const { buildMatchupPeriods } = require("./matchupPeriods");

const BYE = null;

/**
 * Round-robin pairings by the circle method. Every team meets every other team
 * once per cycle. With an odd team count, one team has a bye each round
 * (no matchup document is written for it).
 *
 * @param {string[]} teamIds
 * @returns {Array<Array<[string, string]>>} rounds of [home, away] pairs
 */
function buildRoundRobin(teamIds) {
  const list = [...teamIds];
  if (list.length % 2 === 1) list.push(BYE);
  const n = list.length;
  const rounds = [];
  for (let r = 0; r < n - 1; r++) {
    const pairs = [];
    for (let i = 0; i < n / 2; i++) {
      // Alternate the fixed team's side so it is not always at home.
      let home = list[i];
      let away = list[n - 1 - i];
      if (i === 0 && r % 2 === 1) [home, away] = [away, home];
      if (home !== BYE && away !== BYE) pairs.push([home, away]);
    }
    rounds.push(pairs);
    // Rotate every position except the first.
    list.splice(1, 0, list.pop());
  }
  return rounds;
}

/** Playoff rounds needed for a bracket of `playoffTeams` (byes fill a 6-team bracket; at most 3 rounds). */
function playoffRoundCount(playoffTeams) {
  return roundCount(Math.max(0, Number(playoffTeams) || 0));
}

/**
 * Pure planning step: which matchup periods to schedule, and who plays whom.
 *
 * @param {object} p
 * @param {string[]} p.teamIds
 * @param {Array<object>} p.seasonWeeks  pwhl_seasons/{S}.weeks
 * @param {number} p.afterMs   only periods whose first game starts at or after this time are used (the draft's end)
 * @param {object} [p.scheduleSettings] { matchupDuration, playoffTeams, playoffDuration }
 * @returns {{ ok: true, regularWeeks: number[], playoffWeeks: number[], periods: object[],
 *             matchups: Array<{week:number, leagueWeek:number, roundWeeks?:number[], roundStart?:string,
 *             homeTeamId:string, awayTeamId:string}> }
 *          | { ok: false, reason: string }}
 *   periods: [{ n, weeks, start, end, playoff, extended, reason }] — n is the league's week number.
 */
function planSchedule({ teamIds, seasonWeeks, afterMs, scheduleSettings = {} }) {
  if (!Array.isArray(teamIds) || teamIds.length < 2) {
    return { ok: false, reason: `needs at least 2 teams, has ${teamIds ? teamIds.length : 0}` };
  }
  if (!Array.isArray(seasonWeeks) || seasonWeeks.length === 0) {
    return { ok: false, reason: "season has no `weeks` array" };
  }

  // A period whose first puck drop is after the draft. Before 2026-12-05 the test was "the calendar week starts
  // after the draft", so a season opening on a Saturday after a mid-week draft lost its opening weekend.
  const future = buildMatchupPeriods(seasonWeeks).filter(p => Date.parse(p.firstGameAt) >= afterMs);

  const playoffTeams = bracketSize(scheduleSettings.playoffTeams, teamIds.length);
  const playoffCount = playoffRoundCount(playoffTeams) * Math.max(1, Number(scheduleSettings.playoffDuration) || 1);
  const regularCount = future.length - playoffCount;

  if (regularCount < 1) {
    return {
      ok: false,
      reason: `only ${future.length} game week(s) remain after the draft; ` +
        `${playoffCount} are needed for playoffs, leaving none for the regular season`
    };
  }

  const periods = future.map((p, i) => ({
    n: i + 1,
    weeks: p.weeks,
    start: p.start,
    end: p.end,
    playoff: i >= regularCount,
    extended: p.extended,
    reason: p.reason,
  }));
  const regular = periods.slice(0, regularCount);

  // matchupDuration > 1 keeps the same pairing for that many consecutive periods.
  // Each period is still settled on its own.
  const duration = Math.max(1, Number(scheduleSettings.matchupDuration) || 1);
  const rounds = buildRoundRobin(teamIds);
  const matchups = [];
  regular.forEach((p, idx) => {
    const roundIdx = Math.floor(idx / duration);
    const cycle = Math.floor(roundIdx / rounds.length);
    const pairs = rounds[roundIdx % rounds.length];
    const week = p.weeks[p.weeks.length - 1];
    const span = p.weeks.length > 1 ? { roundWeeks: p.weeks, roundStart: p.start } : {};
    for (const [home, away] of pairs) {
      // Swap home and away on every second pass through the round-robin.
      const swap = cycle % 2 === 1;
      matchups.push({ week, leagueWeek: p.n, ...span, homeTeamId: swap ? away : home, awayTeamId: swap ? home : away });
    }
  });

  return {
    ok: true,
    regularWeeks: regular.flatMap(p => p.weeks),
    playoffWeeks: periods.slice(regularCount).flatMap(p => p.weeks),
    periods,
    matchups
  };
}

/** Loads what planning needs: the season's week map and the league's teams. → { seasonId, seasonWeeks, teams } | { error } */
async function loadPlanInputs(db, leagueId, league) {
  const seasonId = await resolveLeagueSeasonId(db, leagueId, league);
  if (!seasonId) {
    console.error(`[Schedule] League ${leagueId} skipped: no season_id and no active season.`);
    return { error: "league has no season_id" };
  }
  const seasonSnap = await db.collection("pwhl_seasons").doc(seasonId).get();
  const seasonWeeks = seasonSnap.exists ? seasonSnap.data().weeks : null;
  if (!Array.isArray(seasonWeeks) || seasonWeeks.length === 0) {
    console.error(
      `[Schedule] League ${leagueId} skipped: season ${seasonId} has no \`weeks\` array ` +
      `(pwhl_seasons/${seasonId}). Run the season sync so generateWeeksList() populates it.`
    );
    return { error: `season ${seasonId} has no weeks` };
  }
  const teamsSnap = await db.collection("fantasy_leagues").doc(leagueId).collection("teams").get();
  const teams = teamsSnap.docs.map(d => ({ id: d.id, ...d.data() }));
  return { seasonId, seasonWeeks, teams };
}

function planFor(league, teams, seasonWeeks, afterMs) {
  // Stable order so a retry produces the same schedule.
  const teamIds = teams.map(t => t.id).sort();
  return planSchedule({ teamIds, seasonWeeks, afterMs, scheduleSettings: league.scheduleSettings || {} });
}

/** Writes a plan's matchups and league.schedule. `deleteRefs`: old matchups to remove in the same batches. */
async function writePlan(db, leagueRef, teams, plan, { draftedAtMs, createdAtMs, deleteRefs = [] }) {
  const nameOf = Object.fromEntries(teams.map(t => [t.id, t.teamName || "Team"]));
  const createdAt = Timestamp.fromMillis(createdAtMs);
  const perWeekIndex = {};
  let batch = db.batch();
  let ops = 0;
  const step = async () => { if (++ops === 450) { await batch.commit(); batch = db.batch(); ops = 0; } };
  for (const ref of deleteRefs) { batch.delete(ref); await step(); }
  for (const m of plan.matchups) {
    perWeekIndex[m.week] = (perWeekIndex[m.week] || 0) + 1;
    const ref = leagueRef.collection("matchups").doc(`week_${m.week}_matchup_${perWeekIndex[m.week]}`);
    batch.set(ref, {
      ...m,
      homeTeamName: nameOf[m.homeTeamId],
      awayTeamName: nameOf[m.awayTeamId],
      homeScore: 0,
      awayScore: 0,
      status: "pending",
      createdAt
    });
    await step();
  }

  // Settlement starts from currentWeek. Point it at the first scheduled calendar week so
  // weeks that ended before the draft are not settled with no games.
  batch.update(leagueRef, {
    currentWeek: plan.regularWeeks[0],
    schedule: {
      regularSeasonWeeks: plan.regularWeeks,
      playoffWeeks: plan.playoffWeeks,
      periods: plan.periods,
      draftedAt: Timestamp.fromMillis(draftedAtMs),
      generatedAt: createdAt
    }
  });
  await batch.commit();
}

const describe = (plan) => plan.periods.map(p => `${p.playoff ? "P" : ""}${p.weeks.join("+")}`).join(", ");

/**
 * Writes the regular-season schedule for a league, once.
 *
 * Idempotent: if the league already has any matchup documents, or is a
 * simulation league (which builds its own), it does nothing.
 *
 * @returns {Promise<{status: 'created'|'skipped'|'error', reason?: string, count?: number}>}
 */
async function generateLeagueSchedule(db, leagueId, nowMs) {
  const leagueRef = db.collection("fantasy_leagues").doc(leagueId);
  const leagueSnap = await leagueRef.get();
  if (!leagueSnap.exists) return { status: "skipped", reason: "league not found" };
  const league = leagueSnap.data();

  if (league.isSimulation) return { status: "skipped", reason: "simulation league builds its own schedule" };

  const existing = await leagueRef.collection("matchups").limit(1).get();
  if (!existing.empty) return { status: "skipped", reason: "schedule already exists" };

  const inputs = await loadPlanInputs(db, leagueId, league);
  if (inputs.error) return { status: "error", reason: inputs.error };

  const plan = planFor(league, inputs.teams, inputs.seasonWeeks, nowMs);
  if (!plan.ok) {
    console.error(`[Schedule] League ${leagueId} skipped: ${plan.reason}.`);
    return { status: "error", reason: plan.reason };
  }
  await writePlan(db, leagueRef, inputs.teams, plan, { draftedAtMs: nowMs, createdAtMs: nowMs });

  console.log(`[Schedule] League ${leagueId}: ${plan.matchups.length} matchups; weeks (calendar) ${describe(plan)}.`);
  return { status: "created", count: plan.matchups.length };
}

/** The calendar weeks of each stored period, for comparing with a new plan. Leagues before 2026-12-05 have none. */
function storedShape(schedule) {
  if (Array.isArray(schedule?.periods) && schedule.periods.length) {
    return schedule.periods.map(p => `${p.playoff ? "P" : ""}${(p.weeks || []).join("+")}`).join(", ");
  }
  const regular = (schedule?.regularSeasonWeeks || []).map(String);
  const playoff = (schedule?.playoffWeeks || []).map(w => `P${w}`);
  return [...regular, ...playoff].join(", ");
}

/**
 * Keeps the schedules of a season's leagues in step with its week map. Run after each sync writes the map.
 *
 * A league whose stored periods differ from what the current map gives is rebuilt from scratch — same rules,
 * same draft time — but ONLY while none of its matchups has been settled. Once a matchup is settled the
 * schedule is frozen (a changed map is logged, not applied): records and standings must never be rewritten.
 * Simulation leagues are never touched.
 *
 * @returns {Promise<{rebuilt: Array<{leagueId:string, from:string, to:string, firstStart:string}>,
 *                    frozen: string[], unchanged: number}>}
 */
async function refreshSeasonSchedules(db, seasonId, { nowMs = Date.now(), log = console.log } = {}) {
  const sId = String(seasonId);
  // season_id is stored as text or as a number (CLAUDE.md, Conventions): read both.
  const byValue = await Promise.all([...new Set([sId, Number(sId)])].filter(v => v === v)
    .map(v => db.collection("fantasy_leagues").where("season_id", "==", v).get()));
  const leagueDocs = byValue.flatMap(q => q.docs);
  const out = { rebuilt: [], frozen: [], unchanged: 0 };
  for (const leagueSnap of leagueDocs) {
    const league = leagueSnap.data();
    if (league.isSimulation || !league.schedule?.generatedAt) continue;
    const leagueId = leagueSnap.id;
    const inputs = await loadPlanInputs(db, leagueId, league);
    if (inputs.error) continue;
    const draftedAtMs = (league.schedule.draftedAt || league.schedule.generatedAt).toMillis();
    const plan = planFor(league, inputs.teams, inputs.seasonWeeks, draftedAtMs);
    if (!plan.ok) continue;
    const from = storedShape(league.schedule);
    const to = describe(plan);
    if (from === to) { out.unchanged++; continue; }

    const matchupsSnap = await leagueSnap.ref.collection("matchups").get();
    if (matchupsSnap.docs.some(d => d.data().status === "completed") || league.playoffs) {
      log(`[Schedule] League ${leagueId}: week map changed (${from} → ${to}) but matchups are settled; schedule kept.`);
      out.frozen.push(leagueId);
      continue;
    }
    await writePlan(db, leagueSnap.ref, inputs.teams, plan, {
      draftedAtMs, createdAtMs: nowMs, deleteRefs: matchupsSnap.docs.map(d => d.ref)
    });
    log(`[Schedule] League ${leagueId}: rebuilt for the new week map (${from} → ${to}).`);
    out.rebuilt.push({ leagueId, from, to, firstStart: plan.periods[0].start });
  }
  return out;
}

module.exports = { buildRoundRobin, planSchedule, playoffRoundCount, generateLeagueSchedule, refreshSeasonSchedules, storedShape };
