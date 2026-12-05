/**
 * Roster-changing actions, on the server: draft picks, auto-draft flag, add/drop,
 * waiver claims, trades, and active/bench moves.
 *
 * These used to run in the browser, so firestore.rules had to let members write
 * rosters, draft, waiver and trade documents directly — and a manager could write
 * any roster they liked. Now the browser calls these callables
 * (src/services/leagueService.js keeps the same function names) and the rules make
 * those documents server-only. Every check the browser made is kept; the caller is
 * always `request.auth.uid`, never a uid sent by the browser.
 *
 * Error messages are the ones the app has always shown.
 */
const { HttpsError } = require("firebase-functions/v2/https");
const { Timestamp } = require("firebase-admin/firestore");
const { normalizePosition } = require("./dailyGameStats");
const { logActivity, addDropType } = require("./activityLog");
const { loadDraftPool, chooseFromPool } = require("./draftPool");

const DEFAULT_ROSTER = { bench: 4, forwards: { starters: 6 }, defense: { starters: 4 }, goalies: { starters: 1 } };

const fail = (code, message) => new HttpsError(code, message);

function asId(value, label) {
  if (value === undefined || value === null || value === "") throw fail("invalid-argument", `${label} is required.`);
  return String(value);
}
function asIdList(value, label) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > 30) throw fail("invalid-argument", `${label} must be a list of player ids.`);
  return value.map(v => asId(v, label));
}

async function isAdminUid(db, auth) {
  if (auth.token && auth.token.email === "justinemerick79@gmail.com") return true;
  const snap = await db.collection("users").doc(auth.uid).get();
  return snap.exists && snap.data().role === "admin";
}

/** Loads the league and refuses callers who are not members (admins pass). */
async function loadLeagueForMember(db, auth, leagueId) {
  const ref = db.collection("fantasy_leagues").doc(asId(leagueId, "League id"));
  const snap = await ref.get();
  if (!snap.exists) throw fail("not-found", "League not found.");
  const league = snap.data();
  const members = league.members || league.userIds || [];
  const admin = await isAdminUid(db, auth);
  if (!members.includes(auth.uid) && !admin) throw fail("permission-denied", "You are not a member of this league.");
  return { ref, league, admin };
}

function maxRosterSize(rosterSettings) {
  const r = rosterSettings || DEFAULT_ROSTER;
  return (r.bench ?? 4) + (r.forwards?.starters ?? 6) + (r.defense?.starters ?? 4) + (r.goalies?.starters ?? 1);
}

/**
 * "Now" for a league, as the browser computed it: a per-league simulation date,
 * else the global simulation date (a bare date means 08:00 Pacific), else the clock.
 */
async function leagueNow(db, league) {
  if (league.isSimulation === true && league.simulatedDate) {
    // A bare date is 08:00 Pacific, as in the browser (TimeTravelContext). Before 2026-12-04 it was read as
    // midnight UTC, which is 4 pm the day before in Pacific time.
    const raw = String(league.simulatedDate);
    const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T08:00:00-08:00` : raw);
    if (!isNaN(d.getTime())) return d;
  }
  const sim = await db.collection("admin_settings").doc("simulation_state").get();
  if (sim.exists) {
    const s = sim.data();
    if (s.testModeActive === true && s.current_simulated_date) {
      const raw = String(s.current_simulated_date);
      const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T08:00:00-08:00` : raw);
      if (!isNaN(d.getTime())) return d;
    }
  }
  return new Date();
}

function leagueSeason(league, activeSeasonId) {
  const sid = league.season_id;
  if (sid !== undefined && sid !== null && sid !== "") return String(sid);
  return activeSeasonId ? String(activeSeasonId) : null;
}

/**
 * A player's position. pwhl_players ids are "<seasonId>_<playerId>" while rosters and
 * picks hold the bare id: read the league season's doc, then any season's doc by
 * player_id. Only the built-in "pwhl_N" scouting pool uses fixed D/G id ranges.
 * Returns null when the player exists nowhere.
 */
