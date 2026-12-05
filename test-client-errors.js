/**
 * test-client-errors.js
 *
 * Browser error reports (issue #19): functions/clientErrors.js, the `reportClientError` / `resolveClientError`
 * callables and the `client_errors` rule.
 *
 *  A. Pure: scrub removes emails, URL query strings and long numbers; fingerprints group the same error.
 *  B. Callable: signed in and signed out may report; the same error makes one document with a count and a user count;
 *     emails and query strings never reach Firestore; bad reports are refused; the per-user limit holds.
 *  C. Rules: an admin reads client_errors; a manager cannot; nobody writes from the browser.
 *  D. Resolve: admin only; a new report of a resolved error opens it again.
 *
 * Writes only to the emulator and removes what it wrote. Needs the Functions emulator:
 *   firebase emulators:exec --only functions,firestore,auth "npx tsx test-client-errors.js"
 */
import { createRequire } from "module";
import { initializeApp } from "firebase/app";
import { getAuth, connectAuthEmulator, createUserWithEmailAndPassword, signInWithEmailAndPassword, deleteUser } from "firebase/auth";
import { getFunctions, connectFunctionsEmulator, httpsCallable } from "firebase/functions";
import { getFirestore, connectFirestoreEmulator, getDoc, doc as cdoc, setDoc as csetDoc } from "firebase/firestore";
import { requireEmulator, createAdminFixtures, emulatorHosts } from "./test-support.js";

requireEmulator("test-client-errors.js");
const require = createRequire(import.meta.url);
const ce = require("./functions/clientErrors.js");

const firebaseConfig = {
  projectId: "pwhl-fantasy-mobile-26",
  appId: "1:502197146749:web:48318c0fda30defd4dcd14",
  apiKey: "AIzaSyBUpX8nhgUOoBJABs9UNsv0j2GAVL57ZDU",
  authDomain: "pwhl-fantasy-mobile-26.firebaseapp.com",
};
const hosts = emulatorHosts();
const { adminDb } = createAdminFixtures(firebaseConfig.projectId, "test-client-errors");

let failures = 0;
const check = (ok, label) => { console.log(`${ok ? "✅" : "❌"} ${label}`); if (!ok) failures++; };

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

// ---------------------------------------------------------------- A. pure

console.log("\nA — scrub and fingerprint");
check(ce.scrub("Failed for jane.doe@example.com", 500) === "Failed for <email>", "emails are removed");
check(ce.scrub("GET https://x.example/a/b?token=abc&u=1 failed", 500) === "GET https://x.example/a/b failed", "URL query strings are removed");
check(ce.scrub("card 4111111111111111", 500) === "card <number>", "long numbers are removed");
check(ce.scrub("invite 123456", 500) === "invite 123456", "a 6-digit invite code stays");
check(ce.cleanPage("/roster?league=abc#x") === "/roster" && ce.cleanPage("https://evil.example/x") === "", "page: path only");
const stack = "TypeError: x is undefined\n    at Roster (https://app.example/assets/Roster-abc.js:12:34)\n    at div";
const fp1 = ce.fingerprint({ kind: "error", message: "Pick 12 failed", stack, callable: "" });
const fp2 = ce.fingerprint({ kind: "error", message: "Pick 13 failed", stack, callable: "" });
const fp3 = ce.fingerprint({ kind: "rejection", message: "Pick 12 failed", stack, callable: "" });
check(fp1 === fp2, "numbers in the message do not split a group");
check(fp1 !== fp3, "a different kind is a different error");

// ---------------------------------------------------------------- B–D. emulator

const anon = client("ce-anon");
const manager = client("ce-manager");
const admin = client("ce-admin");
const created = { users: [], errorIds: new Set() };
const runTag = `t${Date.now()}`; // a fresh message each run, so earlier runs never group with this one

