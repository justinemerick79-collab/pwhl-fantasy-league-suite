/**
 * test-customer-support.js
 *
 * Customer support and suggestions (CEO, 2026-12-04): functions/support.js, its firestore.rules lines, the support
 * staff tier, and the suggestion matcher (server copy functions/suggestionMatch.js vs browser copy
 * src/services/suggestionMatch.js — they must agree).
 *
 *  A. Matcher: both copies give the same scores; duplicates are found, unrelated ideas are not.
 *  B. Text filter for ideas (nameSafety.textProblem): no false positives on normal sentences.
 *  C. Support requests: signed in only, validation, own-read only, rate limit, staff resolve / reopen with a reply.
 *  D. Support tier: reads requests and ideas, cannot read users or run admin callables.
 *  E. Suggestions: post, duplicate check and "post anyway", votes (one each, can be taken back), own votes doc,
 *     voter lists unreadable, browser writes refused, merge (voters combined once), remove (text kept for staff).
 *
 * Writes only to the emulator and removes what it wrote. Needs the Functions emulator:
 *   firebase emulators:exec --only functions,firestore,auth "npx tsx test-customer-support.js"
 */
import { createRequire } from "module";
import { initializeApp } from "firebase/app";
import { getAuth, connectAuthEmulator, createUserWithEmailAndPassword, signInWithEmailAndPassword, deleteUser } from "firebase/auth";
import { getFunctions, connectFunctionsEmulator, httpsCallable } from "firebase/functions";
import {
  getFirestore, connectFirestoreEmulator, collection, query, where, getDocs, getDoc, doc as cdoc, setDoc as csetDoc, limit,
} from "firebase/firestore";
import { requireEmulator, createAdminFixtures, emulatorHosts } from "./test-support.js";
import * as browserMatch from "./src/services/suggestionMatch.js";

requireEmulator("test-customer-support.js");
const require = createRequire(import.meta.url);
const serverMatch = require("./functions/suggestionMatch.js");
const { textProblem } = require("./functions/nameSafety.js");

const firebaseConfig = {
  projectId: "pwhl-fantasy-mobile-26",
  appId: "1:502197146749:web:48318c0fda30defd4dcd14",
  apiKey: "AIzaSyBUpX8nhgUOoBJABs9UNsv0j2GAVL57ZDU",
  authDomain: "pwhl-fantasy-mobile-26.firebaseapp.com",
};
const hosts = emulatorHosts();
const { adminDb } = createAdminFixtures(firebaseConfig.projectId, "test-customer-support");

let failures = 0;
const check = (ok, label) => { console.log(`${ok ? "✅" : "❌"} ${label}`); if (!ok) failures++; };

/** One client app per person, each with its own sign-in. */
function client(name) {
  const app = initializeApp(firebaseConfig, name);
  const auth = getAuth(app);
  connectAuthEmulator(auth, hosts.authUrl, { disableWarnings: true });
  const functions = getFunctions(app, "us-central1");
  connectFunctionsEmulator(functions, "127.0.0.1", 5001);
  const db = getFirestore(app);
  connectFirestoreEmulator(db, hosts.firestore.host, hosts.firestore.port);
  return {
    auth, db,
    call: async (fn, data) => {
      try { return { ok: true, data: (await httpsCallable(functions, fn)(data)).data }; } catch (err) { return { ok: false, code: err.code, message: err.message }; }
    },
    can: async (promise) => { try { await promise; return true; } catch { return false; } },
  };
}

async function signUp(c, email) {
  const pw = "TempPassword123!";
  try { return (await createUserWithEmailAndPassword(c.auth, email, pw)).user; } catch { return (await signInWithEmailAndPassword(c.auth, email, pw)).user; }
}

// ---------------------------------------------------------------- A. matcher

