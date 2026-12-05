/**
 * Customer support and suggestions (CEO, 2026-12-04). Every write goes through these callables; firestore.rules lets
 * the browser read only (support staff read everything here, a manager reads their own requests, every signed-in
 * user reads suggestions).
 *
 * Staff = an admin, or users/{uid}.role === 'support' (the support tier: Admin console with only Data and
 * Customer Support).
 *
 *  support_requests/{id}  { uid, email, category, message, page, leagueId, userAgent, status: 'open'|'resolved',
 *                           createdAt, resolvedAt?, resolvedBy?, reply? }   reply is shown to the manager.
 *  suggestions/{id}       { title, details, authorUid, status, voteCount, createdAt, updatedAt, response?,
 *                           mergedInto?, mergedFrom: [{ id, title }] }
 *  suggestions/{id}/votes/{uid}   { createdAt }          server only: the voter list, used to merge votes.
 *  suggestion_votes/{uid}          { ids: [...] }          the manager's own votes, one read for the whole board.
 *  suggestion_removals/{id}        the original text of a removed idea (staff read).
 *  support_limits/{uid}            { support: [ms...], suggestion: [ms...] }  server only, the rate limits.
 */
const { HttpsError } = require("firebase-functions/v2/https");
const { FieldValue } = require("firebase-admin/firestore");
const { findSimilar, ASK_BEFORE_POSTING_AT } = require("./suggestionMatch");
const { textProblem, TEXT_REFUSED } = require("./nameSafety");
const { isAdminUid } = require("./rosterActions");

const fail = (code, message) => new HttpsError(code, message);

/** Support request categories. The browser copy is src/services/support.js#SUPPORT_CATEGORIES — keep in step. */
const SUPPORT_CATEGORIES = ["account", "league", "draft", "lineup", "scoring", "moves", "bug", "other"];
const MESSAGE_MIN = 10;
const MESSAGE_MAX = 2000;
const REPLY_MAX = 1000;

const TITLE_MIN = 8;
const TITLE_MAX = 90;
const DETAILS_MAX = 1000;
const RESPONSE_MAX = 600;

/** Statuses a suggestion can be given by staff. 'merged' comes only from a merge. */
const SUGGESTION_STATUSES = ["open", "under_review", "planned", "in_progress", "done", "declined", "removed"];

const LIMITS = {
  support: { max: 5, windowMs: 60 * 60 * 1000, message: "You sent 5 messages in the last hour. Try again later." },
  suggestion: { max: 5, windowMs: 24 * 60 * 60 * 1000, message: "You posted 5 ideas today. Try again tomorrow." },
};

const clean = (v) => String(v ?? "").replace(/\r\n/g, "\n").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();

/** Throws unless the caller is support staff. Call it first, outside any try that rewraps errors. */
async function requireStaff(db, request, action) {
  const auth = request.auth;
  if (!auth) throw fail("unauthenticated", "The function must be called by an authenticated user.");
  // isAdminUid covers the owner account and role 'admin'.
  if (await isAdminUid(db, auth)) return { uid: auth.uid, role: "admin" };
  const snap = await db.collection("users").doc(auth.uid).get();
  if (!snap.exists || snap.data().role !== "support") {
    throw fail("permission-denied", `Only admin or support accounts can ${action}.`);
  }
  return { uid: auth.uid, role: "support" };
}

/** Counts one attempt against the caller's limit, or throws resource-exhausted. */
async function takeAttempt(db, uid, kind, nowMs = Date.now()) {
  const { max, windowMs, message } = LIMITS[kind];
  const ref = db.collection("support_limits").doc(uid);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const recent = ((snap.exists && snap.data()[kind]) || []).filter(ms => nowMs - ms < windowMs);
    if (recent.length >= max) throw fail("resource-exhausted", message);
    tx.set(ref, { [kind]: [...recent, nowMs] }, { merge: true });
  });
}

// ---------------------------------------------------------------- support requests

/** @param {{ category: string, message: string, page?: string, leagueId?: string, userAgent?: string }} data */
async function submitSupportRequest(db, auth, data) {
  const category = String(data.category || "");
  if (!SUPPORT_CATEGORIES.includes(category)) throw fail("invalid-argument", "Pick a topic.");
  const message = clean(data.message);
  if (message.length < MESSAGE_MIN) throw fail("invalid-argument", `Write at least ${MESSAGE_MIN} characters.`);
  if (message.length > MESSAGE_MAX) throw fail("invalid-argument", `Use ${MESSAGE_MAX} characters or fewer.`);
  await takeAttempt(db, auth.uid, "support");
  const ref = await db.collection("support_requests").add({
    uid: auth.uid,
    email: auth.token?.email || null,
    category,
    message,
    page: String(data.page || "").slice(0, 120) || null,
    leagueId: data.leagueId ? String(data.leagueId).slice(0, 64) : null,
    userAgent: String(data.userAgent || "").slice(0, 200) || null,
    status: "open",
    createdAt: FieldValue.serverTimestamp(),
  });
  return { id: ref.id };
}