async function resolvePosition(db, tx, seasonId, playerId) {
  const bareId = String(playerId);
  const get = (ref) => (tx ? tx.get(ref) : ref.get());
  if (seasonId) {
    const snap = await get(db.collection("pwhl_players").doc(`${seasonId}_${bareId}`));
    if (snap.exists) return normalizePosition(snap.data().position || snap.data().pos);
  }
  const ids = /^\d+$/.test(bareId) ? [bareId, Number(bareId)] : [bareId];
  const any = await get(db.collection("pwhl_players").where("player_id", "in", ids).limit(1));
  if (!any.empty) {
    const data = any.docs[0].data();
    return normalizePosition(data.position || data.pos);
  }
  const scout = /^pwhl_(\d+)$/.exec(bareId);
  if (scout) {
    const n = Number(scout[1]);
    if (n >= 12 && n <= 14) return "G";
    if (n >= 8 && n <= 11) return "D";
    return "F";
  }
  return null;
}

async function activeSeasonId(db) {
  const snap = await db.collection("app_settings").doc("active_season").get();
  return snap.exists ? snap.data().active_season_id : null;
}

// ─── Draft ────────────────────────────────────────────────────────────────

/**
 * One draft pick. A manual pick is only for the caller's own turn. An auto-pick
 * (isAutoPick) may be sent by any member once the clock has run out or when the team
 * on the clock is on auto-draft, and by the commissioner or an admin at any time
 * (the "force pick" tool). The team picking is always the one on the clock.
 */
