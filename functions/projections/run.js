/**
 * generateSeasonProjections, end to end: load → link players to outside data → learn the
 * conversion and priors → project → write. Used by the admin callable and by the backtest.
 */
const { FieldValue } = require("firebase-admin/firestore");
const { loadProjectionInputs } = require("./inputs");
const { linkPlayers } = require("../external/match");
const { learnModel } = require("./model");
const { projectSeason } = require("./engine");
const { rowId } = require("../external/parsers");

async function commitInChunks(db, ops) {
  for (let i = 0; i < ops.length; i += 450) {
    const batch = db.batch();
    for (const op of ops.slice(i, i + 450)) op(batch);
    await batch.commit();
  }
}

/** Link, learn and project from loaded inputs (no Firestore): the backtest replays saved inputs this way. */
function projectFromInputs(inputs, options = {}) {
  const { links, report } = linkPlayers({ bios: inputs.bios, rows: inputs.rows, drafts: inputs.drafts, overrides: inputs.overrides });
  const model = learnModel({ lines: inputs.lines, rows: inputs.rows, links, targetLabel: inputs.target.label });
  const result = projectSeason({ pool: options.pool || inputs.pool, lines: inputs.lines, rows: inputs.rows, links, model, target: inputs.target, options });
  return { inputs, links, report, model, ...result };
}

/** Load, link, learn and project, without writing. */
async function computeProjections(db, seasonId, options = {}) {
  return projectFromInputs(await loadProjectionInputs(db, seasonId), options);
}

/**
 * @returns {Promise<{success, processedCount, baselines, linked, unmatchedDraftees, ambiguous, removedStale}>}
 */
async function runProjections(db, seasonId, { log = console.log, options = {} } = {}) {
  const S = String(seasonId);
  const { inputs, links, report, model, projections, baselines } = await computeProjections(db, S, options);
  const poolIds = new Set(projections.map(p => p.playerId));

  const projCol = db.collection("pwhl_projections").doc(S).collection("player_projections");
  const ops = projections.map(p => (b) => b.set(projCol.doc(p.playerId), { ...p, updatedAt: FieldValue.serverTimestamp() }));
  // Projection docs for players no longer in the season's pool are stale.
  const existing = await projCol.listDocuments();
  const stale = existing.filter(ref => !poolIds.has(ref.id));
  for (const ref of stale) ops.push((b) => b.delete(ref));

  const linkCol = db.collection("player_links");
  let linked = 0;
  for (const pid of poolIds) {
    const l = links.get(pid);
    if (!l) continue;
    if (l.draft || l.ncaa.length || l.sdhl.length || l.olympics.length) linked++;
    ops.push((b) => b.set(linkCol.doc(pid), { ...l, updatedAt: FieldValue.serverTimestamp() }));
  }
  await commitInChunks(db, ops);

  const latestDraft = Math.max(0, ...inputs.drafts.map(d => d.year));
  const unmatchedDraftees = report.unmatchedDraftees.filter(d => d.year === latestDraft);
  // Drafted players on no roster, and whether outside data shows them playing elsewhere this season.
  const rowSeason = new Map(inputs.rows.map(r => [rowId(r), r]));
  const draftedNotOnRoster = projections.filter(p => p.notOnRoster).map(p => {
    const l = links.get(p.playerId) || {};
    const now = ["ncaa", "sdhl"].flatMap(s => (l[s] || []).map(id => rowSeason.get(id)).filter(r => r && r.season === inputs.target.label));
    return { playerId: p.playerId, name: p.playerName, pick: l.draft?.pick ?? null, playingElsewhere: now.length ? now.map(r => `${r.league} ${r.team}`).join(", ") : null };
  });
  const summary = {
    seasonId: S, label: inputs.target.label, poolSeasonId: inputs.poolSeasonId, players: projections.length,
    rookies: projections.filter(p => p.rookie).length,
    rookiesWithOutsideData: projections.filter(p => p.rookie && p.evidence.some(e => e.source !== "pwhl")).length,
    linked, unmatchedDraftees, ambiguous: report.ambiguous.slice(0, 50), ambiguousCount: report.ambiguous.length, draftedNotOnRoster,
  };
  await db.collection("pwhl_projection_models").doc(S).set({ ...model, summary, builtAt: FieldValue.serverTimestamp() });
  // New projections change the season file (functions/seasonBundle.js): a new version gives it a new URL.
  const seasonRef = db.collection("pwhl_seasons").doc(S);
  if ((await seasonRef.get()).exists) await seasonRef.set({ dataVersion: Date.now() }, { merge: true });
  log(`[Projections] ${S} (${inputs.target.label}): ${projections.length} players, ${summary.rookies} rookies (${summary.rookiesWithOutsideData} with outside data), ${linked} linked, ${stale.length} stale removed, ${unmatchedDraftees.length} draftees unmatched, ${report.ambiguous.length} ambiguous`);
  return { success: true, processedCount: projections.length, baselines, linked, unmatchedDraftees, draftedNotOnRoster, ambiguous: summary.ambiguous, ambiguousCount: report.ambiguous.length, removedStale: stale.length };
}

module.exports = { runProjections, computeProjections, projectFromInputs };