/** Staff: resolve (with an optional reply the manager sees) or reopen. @param {{ requestId, action, reply? }} data */
async function resolveSupportRequest(db, auth, data) {
  const action = data.action;
  if (action !== "resolve" && action !== "reopen") throw fail("invalid-argument", "Unknown action.");
  if (!data.requestId) throw fail("invalid-argument", "Request is required.");
  const ref = db.collection("support_requests").doc(String(data.requestId));
  const snap = await ref.get();
  if (!snap.exists) throw fail("not-found", "Request not found.");
  if (action === "reopen") {
    await ref.update({ status: "open", resolvedAt: FieldValue.delete(), resolvedBy: FieldValue.delete() });
    return { status: "open" };
  }
  const reply = clean(data.reply);
  if (reply.length > REPLY_MAX) throw fail("invalid-argument", `Use ${REPLY_MAX} characters or fewer.`);
  await ref.update({
    status: "resolved",
    resolvedAt: FieldValue.serverTimestamp(),
    resolvedBy: auth.uid,
    reply: reply || FieldValue.delete(),
  });
  return { status: "resolved" };
}

// ---------------------------------------------------------------- suggestions

async function loadOpenSuggestions(db) {
  const snap = await db.collection("suggestions").where("status", "not-in", ["merged", "removed"]).limit(500).get();
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

/**
 * Posts an idea, with the author's own vote. Unless `force`, an idea close to an existing one is not posted: the
 * answer is { duplicates: [{ id, title, voteCount, status, score }] } so the manager can vote for one instead.
 * @param {{ title: string, details?: string, force?: boolean }} data
 */
async function submitSuggestion(db, auth, data) {
  const title = clean(data.title).replace(/\n/g, " ");
  const details = clean(data.details);
  if (title.length < TITLE_MIN) throw fail("invalid-argument", `Write a title of at least ${TITLE_MIN} characters.`);
  if (title.length > TITLE_MAX) throw fail("invalid-argument", `Use ${TITLE_MAX} characters or fewer in the title.`);
  if (details.length > DETAILS_MAX) throw fail("invalid-argument", `Use ${DETAILS_MAX} characters or fewer.`);
  if (textProblem(title) || textProblem(details)) throw fail("invalid-argument", TEXT_REFUSED);

  if (!data.force) {
    const open = await loadOpenSuggestions(db);
    const byId = new Map(open.map(s => [s.id, s]));
    const close = findSimilar({ title, details }, open, { min: ASK_BEFORE_POSTING_AT, limit: 3 });
    if (close.length) {
      return {
        duplicates: close.map(({ id, score }) => {
          const s = byId.get(id);
          return { id, title: s.title, voteCount: s.voteCount || 0, status: s.status, score };
        }),
      };
    }
  }

  await takeAttempt(db, auth.uid, "suggestion");
  const ref = db.collection("suggestions").doc();
  const batch = db.batch();
  batch.set(ref, {
    title,
    details,
    authorUid: auth.uid,
    status: "open",
    voteCount: 1,
    mergedFrom: [],
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });
  batch.set(ref.collection("votes").doc(auth.uid), { createdAt: FieldValue.serverTimestamp() });
  batch.set(db.collection("suggestion_votes").doc(auth.uid), { ids: FieldValue.arrayUnion(ref.id) }, { merge: true });
  await batch.commit();
  return { id: ref.id };
}

/** Adds or takes back the caller's vote. @param {{ suggestionId: string, vote: boolean }} data */
async function voteSuggestion(db, auth, data) {
  if (!data.suggestionId) throw fail("invalid-argument", "Idea is required.");
  const ref = db.collection("suggestions").doc(String(data.suggestionId));
  const voteRef = ref.collection("votes").doc(auth.uid);
  const mineRef = db.collection("suggestion_votes").doc(auth.uid);
  const want = data.vote !== false;
  return db.runTransaction(async (tx) => {
    const [snap, voteSnap] = await Promise.all([tx.get(ref), tx.get(voteRef)]);
    if (!snap.exists) throw fail("not-found", "Idea not found.");
    const s = snap.data();
    if (s.status === "merged" || s.status === "removed") throw fail("failed-precondition", "This idea is closed.");
    const count = s.voteCount || 0;
    if (want === voteSnap.exists) return { voted: want, voteCount: count };
    if (want) {
      tx.set(voteRef, { createdAt: FieldValue.serverTimestamp() });
      tx.set(mineRef, { ids: FieldValue.arrayUnion(ref.id) }, { merge: true });
    } else {
      tx.delete(voteRef);
      tx.set(mineRef, { ids: FieldValue.arrayRemove(ref.id) }, { merge: true });
    }
    const voteCount = Math.max(0, count + (want ? 1 : -1));
    tx.update(ref, { voteCount });
    return { voted: want, voteCount };
  });
}

/**
 * Staff: set the status and the public response. 'removed' blanks the idea for everyone and keeps the original text
 * in suggestion_removals. @param {{ suggestionId, status?, response? }} data
 */
async function updateSuggestion(db, auth, data) {
  if (!data.suggestionId) throw fail("invalid-argument", "Idea is required.");
  const ref = db.collection("suggestions").doc(String(data.suggestionId));
  const snap = await ref.get();
  if (!snap.exists) throw fail("not-found", "Idea not found.");
  const s = snap.data();
  if (s.status === "merged") throw fail("failed-precondition", "This idea was merged into another one.");
  const changes = { updatedAt: FieldValue.serverTimestamp() };
  if (data.status !== undefined) {
    if (!SUGGESTION_STATUSES.includes(data.status)) throw fail("invalid-argument", "Unknown status.");
    changes.status = data.status;
  }
  if (data.response !== undefined) {
    const response = clean(data.response);
    if (response.length > RESPONSE_MAX) throw fail("invalid-argument", `Use ${RESPONSE_MAX} characters or fewer.`);
    changes.response = response || FieldValue.delete();
  }
  if (changes.status === "removed" && s.status !== "removed") {
    await db.collection("suggestion_removals").doc(ref.id).set({
      title: s.title, details: s.details || "", authorUid: s.authorUid, removedBy: auth.uid, removedAt: FieldValue.serverTimestamp(),
    });
    changes.title = "Removed idea";
    changes.details = "";
    changes.response = FieldValue.delete();
  }
  await ref.update(changes);
  return { status: changes.status || s.status };
}

/**
 * Staff: bundle a duplicate into another idea. The duplicate becomes 'merged' (hidden from the board) and its voters
 * are added to the target — a manager who voted for both counts once. The target lists the merged titles.
 * @param {{ sourceId: string, targetId: string }} data
 */
async function mergeSuggestion(db, auth, data) {
  const { sourceId, targetId } = data;
  if (!sourceId || !targetId || sourceId === targetId) throw fail("invalid-argument", "Pick two different ideas.");
  const sourceRef = db.collection("suggestions").doc(String(sourceId));
  const targetRef = db.collection("suggestions").doc(String(targetId));
  const [source, target] = await Promise.all([sourceRef.get(), targetRef.get()]);
  if (!source.exists || !target.exists) throw fail("not-found", "Idea not found.");
  for (const s of [source.data(), target.data()]) {
    if (s.status === "merged" || s.status === "removed") throw fail("failed-precondition", "Merge only open ideas.");
  }

  const [sourceVoters, targetVoters] = await Promise.all([
    sourceRef.collection("votes").get(), targetRef.collection("votes").get(),
  ]);
  const have = new Set(targetVoters.docs.map(d => d.id));
  const writes = [];
  for (const v of sourceVoters.docs) {
    if (!have.has(v.id)) {
      have.add(v.id);
      writes.push(b => b.set(targetRef.collection("votes").doc(v.id), { createdAt: v.data().createdAt || FieldValue.serverTimestamp(), mergedFrom: source.id }));
    }
    writes.push(b => b.set(db.collection("suggestion_votes").doc(v.id), { ids: FieldValue.arrayUnion(target.id) }, { merge: true }));
  }
  for (let i = 0; i < writes.length; i += 400) {
    const batch = db.batch();
    writes.slice(i, i + 400).forEach(w => w(batch));
    await batch.commit();
  }
  // The voter list is the truth: a recount, so a retry after a partial failure still ends right.
  const voteCount = (await targetRef.collection("votes").get()).size;
  const s = source.data();
  await targetRef.update({
    voteCount,
    mergedFrom: FieldValue.arrayUnion({ id: source.id, title: s.title }),
    updatedAt: FieldValue.serverTimestamp(),
  });
  await sourceRef.update({ status: "merged", mergedInto: target.id, mergedBy: auth.uid, updatedAt: FieldValue.serverTimestamp() });
  return { voteCount };
}

module.exports = {
  requireStaff,
  submitSupportRequest,
  resolveSupportRequest,
  submitSuggestion,
  voteSuggestion,
  updateSuggestion,
  mergeSuggestion,
  SUPPORT_CATEGORIES,
  SUGGESTION_STATUSES,
  LIMITS,
};