async function submitDraftPick(db, auth, data) {
  const isAutoPick = data.isAutoPick === true;
  const timedOut = data.timedOut === true;
  // An auto-pick is chosen here, never by the browser: other managers cannot read the picker's private queue,
  // and one rule (functions/draftChoice.js) must decide. The browser's player id is ignored for auto-picks.
  let playerId = isAutoPick ? null : asId(data.playerId, "Player id");
  const expectedPickIndex = Number.isInteger(data.expectedPickIndex) ? data.expectedPickIndex : null;
  const { ref: leagueRef, league, admin } = await loadLeagueForMember(db, auth, data.leagueId);
  const draftRef = leagueRef.collection("draft").doc("state");
  const teamsSnap = await leagueRef.collection("teams").get();
  const teamRefByOwner = {};
  teamsSnap.forEach(d => { teamRefByOwner[d.data().ownerId] = d.ref; });
  const seasonId = leagueSeason(league, await activeSeasonId(db));
  const isCommissioner = (league.commissionerId || league.ownerId) === auth.uid;

  const checkTurn = (draftData) => {
    if (draftData.status !== "active") throw fail("failed-precondition", `Draft is not active. Current status: ${draftData.status}`);
    if (expectedPickIndex !== null && draftData.currentPickIndex !== expectedPickIndex) {
      throw fail("failed-precondition", "That pick was already made.");
    }
    const onClock = draftData.currentTeamOnClock;
    const isExpired = draftData.pickDeadline ? Timestamp.now().seconds > draftData.pickDeadline.seconds : true;
    if (!isAutoPick) {
      if (onClock !== auth.uid) throw fail("permission-denied", `It is not your turn to pick. Current picker on clock: ${onClock}`);
    } else {
      const onAutoDraft = draftData.autoDraftUsers?.[onClock] === true;
      if (!(isExpired || onAutoDraft || onClock === auth.uid || isCommissioner || admin)) {
        throw fail("failed-precondition", "The clock has not run out. Only the team on the clock can pick now.");
      }
    }
  };

  // Auto-pick: check the turn cheaply before loading the season pool (several browsers may ask at once).
  let pool = null;
  if (isAutoPick) {
    const pre = await draftRef.get();
    if (!pre.exists) throw fail("not-found", "League or draft state not found.");
    checkTurn(pre.data());
    pool = await loadDraftPool(db, seasonId, seasonId);
  }

  await db.runTransaction(async (tx) => {
    const leagueSnap = await tx.get(leagueRef);
    const draftSnap = await tx.get(draftRef);
    if (!leagueSnap.exists || !draftSnap.exists) throw fail("not-found", "League or draft state not found.");
    const draftData = draftSnap.data();
    checkTurn(draftData);

    const now = Timestamp.now();
    const onClock = draftData.currentTeamOnClock;

    if (isAutoPick) {
      const queueSnap = await tx.get(leagueRef.collection("draft_queues").doc(onClock));
      const queue = queueSnap.exists ? (queueSnap.data().playerIds || []) : [];
      const choice = chooseFromPool({ pool, draftData, pickerUid: onClock, league: leagueSnap.data(), queue });
      if (!choice) throw fail("failed-precondition", "No players left to draft.");
      playerId = String(choice.player.id);
    }

    const existingPicks = draftData.picks || [];
    if (existingPicks.some(p => String(p.playerId) === playerId)) {
      throw fail("failed-precondition", `Player ${playerId} is already selected in this draft.`);
    }

    const N = draftData.draftOrder.length;
    const rosterSettings = leagueSnap.data().rosterSettings || DEFAULT_ROSTER;
    const playerPos = await resolvePosition(db, tx, seasonId, playerId);
    if (!playerPos) throw fail("not-found", `Player ${playerId} was not found.`);

    const currentRosterIds = (draftData.activeRosters || {})[onClock] || [];
    const counts = { F: 0, D: 0, G: 0 };
    for (const pId of currentRosterIds) {
      const pos = (await resolvePosition(db, tx, seasonId, pId)) || "F";
      counts[pos]++;
    }
    const posCount = counts[playerPos];
    const next = { ...counts, [playerPos]: counts[playerPos] + 1 };

    const limits = { F: rosterSettings.forwards?.max ?? 10, D: rosterSettings.defense?.max ?? 8, G: rosterSettings.goalies?.max ?? 3 };
    if (next[playerPos] > limits[playerPos]) {
      throw fail("failed-precondition", `Roster limit exceeded for position ${playerPos}. Maximum allowed is ${limits[playerPos]}.`);
    }

    const starters = { F: rosterSettings.forwards?.starters ?? 6, D: rosterSettings.defense?.starters ?? 4, G: rosterSettings.goalies?.starters ?? 1 };
    const totalRosterSize = starters.F + starters.D + starters.G + (rosterSettings.bench ?? 4);
    const nextPicksRemaining = totalRosterSize - currentRosterIds.length - 1;
    const needed = { F: Math.max(0, starters.F - next.F), D: Math.max(0, starters.D - next.D), G: Math.max(0, starters.G - next.G) };
    const totalNeeded = needed.F + needed.D + needed.G;
    if (nextPicksRemaining < totalNeeded) {
      throw fail("failed-precondition", `Invalid draft pick. You must draft a player from a position that helps fill your remaining starter requirements (Forwards: ${needed.F}, Defense: ${needed.D}, Goalies: ${needed.G}) with your ${nextPicksRemaining} remaining picks.`);
    }

    const totalPicks = totalRosterSize * N;
    const newPick = {
      round: draftData.currentRound,
      pickNumber: draftData.currentPickIndex + 1,
      userId: onClock,
      playerId,
      position: playerPos,
      timestamp: now
    };
    const activeRosters = { ...(draftData.activeRosters || {}) };
    activeRosters[onClock] = [...(activeRosters[onClock] || []), playerId];

    const pickerTeamRef = teamRefByOwner[onClock];
    let pickerTeamSnap = null;
    if (pickerTeamRef) pickerTeamSnap = await tx.get(pickerTeamRef);

    // Writes start here (Admin SDK transactions: all reads first).
    if (pickerTeamSnap && pickerTeamSnap.exists) {
      const teamData = pickerTeamSnap.data();
      const activePlayers = [...(teamData.activePlayers || [])];
      const benchPlayers = [...(teamData.benchPlayers || [])];
      if (posCount >= starters[playerPos]) benchPlayers.push(playerId);
      else activePlayers.push(playerId);
      tx.update(pickerTeamRef, { players: activeRosters[onClock], activePlayers, benchPlayers });
    }

    const nextPickIndex = draftData.currentPickIndex + 1;
    let nextRound = draftData.currentRound;
    let nextTeamOnClock = null;
    let nextStatus = "active";
    if (nextPickIndex >= totalPicks) {
      nextStatus = "completed";
    } else {
      nextRound = Math.floor(nextPickIndex / N) + 1;
      const pos = nextPickIndex % N;
      nextTeamOnClock = nextRound % 2 !== 0 ? draftData.draftOrder[pos] : draftData.draftOrder[(N - 1) - pos];
    }

    const autoDraftUsers = { ...(draftData.autoDraftUsers || {}) };
    if (timedOut) autoDraftUsers[onClock] = true;

    tx.update(draftRef, {
      status: nextStatus,
      currentRound: nextRound,
      currentPickIndex: nextPickIndex,
      currentTeamOnClock: nextTeamOnClock || onClock,
      pickDeadline: Timestamp.fromMillis(Date.now() + 60000),
      picks: [...existingPicks, newPick],
      activeRosters,
      autoDraftUsers
    });
    if (nextStatus === "completed") tx.update(leagueRef, { status: "active" });
  });
  return { ok: true, playerId };
}