console.log("\nA — matcher");
const pool = [
  { id: "s1", title: "Add a mock draft", details: "Practice drafting before the real one", status: "open" },
  { id: "s2", title: "Dark mode", details: "", status: "open" },
  { id: "s3", title: "Push notifications when it is my pick", details: "", status: "open" },
  { id: "s4", title: "Show goalie starts for the week", details: "Which goaltenders start", status: "open" },
  { id: "s5", title: "League chat", details: "Trash talk with my league", status: "open" },
  { id: "s6", title: "Keeper leagues", details: "Keep players next season", status: "merged" },
];
const cases = [
  [{ title: "Please add a dark mode theme to the app" }, "s2"],
  [{ title: "Mock drafts for practice" }, "s1"],
  [{ title: "Notify me when I'm on the clock in the draft", details: "an alert on my phone" }, "s3"],
  [{ title: "Which goaltenders are starting this week" }, "s4"],
  [{ title: "Chat with my league", details: "messages" }, "s5"],
];
for (const [idea, want] of cases) {
  const top = serverMatch.findSimilar(idea, pool)[0];
  check(top?.id === want, `"${idea.title}" → ${want} (got ${top?.id ?? "none"}, ${top?.score ?? 0})`);
}
check(serverMatch.findSimilar({ title: "Trade deadline reminders for my league" }, pool, { min: serverMatch.ASK_BEFORE_POSTING_AT }).length === 0,
  "an unrelated idea does not stop posting");
check(serverMatch.findSimilar({ title: "Keeper leagues please" }, pool).every(r => r.id !== "s6"), "merged ideas are never offered");
check(serverMatch.findSimilar({ title: "Dark mode please" }, pool, { min: serverMatch.ASK_BEFORE_POSTING_AT })[0]?.id === "s2",
  "a near copy is caught before posting");
let parity = true;
for (const a of [...pool, ...cases.map(c => c[0])]) {
  for (const b of pool) if (serverMatch.similarity(a, b) !== browserMatch.similarity(a, b)) parity = false;
}
check(parity, "server and browser matchers give the same scores");
check(serverMatch.SHOW_SIMILAR_AT === browserMatch.SHOW_SIMILAR_AT && serverMatch.ASK_BEFORE_POSTING_AT === browserMatch.ASK_BEFORE_POSTING_AT,
  "server and browser thresholds match");

// ---------------------------------------------------------------- B. text filter

console.log("\nB — idea text filter");
for (const ok of ["Please push it to the computer app", "A unique grape-coloured theme", "Scunthorpe style stats page", "Show penalty kill time"]) {
  check(textProblem(ok) === null, `allowed: "${ok}"`);
}
check(textProblem("see https://example.com for details") === "contact", "links refused");
check(textProblem("email me at someone@example.com") === "contact", "emails refused");

// ---------------------------------------------------------------- C–E. callables and rules

const created = { users: [], requests: [], suggestions: [] };
const anon = client("cs-anon");
const manager = client("cs-manager");
const other = client("cs-other");
const staff = client("cs-staff");

