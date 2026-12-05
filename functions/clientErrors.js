/**
 * Browser error reports (issue #19, G1 safety net, 2026-12-04). No outside vendor: the browser sends each error to
 * the `reportClientError` callable, which groups it and writes `client_errors/{fingerprint}`. Admins read the list in
 * Admin console → Controls → Browser errors and mark an error resolved (`resolveClientError`).
 *
 *  client_errors/{fp}          { kind, message, stack, componentStack?, source, callable?, code?, page, release,
 *                                userAgent, leagueId, count, userCount, sampleUids: [≤ 10], signedOutCount,
 *                                status: 'open'|'resolved', firstSeenAt, lastSeenAt, lastUid?, resolvedAt?,
 *                                resolvedBy?, reopenedAt? }   admin read, server write.
 *  client_error_limits/{uid}   { times: [ms...] }   server only; uid "_signed_out" holds the shared signed-out limit.
 *
 * Ids only, never names or emails (the rule of services/analytics.js). The server scrubs every text field again, so a
 * message that happens to hold an email or a link with a query string is stored without them.
 *
 * One document per distinct error (fingerprint = kind + scrubbed message + first stack line + callable), so a loop
 * that throws the same error 1,000 times writes one document with a count, not 1,000 documents.
 */
const crypto = require("crypto");
const { HttpsError } = require("firebase-functions/v2/https");
const { FieldValue } = require("firebase-admin/firestore");

const KINDS = ["error", "rejection", "react", "callable"];
const MESSAGE_MAX = 500;
const STACK_MAX = 4000;
const SAMPLE_UIDS = 10;