/** Turns auto-draft on or off — for the caller only. */
async function toggleAutoDraft(db, auth, data) {
  const { ref: leagueRef } = await loadLeagueForMember(db, auth, data.leagueId);
  const draftRef = leagueRef.collection("draft").doc("state");
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(draftRef);
    if (!snap.exists) return;
    const autoDraftUsers = { ...(snap.data().autoDraftUsers || {}) };
    autoDraftUsers[auth.uid] = data.isAutoDraft === true;
    tx.update(draftRef, { autoDraftUsers });
  });
  return { ok: true };
}

// ─── Free agents and waivers ──────────────────────────────────────────────

async function loadOwnTeam(tx, leagueRef, teamId, uid) {
  const teamRef = leagueRef.collection("teams").doc(asId(teamId, "Team id"));
  const teamSnap = await tx.get(teamRef);
  if (!teamSnap.exists) throw fail("not-found", "League or team not found.");
  if (teamSnap.data().ownerId !== uid) throw fail("permission-denied", "Unauthorized: You do not own this team.");
  return { teamRef, team: teamSnap.data() };
}

/** Add a free agent and/or drop a player. A dropped player goes on waivers for 48 hours. */
async function submitAddDrop(db, auth, data) {
  const addPlayerId = data.addPlayerId ? String(data.addPlayerId) : null;
  const dropPlayerId = data.dropPlayerId ? String(data.dropPlayerId) : null;
  if (!addPlayerId && !dropPlayerId) throw fail("invalid-argument", "Choose a player to add or drop.");
  const { ref: leagueRef, league } = await loadLeagueForMember(db, auth, data.leagueId);
  const now = await leagueNow(db, league);
  const seasonId = leagueSeason(league, await activeSeasonId(db));
  if (addPlayerId && !(await resolvePosition(db, null, seasonId, addPlayerId))) {
    throw fail("not-found", `Player ${addPlayerId} was not found.`);
  }

  await db.runTransaction(async (tx) => {
    const leagueSnap = await tx.get(leagueRef);
    const { teamRef, team } = await loadOwnTeam(tx, leagueRef, data.teamId, auth.uid);
    const leagueData = leagueSnap.data();
    const undroppable = leagueData.undroppable_players || [];
    const currentRoster = (team.players || []).map(String);

    if (dropPlayerId && !currentRoster.includes(dropPlayerId)) throw fail("failed-precondition", `Player ${dropPlayerId} is not on your roster.`);
    if (dropPlayerId && undroppable.map(String).includes(dropPlayerId)) {
      throw fail("failed-precondition", "This player is on the league Top 50 Undroppable List and cannot be dropped to free agency.");
    }

    const teamsSnap = await tx.get(leagueRef.collection("teams"));
    const owned = new Set();
    teamsSnap.forEach(t => (t.data().players || []).forEach(p => owned.add(String(p))));
    if (addPlayerId && owned.has(addPlayerId)) throw fail("failed-precondition", `Player ${addPlayerId} is already owned by another team in this league.`);

    if (addPlayerId) {
      const waiverSnap = await tx.get(leagueRef.collection("waivers").doc(addPlayerId));
      if (waiverSnap.exists) throw fail("failed-precondition", `Player ${addPlayerId} is on waivers. You must submit a waiver claim instead.`);
    }

    const maxSize = maxRosterSize(leagueData.rosterSettings);
    if (currentRoster.length >= maxSize && addPlayerId && !dropPlayerId) {
      throw fail("failed-precondition", `Your roster is full (${currentRoster.length}/${maxSize}). You must select a player to drop to complete this transaction.`);
    }
    let updated = dropPlayerId ? currentRoster.filter(p => p !== dropPlayerId) : [...currentRoster];
    if (addPlayerId) updated.push(addPlayerId);
    if (updated.length > maxSize) throw fail("failed-precondition", `Roster limit exceeded. Max roster size is ${maxSize} players.`);

    tx.update(teamRef, { players: updated });
    logActivity(tx, leagueRef, {
      type: addDropType(addPlayerId, dropPlayerId),
      atMs: now.getTime(),
      teams: [{ teamId: teamRef.id, added: [addPlayerId], dropped: [dropPlayerId] }],
    });
    if (dropPlayerId) {
      tx.set(leagueRef.collection("waivers").doc(dropPlayerId), {
        playerId: dropPlayerId,
        droppedByTeamId: teamRef.id,
        waiverDeadline: Timestamp.fromDate(new Date(now.getTime() + 48 * 60 * 60 * 1000)),
        createdAt: Timestamp.fromDate(now)
      });
    }
  });
  return { ok: true };
}