try {
  const mUser = await signUp(manager, "cs_manager_temp@example.com");
  const oUser = await signUp(other, "cs_other_temp@example.com");
  const sUser = await signUp(staff, "cs_staff_temp@example.com");
  created.users.push(mUser, oUser, sUser);
  await adminDb.doc(`users/${mUser.uid}`).set({ email: mUser.email, role: "user" });
  await adminDb.doc(`users/${oUser.uid}`).set({ email: oUser.email, role: "user" });
  await adminDb.doc(`users/${sUser.uid}`).set({ email: sUser.email, role: "support" });
  for (const u of created.users) await adminDb.doc(`support_limits/${u.uid}`).delete();

  console.log("\nC — support requests");
  check((await anon.call("submitSupportRequest", { category: "draft", message: "Hello there, help" })).code === "functions/unauthenticated", "signed out: refused");
  check((await manager.call("submitSupportRequest", { category: "nope", message: "Hello there, help" })).code === "functions/invalid-argument", "unknown topic refused");
  check((await manager.call("submitSupportRequest", { category: "draft", message: "short" })).code === "functions/invalid-argument", "a too-short message refused");
  const sent = await manager.call("submitSupportRequest", { category: "draft", message: "My auto-draft picked two goalies.", page: "/draft_room", leagueId: "L1" });
  check(sent.ok && sent.data.id, "a manager sends a request");
  created.requests.push(sent.data?.id);
  const stored = (await adminDb.doc(`support_requests/${sent.data.id}`).get()).data();
  check(stored.uid === mUser.uid && stored.email === mUser.email && stored.status === "open" && stored.page === "/draft_room", "stored with uid, email, page, status open");

  const mine = await manager.can(getDocs(query(collection(manager.db, "support_requests"), where("uid", "==", mUser.uid), limit(20))));
  check(mine, "a manager can list their own requests");
  check(!(await other.can(getDoc(cdoc(other.db, "support_requests", sent.data.id)))), "another manager cannot read it");
  check(!(await other.can(getDocs(query(collection(other.db, "support_requests"), where("status", "==", "open"))))), "a manager cannot list everyone's requests");
  check(!(await manager.can(csetDoc(cdoc(manager.db, "support_requests", "x"), { uid: mUser.uid }))), "no browser writes");

  check((await manager.call("resolveSupportRequest", { requestId: sent.data.id, action: "resolve" })).code === "functions/permission-denied", "a manager cannot resolve");
  const res = await staff.call("resolveSupportRequest", { requestId: sent.data.id, action: "resolve", reply: "Fixed — thanks!" });
  check(res.ok, "support staff resolve");
  const after = (await adminDb.doc(`support_requests/${sent.data.id}`).get()).data();
  check(after.status === "resolved" && after.reply === "Fixed — thanks!" && after.resolvedBy === sUser.uid, "resolved with reply and resolver");
  const replySeen = (await getDoc(cdoc(manager.db, "support_requests", sent.data.id))).data();
  check(replySeen.reply === "Fixed — thanks!", "the manager sees the reply");
  check((await staff.call("resolveSupportRequest", { requestId: sent.data.id, action: "reopen" })).ok
    && (await adminDb.doc(`support_requests/${sent.data.id}`).get()).data().status === "open", "staff can reopen");

  let limited = null;
  for (let i = 0; i < 5; i++) {
    const r = await manager.call("submitSupportRequest", { category: "other", message: `Message number ${i} for the limit` });
    if (r.ok) created.requests.push(r.data.id); else { limited = r; break; }
  }
  check(limited?.code === "functions/resource-exhausted", "the 6th request in an hour is refused");

  console.log("\nD — support tier");
  check(await staff.can(getDocs(query(collection(staff.db, "support_requests"), where("status", "==", "open"), limit(200)))), "support staff list open requests");
  check(!(await staff.can(getDocs(collection(staff.db, "users")))), "support staff cannot read users");
  check((await staff.call("runNewsSync", {})).code === "functions/permission-denied", "support staff cannot run admin callables");

  console.log("\nE — suggestions");
  check((await anon.call("submitSuggestion", { title: "Add a mock draft" })).code === "functions/unauthenticated", "signed out: cannot post");
  check((await manager.call("submitSuggestion", { title: "Mock" })).code === "functions/invalid-argument", "a too-short title refused");
  check((await manager.call("submitSuggestion", { title: "Visit www.spam.example now" })).code === "functions/invalid-argument", "links refused");
  const first = await manager.call("submitSuggestion", { title: "Add a mock draft", details: "Practice before the real draft" });
  check(first.ok && first.data.id, "a manager posts an idea");
  created.suggestions.push(first.data.id);
  const s1 = (await adminDb.doc(`suggestions/${first.data.id}`).get()).data();
  check(s1.voteCount === 1 && s1.authorUid === mUser.uid && s1.status === "open", "the author's vote counts: 1");

  const dup = await other.call("submitSuggestion", { title: "Mock drafts for practice" });
  check(dup.ok && dup.data.duplicates?.[0]?.id === first.data.id, "a similar idea comes back as a duplicate, not posted");
  const forced = await other.call("submitSuggestion", { title: "Mock drafts for practice", force: true });
  check(forced.ok && forced.data.id, "post anyway works");
  created.suggestions.push(forced.data.id);

  check((await other.call("voteSuggestion", { suggestionId: first.data.id, vote: true })).data?.voteCount === 2, "another manager votes: 2");
  check((await other.call("voteSuggestion", { suggestionId: first.data.id, vote: true })).data?.voteCount === 2, "voting twice counts once");
  check((await other.call("voteSuggestion", { suggestionId: first.data.id, vote: false })).data?.voteCount === 1, "taking the vote back: 1");
  await other.call("voteSuggestion", { suggestionId: first.data.id, vote: true });

  check(await other.can(getDoc(cdoc(other.db, "suggestion_votes", oUser.uid))), "a manager reads their own votes");
  check(!(await other.can(getDoc(cdoc(other.db, "suggestion_votes", mUser.uid)))), "but not someone else's");
  check(!(await other.can(getDocs(collection(other.db, `suggestions/${first.data.id}/votes`)))), "voter lists are not readable");
  check(await other.can(getDocs(query(collection(other.db, "suggestions"), limit(50)))), "every signed-in manager reads the board");
  check(!(await other.can(csetDoc(cdoc(other.db, "suggestions", first.data.id), { voteCount: 99 }, { merge: true }))), "no browser writes to ideas");

  check((await manager.call("mergeSuggestion", { sourceId: forced.data.id, targetId: first.data.id })).code === "functions/permission-denied", "a manager cannot merge");
  // forced has voters {other}; first has {manager, other} → merged total stays 2 (other counts once).
  const merged = await staff.call("mergeSuggestion", { sourceId: forced.data.id, targetId: first.data.id });
  check(merged.ok && merged.data.voteCount === 2, `merge combines voters once (got ${merged.data?.voteCount})`);
  const src = (await adminDb.doc(`suggestions/${forced.data.id}`).get()).data();
  const tgt = (await adminDb.doc(`suggestions/${first.data.id}`).get()).data();
  check(src.status === "merged" && src.mergedInto === first.data.id, "the duplicate is marked merged");
  check(tgt.mergedFrom?.some(m => m.id === forced.data.id), "the kept idea lists the merged title");
  check((await other.call("voteSuggestion", { suggestionId: forced.data.id, vote: false })).code === "functions/failed-precondition", "a merged idea takes no votes");

  check((await staff.call("updateSuggestion", { suggestionId: first.data.id, status: "planned", response: "On the list for January." })).ok
    && (await adminDb.doc(`suggestions/${first.data.id}`).get()).data().status === "planned", "staff set status and response");
  check((await manager.call("updateSuggestion", { suggestionId: first.data.id, status: "done" })).code === "functions/permission-denied", "a manager cannot change status");
  await staff.call("updateSuggestion", { suggestionId: first.data.id, status: "removed" });
  const removed = (await adminDb.doc(`suggestions/${first.data.id}`).get()).data();
  const kept = (await adminDb.doc(`suggestion_removals/${first.data.id}`).get()).data();
  check(removed.title === "Removed idea" && removed.details === "" && kept?.title === "Add a mock draft", "remove blanks the idea and keeps the text for staff");
  check(!(await manager.can(getDoc(cdoc(manager.db, "suggestion_removals", first.data.id)))) && await staff.can(getDoc(cdoc(staff.db, "suggestion_removals", first.data.id))),
    "removed text: staff read only");
} finally {
  for (const id of created.requests.filter(Boolean)) await adminDb.doc(`support_requests/${id}`).delete();
  for (const id of created.suggestions.filter(Boolean)) {
    for (const v of (await adminDb.collection(`suggestions/${id}/votes`).get()).docs) await v.ref.delete();
    await adminDb.doc(`suggestions/${id}`).delete();
    await adminDb.doc(`suggestion_removals/${id}`).delete();
  }
  for (const u of created.users) {
    await adminDb.doc(`users/${u.uid}`).delete();
    await adminDb.doc(`suggestion_votes/${u.uid}`).delete();
    await adminDb.doc(`support_limits/${u.uid}`).delete();
    try { await deleteUser(u); } catch { /* only the signed-in user of each app can delete itself; fine in the emulator */ }
  }
}

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll checks passed.");
process.exit(failures ? 1 : 0);