/** Per signed-in user: 30 reports an hour. All signed-out visitors together: 300 an hour. */
const LIMITS = {
  user: { max: 30, windowMs: 60 * 60 * 1000 },
  signedOut: { max: 300, windowMs: 60 * 60 * 1000 },
};
const SIGNED_OUT_KEY = "_signed_out";

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
// A query string or fragment after a URL path: ?a=b&c=d or #token. Keeps the path, drops what may identify someone.
const QUERY_RE = /(https?:\/\/[^\s?#"')]+)[?#][^\s"')]*/gi;
// Long runs of digits (phone numbers, card-like numbers). Invite codes are 6 digits and stay.
const LONG_DIGITS_RE = /\d{9,}/g;

/** Removes emails, URL query strings and long digit runs, then trims to `max` characters. */
function scrub(value, max) {
  if (value === undefined || value === null) return "";
  return String(value)
    .replace(EMAIL_RE, "<email>")
    .replace(QUERY_RE, "$1")
    .replace(LONG_DIGITS_RE, "<number>")
    .slice(0, max);
}

/** A page path only: no origin, no query, no fragment. */
function cleanPage(page) {
  const p = String(page || "").split(/[?#]/)[0];
  return p.startsWith("/") ? scrub(p, 120) : "";
}

/** The first stack line that points at code (skips the "Error: message" line). Line/column numbers stay. */
function topFrame(stack) {
  const lines = String(stack || "").split("\n").map(l => l.trim()).filter(Boolean);
  return lines.find(l => /^at\s|@|\.js|\.jsx/.test(l) && !/^[A-Za-z]*Error:/.test(l)) || "";
}

/** Same error → same id. Numbers inside the message are ignored, so "pick 12" and "pick 13" group together. */
function fingerprint({ kind, message, stack, callable }) {
  const msg = String(message || "").replace(/\d+/g, "#");
  const frame = topFrame(stack).replace(/\?[^:)]*/g, "");
  return crypto.createHash("sha1").update([kind, msg, frame, callable || ""].join("|")).digest("hex").slice(0, 32);
}

/** Validates and scrubs one report. Throws invalid-argument for a report that is not one. */
function normalizeReport(data) {
  const kind = String(data.kind || "");
  if (!KINDS.includes(kind)) throw new HttpsError("invalid-argument", "Unknown error kind.");
  const message = scrub(data.message, MESSAGE_MAX).trim();
  if (!message) throw new HttpsError("invalid-argument", "Message is required.");
  return {
    kind,
    message,
    stack: scrub(data.stack, STACK_MAX),
    componentStack: kind === "react" ? scrub(data.componentStack, STACK_MAX) : "",
    source: scrub(data.source, 60),
    callable: kind === "callable" ? scrub(data.callable, 60) : "",
    code: kind === "callable" ? scrub(data.code, 40) : "",
    page: cleanPage(data.page),
    release: scrub(data.release, 40),
    userAgent: scrub(data.userAgent, 200),
    leagueId: /^[A-Za-z0-9_-]{1,64}$/.test(String(data.leagueId || "")) ? String(data.leagueId) : "",
  };
}

/** Counts one report against the limit, or throws resource-exhausted. */
async function takeAttempt(db, key, limit, nowMs) {
  const ref = db.collection("client_error_limits").doc(key);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const recent = ((snap.exists && snap.data().times) || []).filter(ms => nowMs - ms < limit.windowMs);
    if (recent.length >= limit.max) throw new HttpsError("resource-exhausted", "Too many error reports.");
    tx.set(ref, { times: [...recent, nowMs] });
  });
}

/**
 * Stores one browser error. Signed-out visitors may report too (Home and the help centre are public).
 * @returns {{ id: string, count: number }}
 */
async function reportClientError(db, auth, data, nowMs = Date.now()) {
  const report = normalizeReport(data || {});
  const uid = auth?.uid || null;
  await takeAttempt(db, uid || SIGNED_OUT_KEY, uid ? LIMITS.user : LIMITS.signedOut, nowMs);

  const id = fingerprint(report);
  const ref = db.collection("client_errors").doc(id);
  let count = 0;
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const now = FieldValue.serverTimestamp();
    if (!snap.exists) {
      count = 1;
      tx.set(ref, {
        ...report,
        count: 1,
        userCount: uid ? 1 : 0,
        sampleUids: uid ? [uid] : [],
        signedOutCount: uid ? 0 : 1,
        lastUid: uid,
        status: "open",
        firstSeenAt: now,
        lastSeenAt: now,
      });
      return;
    }
    const prev = snap.data();
    const samples = prev.sampleUids || [];
    const newUser = uid && !samples.includes(uid);
    count = (prev.count || 0) + 1;
    const update = {
      count,
      lastSeenAt: now,
      // The latest details win: a newer build may give a better stack.
      stack: report.stack || prev.stack || "",
      page: report.page || prev.page || "",
      release: report.release || prev.release || "",
      userAgent: report.userAgent || prev.userAgent || "",
      leagueId: report.leagueId || prev.leagueId || "",
    };
    if (uid) update.lastUid = uid;
    else update.signedOutCount = (prev.signedOutCount || 0) + 1;
    // userCount is exact up to SAMPLE_UIDS users, then a lower bound ("10+").
    if (newUser && samples.length < SAMPLE_UIDS) {
      update.sampleUids = [...samples, uid];
      update.userCount = samples.length + 1;
    }
    if (prev.status === "resolved") {
      update.status = "open";
      update.reopenedAt = now;
    }
    tx.update(ref, update);
  });
  return { id, count };
}

/** Admin: mark an error resolved, or open it again. @param {{ errorId, action: 'resolve'|'reopen' }} data */
async function resolveClientError(db, auth, data) {
  const action = data.action;
  if (action !== "resolve" && action !== "reopen") throw new HttpsError("invalid-argument", "Unknown action.");
  if (!data.errorId) throw new HttpsError("invalid-argument", "Error id is required.");
  const ref = db.collection("client_errors").doc(String(data.errorId));
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError("not-found", "Error not found.");
  if (action === "reopen") {
    await ref.update({ status: "open", resolvedAt: FieldValue.delete(), resolvedBy: FieldValue.delete() });
  } else {
    await ref.update({ status: "resolved", resolvedAt: FieldValue.serverTimestamp(), resolvedBy: auth.uid });
  }
  return { status: action === "reopen" ? "open" : "resolved" };
}

module.exports = {
  KINDS,
  LIMITS,
  SAMPLE_UIDS,
  scrub,
  cleanPage,
  fingerprint,
  normalizeReport,
  reportClientError,
  resolveClientError,
};