try {
  const mUser = await signUp(manager, "ce_manager_temp@example.com");
  const aUser = await signUp(admin, "ce_admin_temp@example.com");
  created.users.push(mUser, aUser);
  await adminDb.doc(`users/${mUser.uid}`).set({ email: mUser.email, role: "user" });
  await adminDb.doc(`users/${aUser.uid}`).set({ email: aUser.email, role: "admin" });
  for (const key of [mUser.uid, aUser.uid, "_signed_out"]) await adminDb.doc(`client_error_limits/${key}`).delete();

  console.log("\nB — reportClientError");
  const report = {
    kind: "error",
    message: `Cannot read properties of undefined (${runTag}) for jane.doe@example.com`,
    stack: `TypeError: boom\n    at Roster (https://app.example/assets/Roster-abc.js?v=secret:12:34)`,
    page: "/roster?invite=123456",
    leagueId: "L1",
    release: "abc1234",
    userAgent: "TestAgent/1.0",
  };
  const r1 = await manager.call("reportClientError", report);
  check(r1.ok && r1.data.count === 1, "a signed-in manager reports an error");
  created.errorIds.add(r1.data?.id);
  const r2 = await manager.call("reportClientError", report);
  check(r2.ok && r2.data.id === r1.data.id && r2.data.count === 2, "the same error again: same document, count 2");
  const r3 = await anon.call("reportClientError", report);
  check(r3.ok && r3.data.id === r1.data.id, "a signed-out visitor may report");
  const r4 = await admin.call("reportClientError", report);
  check(r4.ok && r4.data.count === 4, "a second account: count 4");

  const stored = (await adminDb.doc(`client_errors/${r1.data.id}`).get()).data();
  const all = JSON.stringify(stored);
  check(!all.includes("@example.com") && !all.includes("secret") && !all.includes("invite="), "no email or query string is stored");
  check(stored.page === "/roster" && stored.leagueId === "L1" && stored.release === "abc1234", "page path, league id and build stored");
  check(stored.userCount === 2 && stored.signedOutCount === 1 && stored.sampleUids.includes(mUser.uid), "user count 2, signed out 1");
  check(stored.status === "open" && stored.lastUid === aUser.uid, "open, last uid stored");

  check((await manager.call("reportClientError", { kind: "nope", message: "x" })).code === "functions/invalid-argument", "an unknown kind is refused");
  check((await manager.call("reportClientError", { kind: "error", message: "   " })).code === "functions/invalid-argument", "an empty message is refused");

  const callable = await manager.call("reportClientError", { kind: "callable", message: `internal ${runTag}`, callable: "saveLineup", code: "functions/internal" });
  created.errorIds.add(callable.data?.id);
  const cDoc = (await adminDb.doc(`client_errors/${callable.data.id}`).get()).data();
  check(callable.ok && cDoc.callable === "saveLineup" && cDoc.code === "functions/internal", "a failed callable keeps its name and code");

  // The limit: 30 an hour per user. The manager has sent 5 so far (r1, r2, 2 refused before the limit, callable).
  await adminDb.doc(`client_error_limits/${mUser.uid}`).set({ times: Array.from({ length: 30 }, () => Date.now()) });
  check((await manager.call("reportClientError", report)).code === "functions/resource-exhausted", "the 31st report in an hour is refused");

  console.log("\nC — rules");
  check(await admin.can(getDoc(cdoc(admin.db, "client_errors", r1.data.id))), "an admin reads client_errors");
  check(!(await manager.can(getDoc(cdoc(manager.db, "client_errors", r1.data.id)))), "a manager cannot");
  check(!(await admin.can(csetDoc(cdoc(admin.db, "client_errors", "x"), { message: "x" }))), "no browser writes, even an admin");

  console.log("\nD — resolve");
  check((await manager.call("resolveClientError", { errorId: r1.data.id, action: "resolve" })).code === "functions/permission-denied", "a manager cannot resolve");
  check((await admin.call("resolveClientError", { errorId: r1.data.id, action: "resolve" })).ok
    && (await adminDb.doc(`client_errors/${r1.data.id}`).get()).data().status === "resolved", "an admin resolves");
  await adminDb.doc(`client_error_limits/${aUser.uid}`).delete();
  await admin.call("reportClientError", report);
  const reopened = (await adminDb.doc(`client_errors/${r1.data.id}`).get()).data();
  check(reopened.status === "open" && reopened.reopenedAt, "a new report opens a resolved error again");
} finally {
  for (const id of created.errorIds) if (id) await adminDb.doc(`client_errors/${id}`).delete();
  await adminDb.doc("client_error_limits/_signed_out").delete();
  for (const u of created.users) {
    await adminDb.doc(`users/${u.uid}`).delete();
    await adminDb.doc(`client_error_limits/${u.uid}`).delete();
    try { await deleteUser(u); } catch { /* fine in the emulator */ }
  }
}

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll checks passed.");
process.exit(failures ? 1 : 0);