/** A claim on a player who is on waivers. Claims are processed by functions/transactions.js. */
async function submitWaiverClaim(db, auth, data) {
  const playerId = asId(data.playerId, "Player id");
  const dropPlayerId = data.dropPlayerId ? String(data.dropPlayerId) : null;
  const { ref: leagueRef, league } = await loadLeagueForMember(db, auth, data.leagueId);
  const now = await leagueNow(db, league);

  await db.runTransaction(async (tx) => {
    const leagueSnap = await tx.get(leagueRef);
    const { teamRef, team } = await loadOwnTeam(tx, leagueRef, data.teamId, auth.uid);
    const waiverSnap = await tx.get(leagueRef.collection("waivers").doc(playerId));
    if (!waiverSnap.exists) throw fail("not-found", "League, team, or waiver player not found.");
    const leagueData = leagueSnap.data();
    const roster = (team.players || []).map(String);
    if (dropPlayerId && !roster.includes(dropPlayerId)) throw fail("failed-precondition", `Designated drop player ${dropPlayerId} is not on your roster.`);
    if (dropPlayerId && (leagueData.undroppable_players || []).map(String).includes(dropPlayerId)) {
      throw fail("failed-precondition", "Designated drop player is on the Top 50 Undroppable List and cannot be dropped.");
    }
    const maxSize = maxRosterSize(leagueData.rosterSettings);
    if (roster.length >= maxSize && !dropPlayerId) {
      throw fail("failed-precondition", `Your roster is full (${roster.length}/${maxSize}). You must designate a player to drop for this waiver claim.`);
    }
    tx.set(leagueRef.collection("waiver_claims").doc(`${teamRef.id}_${playerId}`), {
      teamId: teamRef.id,
      userId: auth.uid,
      playerId,
      dropPlayerId: dropPlayerId || null,
      createdAt: Timestamp.fromDate(now)
    });
  });
  return { ok: true };
}

async function cancelWaiverClaim(db, auth, data) {
  const playerId = asId(data.playerId, "Player id");
  const { ref: leagueRef } = await loadLeagueForMember(db, auth, data.leagueId);
  await db.runTransaction(async (tx) => {
    const { teamRef } = await loadOwnTeam(tx, leagueRef, data.teamId, auth.uid);
    const claimRef = leagueRef.collection("waiver_claims").doc(`${teamRef.id}_${playerId}`);
    const claim = await tx.get(claimRef);
    if (claim.exists) tx.delete(claimRef);
  });
  return { ok: true };
}

// ─── Trades ───────────────────────────────────────────────────────────────
// Accepted trades are processed by functions/transactions.js (scheduled, and
// onTradeWritten for 'accepted_immediate'), which re-checks rosters at that time.

// Trade offers one team may send to the same team in 24 hours (issue #130; CEO to confirm the number).
const MAX_TRADE_OFFERS_PER_DAY = 5;

async function submitTradeProposal(db, auth, data) {
  const proposerSends = asIdList(data.proposerSends, "Players sent");
  const receiverSends = asIdList(data.receiverSends, "Players received");
  const proposerDrops = asIdList(data.proposerDrops, "Players dropped");
  const receiverDrops = asIdList(data.receiverDrops, "Players dropped");
  if (proposerSends.length + receiverSends.length === 0) throw fail("invalid-argument", "A trade must include at least one player.");
  const { ref: leagueRef, league } = await loadLeagueForMember(db, auth, data.leagueId);
  const now = await leagueNow(db, league);

  const proposerSnap = await leagueRef.collection("teams").doc(asId(data.proposerTeamId, "Team id")).get();
  const receiverSnap = await leagueRef.collection("teams").doc(asId(data.receiverTeamId, "Team id")).get();
  if (!proposerSnap.exists || !receiverSnap.exists) throw fail("not-found", "Team not found.");
  if (proposerSnap.data().ownerId !== auth.uid) throw fail("permission-denied", "Unauthorized: You do not own this team.");
  if (proposerSnap.id === receiverSnap.id) throw fail("invalid-argument", "You cannot trade with your own team.");
  const pRoster = (proposerSnap.data().players || []).map(String);
  const rRoster = (receiverSnap.data().players || []).map(String);
  const missing = [
    ...proposerSends.filter(p => !pRoster.includes(p)),
    ...proposerDrops.filter(p => !pRoster.includes(p)),
    ...receiverSends.filter(p => !rRoster.includes(p)),
    ...receiverDrops.filter(p => !rRoster.includes(p)),
  ];
  if (missing.length) throw fail("failed-precondition", `These players are not on the right roster: ${missing.join(", ")}.`);

  // Offer limit (issue #130): MAX_TRADE_OFFERS_PER_DAY to the same team in 24 real hours, so offers cannot be used to
  // pester a manager. Real clock, not the league's simulated date. One equality query (no composite index).
  const since = Date.now() - 24 * 3600 * 1000;
  const sent = await leagueRef.collection("trades").where("proposerTeamId", "==", proposerSnap.id).get();
  const recent = sent.docs.filter(d => d.data().receiverTeamId === receiverSnap.id && (d.data().createdAt?.toMillis?.() || 0) > since).length;
  if (recent >= MAX_TRADE_OFFERS_PER_DAY) {
    throw fail("resource-exhausted", `You can send ${MAX_TRADE_OFFERS_PER_DAY} trade offers to a team each day. Try again tomorrow.`);
  }

  const tradeRef = leagueRef.collection("trades").doc();
  await tradeRef.set({
    tradeId: tradeRef.id,
    proposerTeamId: proposerSnap.id,
    receiverTeamId: receiverSnap.id,
    proposerSends,
    receiverSends,
    proposerDrops,
    receiverDrops,
    status: "pending",
    vetoes: [],
    proposalDate: Timestamp.fromDate(now),
    createdAt: Timestamp.now(),
  });
  return { tradeId: tradeRef.id };
}

async function respondToTrade(db, auth, data) {
  const response = data.response === "accept" ? "accept" : data.response === "reject" ? "reject" : null;
  if (!response) throw fail("invalid-argument", "Response must be accept or reject.");
  const receiverDrops = asIdList(data.receiverDrops, "Players dropped");
  const { ref: leagueRef, league } = await loadLeagueForMember(db, auth, data.leagueId);
  const now = await leagueNow(db, league);
  const tradeRef = leagueRef.collection("trades").doc(asId(data.tradeId, "Trade id"));

  await db.runTransaction(async (tx) => {
    const tradeSnap = await tx.get(tradeRef);
    const leagueSnap = await tx.get(leagueRef);
    if (!tradeSnap.exists || !leagueSnap.exists) throw fail("not-found", "Trade proposal or league not found.");
    const trade = tradeSnap.data();
    if (trade.status !== "pending") throw fail("failed-precondition", `Trade is not in a pending state. Current status: ${trade.status}`);
    const receiverSnap = await tx.get(leagueRef.collection("teams").doc(String(trade.receiverTeamId)));
    if (!receiverSnap.exists || receiverSnap.data().ownerId !== auth.uid) {
      throw fail("permission-denied", "Unauthorized: Only the proposal recipient co-owner can respond.");
    }
    if (response === "reject") {
      tx.update(tradeRef, { status: "rejected" });
      return;
    }
    const roster = (receiverSnap.data().players || []).map(String);
    const bad = receiverDrops.filter(p => !roster.includes(p));
    if (bad.length) throw fail("failed-precondition", `These players are not on your roster: ${bad.join(", ")}.`);
    const settings = leagueSnap.data().tradeSettings || {};
    const reviewHours = Number(settings.tradeReviewHours ?? 48);
    const enableVetoes = settings.enableVetoes !== false;
    tx.update(tradeRef, {
      receiverDrops,
      status: (reviewHours > 0 && enableVetoes) ? "accepted" : "accepted_immediate",
      acceptedDate: Timestamp.fromDate(now),
      processDeadline: Timestamp.fromDate(new Date(now.getTime() + reviewHours * 60 * 60 * 1000)),
      vetoes: []
    });
  });
  return { ok: true };
}

/** A veto vote from a manager not in the trade. */
async function vetoTrade(db, auth, data) {
  const { ref: leagueRef } = await loadLeagueForMember(db, auth, data.leagueId);
  const tradeRef = leagueRef.collection("trades").doc(asId(data.tradeId, "Trade id"));
  await db.runTransaction(async (tx) => {
    const tradeSnap = await tx.get(tradeRef);
    const leagueSnap = await tx.get(leagueRef);
    if (!tradeSnap.exists || !leagueSnap.exists) throw fail("not-found", "Trade or league not found.");
    const trade = tradeSnap.data();
    const threshold = Number((leagueSnap.data().tradeSettings || {}).vetoThreshold ?? 3);
    if (trade.status !== "accepted") throw fail("failed-precondition", "Only trades currently under review can be vetoed.");
    const pSnap = await tx.get(leagueRef.collection("teams").doc(String(trade.proposerTeamId)));
    const rSnap = await tx.get(leagueRef.collection("teams").doc(String(trade.receiverTeamId)));
    if ((pSnap.exists && pSnap.data().ownerId === auth.uid) || (rSnap.exists && rSnap.data().ownerId === auth.uid)) {
      throw fail("failed-precondition", "You cannot veto a trade involving your own team.");
    }
    const vetoes = new Set(trade.vetoes || []);
    if (vetoes.has(auth.uid)) throw fail("failed-precondition", "You have already cast a veto vote for this trade.");
    vetoes.add(auth.uid);
    const list = Array.from(vetoes);
    tx.update(tradeRef, { vetoes: list, status: list.length >= threshold ? "vetoed" : "accepted" });
  });
  return { ok: true };
}

async function cancelTradeProposal(db, auth, data) {
  const { ref: leagueRef } = await loadLeagueForMember(db, auth, data.leagueId);
  const tradeRef = leagueRef.collection("trades").doc(asId(data.tradeId, "Trade id"));
  await db.runTransaction(async (tx) => {
    const tradeSnap = await tx.get(tradeRef);
    if (!tradeSnap.exists) throw fail("not-found", "Trade proposal not found.");
    const trade = tradeSnap.data();
    const pSnap = await tx.get(leagueRef.collection("teams").doc(String(trade.proposerTeamId)));
    if (!pSnap.exists || pSnap.data().ownerId !== auth.uid) {
      throw fail("permission-denied", "Unauthorized: Only the proposer co-owner can cancel this proposal.");
    }
    if (trade.status !== "pending") throw fail("failed-precondition", `Only pending trade proposals can be cancelled. Status: ${trade.status}`);
    tx.update(tradeRef, { status: "cancelled" });
  });
  return { ok: true };
}

// ─── Active / bench ───────────────────────────────────────────────────────

/** Moves one of the caller's own rostered players to the active list or the bench. */
async function moveRosterPlayer(db, auth, data) {
  const playerId = asId(data.playerId, "Player id");
  const target = data.target === "active" ? "active" : "bench";
  const { ref: leagueRef, league } = await loadLeagueForMember(db, auth, data.leagueId);
  const seasonId = leagueSeason(league, await activeSeasonId(db));
  const rosterSettings = league.rosterSettings || DEFAULT_ROSTER;

  await db.runTransaction(async (tx) => {
    const { teamRef, team } = await loadOwnTeam(tx, leagueRef, data.teamId, auth.uid);
    if (!(team.players || []).map(String).includes(playerId)) throw fail("failed-precondition", `Player ${playerId} is not on your roster.`);
    let activePlayers = (team.activePlayers || []).filter(id => String(id) !== playerId);
    let benchPlayers = (team.benchPlayers || []).filter(id => String(id) !== playerId);
    if (target === "active") {
      const pos = (await resolvePosition(db, tx, seasonId, playerId)) || "F";
      let activeCount = 0;
      for (const id of activePlayers) {
        if (((await resolvePosition(db, tx, seasonId, id)) || "F") === pos) activeCount++;
      }
      const limit = pos === "F" ? (rosterSettings.forwards?.starters ?? 6)
        : pos === "D" ? (rosterSettings.defense?.starters ?? 4)
        : (rosterSettings.goalies?.starters ?? 1);
      if (activeCount >= limit) throw fail("failed-precondition", `Cannot add player to active roster. Active limit reached for position ${pos}.`);
      activePlayers.push(playerId);
    } else {
      benchPlayers.push(playerId);
    }
    tx.update(teamRef, { activePlayers, benchPlayers });
  });
  return { ok: true };
}

module.exports = {
  submitDraftPick,
  toggleAutoDraft,
  submitAddDrop,
  submitWaiverClaim,
  cancelWaiverClaim,
  submitTradeProposal,
  respondToTrade,
  vetoTrade,
  cancelTradeProposal,
  moveRosterPlayer,
  isAdminUid,
  // exported for tests
  resolvePosition,
  leagueNow,
  loadLeagueForMember,
  MAX_TRADE_OFFERS_PER_DAY,
};
