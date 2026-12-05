/**
 * Team logos end to end against the emulators (functions/teamLogos.js, storage.rules, firestore.rules).
 *
 *   firebase emulators:exec --only functions,firestore,auth,storage "npx tsx test-team-logos.js"
 *
 * Covers: team name / logo rules as real signed-in users; the browser can no longer write logo files or image logos;
 * uploadTeamLogo (server re-encode, saved on the team); the trigger deleting the replaced file; the image safety check
 * (SafeSearch answers stubbed — no network): refusals store nothing and log no image, racy limit, fail closed, timeout;
 * the per-user attempt limit; importing a logo from a web link (stubbed fetch) and the link guard; the one-time
 * rescan of stored logos (refused → initials, missing file, check down, second run); reporting a logo and the admin's
 * keep / reset.
 */
import { createRequire } from "node:module";
import { connectAuthEmulator, createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut } from "firebase/auth";
import { connectFirestoreEmulator, doc, updateDoc, getDocs, collection } from "firebase/firestore";
import { connectStorageEmulator, ref, uploadBytes, deleteObject } from "firebase/storage";
import { requireEmulator, emulatorHosts } from "./test-support.js";

requireEmulator("test-team-logos.js");
if (!process.env.FIREBASE_STORAGE_EMULATOR_HOST) {
  console.error("❌ FIREBASE_STORAGE_EMULATOR_HOST not set. Run with the storage emulator (see the header).");
  process.exit(1);
}
const hosts = emulatorHosts();
const { db, auth, storage } = await import("./src/firebase.js");
connectFirestoreEmulator(db, hosts.firestore.host, hosts.firestore.port);
connectAuthEmulator(auth, hosts.authUrl, { disableWarnings: true });
const [stHost, stPort] = process.env.FIREBASE_STORAGE_EMULATOR_HOST.split(":");
connectStorageEmulator(storage, stHost, Number(stPort));

// The functions' own firebase-admin (teamLogos.js uses its default app), so fixtures and the code under test share it.
const fnRequire = createRequire(new URL("./functions/package.json", import.meta.url));
const { initializeApp } = fnRequire("firebase-admin/app");
const { getFirestore } = fnRequire("firebase-admin/firestore");
const { getStorage } = fnRequire("firebase-admin/storage");
const sharp = fnRequire("sharp");
const teamLogos = fnRequire("./teamLogos.js");
const { loadLeagueForMember } = fnRequire("./rosterActions.js");
// Must be the bucket the Functions emulator's trigger uses. Signed in to the Firebase CLI, that is the project's real
// bucket (below). Signed out — as in CI — the emulator falls back to "<project>.appspot.com", so CI sets
// TEST_STORAGE_BUCKET; otherwise the trigger deletes in another bucket and the "trigger deletes" checks fail.
const BUCKET = process.env.TEST_STORAGE_BUCKET || "pwhl-fantasy-mobile-26.firebasestorage.app";
initializeApp({ projectId: "pwhl-fantasy-mobile-26", storageBucket: BUCKET });
const adb = getFirestore();
const bucket = getStorage().bucket();

let failures = 0;
const check = (ok, msg) => { console.log(`${ok ? "✅" : "❌"} ${msg}`); if (!ok) failures++; };
const denied = async (label, fn) => {
  try { await fn(); check(false, `${label} — expected a refusal, but it worked`); }
  catch (e) { check(/permission|unauthorized/i.test(e.code || e.message), `${label} is refused (${e.code || e.message})`); }
};
const allowed = async (label, fn) => {
  try { await fn(); check(true, `${label} works`); }
  catch (e) { check(false, `${label} — refused: ${e.code || e.message}`); }
};
const rejects = async (label, fn, pattern) => {
  try { await fn(); check(false, `${label} — expected an error`); }
  catch (e) { check(pattern.test(e.message), `${label} → "${e.message}"`); }
};

const PW = "logo-test-pw-1";
const uids = {};
async function signInAs(key) {
  await signOut(auth).catch(() => {});
  const email = `logo-${key.toLowerCase()}@example.test`;
  try { uids[key] = (await createUserWithEmailAndPassword(auth, email, PW)).user.uid; }
  catch { uids[key] = (await signInWithEmailAndPassword(auth, email, PW)).user.uid; }
}

const LEAGUE = "test_team_logos";
const leagueRef = adb.doc(`fantasy_leagues/${LEAGUE}`);
const png = (w, h) => sharp({ create: { width: w, height: h, channels: 3, background: { r: 61, g: 46, b: 255 } } }).png().toBuffer();
const webp = async () => sharp(await png(256, 256)).webp().toBuffer();

// SafeSearch stub: answers with the given ratings through the real checkImageSafety parser.
const SAFE = { adult: "VERY_UNLIKELY", violence: "VERY_UNLIKELY", medical: "VERY_UNLIKELY", racy: "VERY_UNLIKELY", spoof: "POSSIBLE" };
let visionCalls = 0;
const vision = (ratings) => async (buf) => teamLogos.checkImageSafety(buf, {
  getToken: async () => "test-token",
  fetchImpl: async (url, init) => {
    visionCalls++;
    const body = JSON.parse(init.body);
    if (!url.startsWith("https://vision.googleapis.com/") || !body.requests[0].image.content) throw new Error("bad Vision request");
    return new Response(JSON.stringify({ responses: [{ safeSearchAnnotation: { ...SAFE, ...ratings } }] }), { status: 200 });
  },
});
const safe = vision({});
const resetAttempts = (uid) => adb.doc(`logo_attempts/${uid}`).delete();

async function waitFor(fn, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return true; await new Promise(r => setTimeout(r, 300)); }
  return false;
}

try {
  await signInAs("A"); await signInAs("B");
  await leagueRef.set({ name: "Logo League", ownerId: uids.A, commissionerId: uids.A, members: [uids.A, uids.B], maxTeams: 2, status: "active" });
  await leagueRef.collection("teams").doc("tA").set({ teamName: "Team A", ownerId: uids.A, players: [] });
  await leagueRef.collection("teams").doc("tB").set({ teamName: "Team B", ownerId: uids.B, players: [] });
  const teamB = doc(db, `fantasy_leagues/${LEAGUE}/teams`, "tB");
  const teamA = doc(db, `fantasy_leagues/${LEAGUE}/teams`, "tA");

  console.log("\n1. BUILT-IN LOGO (firestore.rules)");
  await signInAs("B");
  await denied("owner renames own team directly (names go through setTeamName)", () => updateDoc(teamB, { teamName: "Team Bravo" }));
  await allowed("owner picks a built-in icon", () => updateDoc(teamB, { logo: { type: "preset", id: "flame", color: "red" } }));
  await denied("owner adds extra fields to a preset", () => updateDoc(teamB, { logo: { type: "preset", id: "flame", color: "red", x: 1 } }));
  await denied("owner points the logo at another site", () => updateDoc(teamB, { logo: { type: "image", url: "https://evil.example/x.png", path: `team-logos/${uids.B}/x.webp`, source: "upload" } }));
  await denied("member changes another team's logo", () => updateDoc(teamA, { logo: { type: "preset", id: "zap", color: "ink" } }));
  await allowed("owner removes the logo", () => updateDoc(teamB, { logo: null }));

  await denied("owner sets an image logo from the browser", () => updateDoc(teamB, { logo: { type: "image", url: `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/team-logos%2F${uids.B}%2Fx.webp?alt=media&token=abc`, path: `team-logos/${uids.B}/x.webp`, source: "upload" } }));

  console.log("\n2. THE BROWSER CANNOT WRITE LOGO FILES (storage.rules)");
  const small = await webp();
  check(small.length < 200 * 1024, `a 256×256 WebP is small (${small.length} bytes)`);
  await denied("upload a WebP to own folder", () => uploadBytes(ref(storage, `team-logos/${uids.B}/${LEAGUE}-tB-1.webp`), small, { contentType: "image/webp" }));
  await denied("upload into another user's folder", () => uploadBytes(ref(storage, `team-logos/${uids.A}/${LEAGUE}-tB-2.webp`), small, { contentType: "image/webp" }));
  await denied("upload outside team-logos/", () => uploadBytes(ref(storage, `other/${uids.B}.webp`), small, { contentType: "image/webp" }));

  console.log("\n3. UPLOAD THROUGH THE SERVER, THEN REPLACE IT (uploadTeamLogo)");
  const up = await teamLogos.uploadTeamLogo(adb, { uid: uids.B }, { leagueId: LEAGUE, teamId: "tB", image: (await png(600, 400)).toString("base64") }, { checkSafety: safe });
  const upSaved = (await leagueRef.collection("teams").doc("tB").get()).data().logo;
  check(upSaved?.type === "image" && upSaved.source === "upload" && upSaved.path === up.logo.path && upSaved.path.startsWith(`team-logos/${uids.B}/`), "the uploaded logo is saved on the team");
  const [upBytes] = await bucket.file(upSaved.path).download();
  const upInfo = await sharp(upBytes).metadata();
  check(upInfo.format === "webp" && upInfo.width === 256 && upInfo.height === 256 && upBytes.length < 200 * 1024, `the server stored its own 256×256 WebP (${upBytes.length} bytes, from a 600×400 PNG)`);
  await denied("the browser deletes the stored logo file", () => deleteObject(ref(storage, upSaved.path)));
  await rejects("upload bytes that are not an image", () => teamLogos.uploadTeamLogo(adb, { uid: uids.B }, { leagueId: LEAGUE, teamId: "tB", image: Buffer.from("not an image").toString("base64") }, { checkSafety: safe }), /isn't an image/);
  await rejects("upload over 512 KB", () => teamLogos.uploadTeamLogo(adb, { uid: uids.B }, { leagueId: LEAGUE, teamId: "tB", image: Buffer.alloc(600 * 1024).toString("base64") }, { checkSafety: safe }), /smaller image/);
  await rejects("a member uploads for another team", () => teamLogos.uploadTeamLogo(adb, { uid: uids.B }, { leagueId: LEAGUE, teamId: "tA", image: small.toString("base64") }, { checkSafety: safe }), /Only the team's manager/);
  await allowed("owner switches to a built-in icon", () => updateDoc(teamB, { logo: { type: "preset", id: "star", color: "gold" } }));
  check(await waitFor(async () => !(await bucket.file(upSaved.path).exists())[0]), "the trigger deletes the replaced file");
  await resetAttempts(uids.B);

  console.log("\n3b. IMAGE SAFETY CHECK (SafeSearch stubbed)");
  const filesNow = async () => (await bucket.getFiles({ prefix: "team-logos/" }))[0].length;
  const before = await filesNow();
  const refusals = async () => (await adb.collection("logo_rejections").where("teamId", "==", "tB").get()).size;
  await rejects("an image rated LIKELY adult", () => teamLogos.uploadTeamLogo(adb, { uid: uids.B }, { leagueId: LEAGUE, teamId: "tB", image: small.toString("base64") }, { checkSafety: vision({ adult: "LIKELY" }) }), /can't use this image/);
  await rejects("a linked image rated VERY_LIKELY violence", () => teamLogos.importTeamLogo(adb, { uid: uids.B }, { leagueId: LEAGUE, teamId: "tB", url: "https://example.com/v.png" }, { fetchImpl: async () => new Response(small, { status: 200, headers: { "content-type": "image/webp" } }), checkSafety: vision({ violence: "VERY_LIKELY" }) }), /can't use this image/);
  await rejects("an image rated VERY_LIKELY racy", () => teamLogos.uploadTeamLogo(adb, { uid: uids.B }, { leagueId: LEAGUE, teamId: "tB", image: small.toString("base64") }, { checkSafety: vision({ racy: "VERY_LIKELY" }) }), /can't use this image/);
  check(await filesNow() === before, "a refused image leaves no file in the bucket");
  check((await leagueRef.collection("teams").doc("tB").get()).data().logo?.type === "preset", "a refused image does not change the team's logo");
  const rej = await adb.collection("logo_rejections").where("teamId", "==", "tB").where("source", "==", "upload").get();
  const r = rej.docs.map(d => d.data()).find(x => x.blocked?.includes("adult")) || {};
  check(await refusals() === 3 && r.uid === uids.B && r.blocked?.includes("adult") && /^[0-9a-f]{64}$/.test(r.sha256 || "")
    && !JSON.stringify(r).includes("http") && !Object.keys(r).some(k => /image|url|path/i.test(k)),
    "each refusal is logged with who, why and a hash, and no image or URL");
  await denied("a manager reads logo_rejections", () => getDocs(collection(db, "logo_rejections")));
  await allowed("an image rated LIKELY racy (limit is VERY_LIKELY)", () => teamLogos.uploadTeamLogo(adb, { uid: uids.B }, { leagueId: LEAGUE, teamId: "tB", image: small.toString("base64") }, { checkSafety: vision({ racy: "LIKELY", spoof: "VERY_LIKELY" }) }));
  await resetAttempts(uids.B);
  const down = (buf) => teamLogos.checkImageSafety(buf, { getToken: async () => "t", fetchImpl: async () => new Response("{}", { status: 503 }) });
  const errAnswer = (buf) => teamLogos.checkImageSafety(buf, { getToken: async () => "t", fetchImpl: async () => new Response(JSON.stringify({ responses: [{ error: { code: 7, message: "API not enabled" } }] }), { status: 200 }) });
  const noToken = (buf) => teamLogos.checkImageSafety(buf, { getToken: async () => { throw new Error("no credentials"); } });
  const hang = (buf) => teamLogos.checkImageSafety(buf, { getToken: async () => "t", timeoutMs: 200,
    fetchImpl: (url, init) => new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })))) });
  const logoBefore = (await leagueRef.collection("teams").doc("tB").get()).data().logo.path;
  const filesBefore = await filesNow();
  for (const [label, checker] of [["Vision answers HTTP 503", down], ["Vision answers with an error", errAnswer], ["no access token", noToken], ["Vision does not answer in time", hang]]) {
    await rejects(`fail closed: ${label}`, () => teamLogos.uploadTeamLogo(adb, { uid: uids.B }, { leagueId: LEAGUE, teamId: "tB", image: small.toString("base64") }, { checkSafety: checker }), /can't check images right now/);
  }
  check(await filesNow() === filesBefore && (await leagueRef.collection("teams").doc("tB").get()).data().logo.path === logoBefore, "when the check cannot run, nothing is stored and the logo is unchanged");

  console.log("\n3c. ATTEMPT LIMIT");
  await resetAttempts(uids.B);
  for (let i = 0; i < teamLogos.MAX_ATTEMPTS_PER_HOUR; i++) {
    await teamLogos.uploadTeamLogo(adb, { uid: uids.B }, { leagueId: LEAGUE, teamId: "tB", image: small.toString("base64") }, { checkSafety: vision({ adult: "VERY_LIKELY" }) }).catch(() => {});
  }
  const callsBefore = visionCalls;
  await rejects(`attempt ${teamLogos.MAX_ATTEMPTS_PER_HOUR + 1} in an hour`, () => teamLogos.uploadTeamLogo(adb, { uid: uids.B }, { leagueId: LEAGUE, teamId: "tB", image: small.toString("base64") }, { checkSafety: safe }), /Too many tries/);
  await rejects("a web link counts too", () => teamLogos.importTeamLogo(adb, { uid: uids.B }, { leagueId: LEAGUE, teamId: "tB", url: "https://example.com/x.png" }, { checkSafety: safe, fetchImpl: async () => new Response(small, { status: 200, headers: { "content-type": "image/webp" } }) }), /Too many tries/);
  check(visionCalls === callsBefore, "a refused attempt never reaches the safety check");
  await adb.doc(`logo_attempts/${uids.B}`).set({ times: Array(teamLogos.MAX_ATTEMPTS_PER_HOUR).fill(Date.now() - 2 * 3600 * 1000) });
  await allowed("attempts older than an hour do not count", () => teamLogos.uploadTeamLogo(adb, { uid: uids.B }, { leagueId: LEAGUE, teamId: "tB", image: small.toString("base64") }, { checkSafety: safe }));
  await resetAttempts(uids.B);

  console.log("\n4. IMPORT FROM A WEB LINK (functions/teamLogos.js)");
  const big = await png(1200, 800);
  const okFetch = async () => new Response(big, { status: 200, headers: { "content-type": "image/png", "content-length": String(big.length) } });
  const out = await teamLogos.importTeamLogo(adb, { uid: uids.B }, { leagueId: LEAGUE, teamId: "tB", url: "https://example.com/team.png" }, { fetchImpl: okFetch, checkSafety: safe });
  const saved = (await leagueRef.collection("teams").doc("tB").get()).data().logo;
  check(saved?.type === "image" && saved.source === "link" && saved.path === out.logo.path, "the imported logo is saved on the team");
  const [meta] = await bucket.file(saved.path).getMetadata();
  const [bytes] = await bucket.file(saved.path).download();
  const info = await sharp(bytes).metadata();
  check(meta.contentType === "image/webp" && info.width === 256 && info.height === 256 && bytes.length < 200 * 1024,
    `stored as our own 256×256 WebP (${bytes.length} bytes, from a ${big.length}-byte 1200×800 PNG)`);
  await rejects("a member imports for another team", () => teamLogos.importTeamLogo(adb, { uid: uids.B }, { leagueId: LEAGUE, teamId: "tA", url: "https://example.com/t.png" }, { fetchImpl: okFetch }), /Only the team's manager/);
  for (const bad of ["http://example.com/a.png", "https://localhost/a.png", "https://127.0.0.1/a.png", "https://169.254.169.254/latest", "https://10.1.2.3/a.png", "https://[::1]/a.png", "not a url"]) {
    await rejects(`link ${bad}`, () => teamLogos.assertPublicHttpsUrl(bad), /https|can't be used|full image link/);
  }
  const redirectToPrivate = async () => new Response(null, { status: 302, headers: { location: "https://127.0.0.1/x.png" } });
  await rejects("a redirect to a private address", () => teamLogos.importTeamLogo(adb, { uid: uids.B }, { leagueId: LEAGUE, teamId: "tB", url: "https://example.com/r" }, { fetchImpl: redirectToPrivate, checkSafety: safe }), /can't be used/);
  const huge = async () => new Response("x", { status: 200, headers: { "content-type": "image/png", "content-length": String(6 * 1024 * 1024) } });
  await rejects("an image over 5 MB", () => teamLogos.importTeamLogo(adb, { uid: uids.B }, { leagueId: LEAGUE, teamId: "tB", url: "https://example.com/big.png" }, { fetchImpl: huge, checkSafety: safe }), /over 5 MB/);
  const html = async () => new Response("<html>", { status: 200, headers: { "content-type": "text/html" } });
  await rejects("a web page instead of an image", () => teamLogos.importTeamLogo(adb, { uid: uids.B }, { leagueId: LEAGUE, teamId: "tB", url: "https://example.com/page" }, { fetchImpl: html, checkSafety: safe }), /isn't a PNG/);
  const fakePng = async () => new Response("not really a png", { status: 200, headers: { "content-type": "image/png" } });
  await rejects("bytes that are not an image", () => teamLogos.importTeamLogo(adb, { uid: uids.B }, { leagueId: LEAGUE, teamId: "tB", url: "https://example.com/fake.png" }, { fetchImpl: fakePng, checkSafety: safe }), /isn't an image/);

  console.log("\n4b. ONE-TIME RESCAN OF STORED LOGOS (rescanTeamLogos, issue #126)");
  // Logos stored before the check existed: written straight to the bucket, as the old browser upload did.
  const colour = (r, g, b) => sharp({ create: { width: 256, height: 256, channels: 3, background: { r, g, b } } }).webp().toBuffer();
  const [goodImg, badImg, oddImg] = await Promise.all([colour(10, 200, 10), colour(200, 10, 10), colour(10, 10, 200)]);
  const oldLogo = async (teamId, uid, buf) => {
    const path = `team-logos/${uid}/${LEAGUE}-${teamId}-old.webp`;
    if (buf) await bucket.file(path).save(buf, { contentType: "image/webp" });
    const logo = { type: "image", url: `http://127.0.0.1:9199/v0/b/${BUCKET}/o/${encodeURIComponent(path)}?alt=media&token=old`, path, source: "upload" };
    await leagueRef.collection("teams").doc(teamId).set({ teamName: teamId, ownerId: uid, players: [], logo });
    return path;
  };
  const goodPath = await oldLogo("tGood", uids.A, goodImg);
  const badPath = await oldLogo("tBad", uids.A, badImg);
  const oddPath = await oldLogo("tOdd", uids.A, oddImg);
  await oldLogo("tGone", uids.A, null); // the file is already gone
  const tBLogoBefore = (await leagueRef.collection("teams").doc("tB").get()).data().logo.path;
  let checkerDown = true;
  const rescanChecker = async (buf) => {
    if (buf.equals(oddImg) && checkerDown) throw new Error("Vision unavailable");
    return vision(buf.equals(badImg) ? { adult: "VERY_LIKELY" } : {})(buf);
  };
  const first = await teamLogos.rescanTeamLogos(adb, { checkSafety: rescanChecker });
  console.log("   first run:", JSON.stringify({ ...first, refusedTeams: first.refusedTeams.map(t => t.teamId) }));
  const logoOf = async (id) => (await leagueRef.collection("teams").doc(id).get()).data().logo;
  check(first.images === 5 && first.passed === 2 && first.refused === 1 && first.missingFile === 1 && first.unchecked === 1,
    "counts: 5 image logos → 2 passed, 1 refused, 1 missing file, 1 not checked");
  check(await logoOf("tBad") === null && !(await bucket.file(badPath).exists())[0], "a refused logo is reset to initials and its file deleted");
  check(first.refusedTeams.length === 1 && first.refusedTeams[0].teamId === "tBad" && first.refusedTeams[0].blocked.includes("adult"), "the summary names the refused team and why");
  const rescanLog = (await adb.collection("logo_rejections").where("source", "==", "rescan").get()).docs.map(d => d.data());
  check(rescanLog.length === 1 && rescanLog[0].teamId === "tBad" && rescanLog[0].uid === uids.A && !JSON.stringify(rescanLog[0]).includes("http"), "the refusal is logged (source rescan), with no image or URL");
  check((await logoOf("tGood"))?.path === goodPath && (await bucket.file(goodPath).exists())[0], "a logo that passes is left as it is");
  check((await logoOf("tB"))?.path === tBLogoBefore, "a logo saved through the new check passes again");
  check((await logoOf("tOdd"))?.path === oddPath && (await bucket.file(oddPath).exists())[0], "a logo whose check cannot run is left as it is");
  checkerDown = false;
  const second = await teamLogos.rescanTeamLogos(adb, { checkSafety: rescanChecker });
  check(second.refused === 0 && second.unchecked === 0 && second.passed === 3 && second.images === 4
    && (await adb.collection("logo_rejections").where("source", "==", "rescan").get()).size === 1,
    "a second run changes nothing and checks the one it missed");
  for (const id of ["tGood", "tBad", "tOdd", "tGone"]) await leagueRef.collection("teams").doc(id).delete();

  console.log("\n4c. REPORT A LOGO (reportTeamLogo, resolveLogoReport; issue #127)");
  await signInAs("M"); await signInAs("C"); await signInAs("B");
  await leagueRef.update({ members: [uids.A, uids.B, uids.M] }); // C is not a member
  const tRPath = await oldLogo("tR", uids.B, goodImg);
  await leagueRef.collection("teams").doc("tP").set({ teamName: "Preset", ownerId: uids.M, players: [], logo: { type: "preset", id: "zap", color: "red" } });
  const report = (key, teamId) => teamLogos.reportTeamLogo(adb, { uid: uids[key] }, { leagueId: LEAGUE, teamId }, { loadLeagueForMember });
  const reportDocs = async () => (await adb.collection("logo_reports").where("teamId", "==", "tR").get()).docs;
  const r1 = await report("A", "tR");
  let [rDoc] = await reportDocs();
  check(r1.alreadyReported === false && rDoc?.data().reportCount === 1 && rDoc.data().status === "open"
    && rDoc.data().logoPath === tRPath && rDoc.data().teamName === "tR" && rDoc.data().leagueName === "Logo League",
    "a member reports another team's logo → one open report with team, league and logo");
  const r2 = await report("A", "tR");
  check(r2.alreadyReported === true && (await reportDocs()).length === 1 && (await reportDocs())[0].data().reportCount === 1, "the same member again → still one report from that member");
  await report("M", "tR");
  check((await reportDocs())[0].data().reportCount === 2, "a second member → the same report, count 2");
  await rejects("the owner reports their own logo", () => report("B", "tR"), /your own logo/);
  await rejects("a built-in icon", () => report("A", "tP"), /no logo to report/);
  await rejects("a non-member reports", () => report("C", "tR"), /not a member/);
  await denied("a manager reads logo_reports", () => getDocs(collection(db, "logo_reports")));
  const reportId = (await reportDocs())[0].id;
  await rejects("an unknown action", () => teamLogos.resolveLogoReport(adb, { uid: uids.A }, { reportId, action: "delete" }), /reset or keep/);
  const kept = await teamLogos.resolveLogoReport(adb, { uid: uids.A }, { reportId, action: "keep" });
  check(kept.status === "kept" && (await reportDocs())[0].data().status === "kept" && (await logoOf("tR"))?.path === tRPath, "Keep closes the report and leaves the logo");
  await leagueRef.update({ members: [uids.A, uids.B, uids.M, uids.C] });
  await report("C", "tR");
  check((await reportDocs())[0].data().status === "open" && (await reportDocs())[0].data().reportCount === 3, "a new member's report opens a kept report again");
  const reset = await teamLogos.resolveLogoReport(adb, { uid: uids.A }, { reportId, action: "reset" });
  check(reset.logoChanged === true && (await logoOf("tR")) === null && (await reportDocs())[0].data().status === "reset", "Reset sets the logo to initials and closes the report");
  check(await waitFor(async () => !(await bucket.file(tRPath).exists())[0]), "the reset logo's file is deleted (trigger)");
  const tR2Path = await oldLogo("tR2", uids.B, oddImg);
  await report("A", "tR2");
  await leagueRef.collection("teams").doc("tR2").update({ logo: { type: "preset", id: "star", color: "gold" } });
  const stale = (await adb.collection("logo_reports").where("teamId", "==", "tR2").get()).docs[0];
  const staleRes = await teamLogos.resolveLogoReport(adb, { uid: uids.A }, { reportId: stale.id, action: "reset" });
  check(staleRes.logoChanged === false && (await logoOf("tR2"))?.type === "preset", "Reset after the team changed its logo leaves the new logo");
  check(await waitFor(async () => !(await bucket.file(tR2Path).exists())[0]), "(the replaced file was deleted by the trigger)");
  for (const id of ["tR", "tR2", "tP"]) await leagueRef.collection("teams").doc(id).delete();
  await signInAs("B");

  console.log("\n5. DELETING THE TEAM REMOVES ITS LOGO FILE");
  await leagueRef.collection("teams").doc("tB").delete();
  check(await waitFor(async () => !(await bucket.file(saved.path).exists())[0]), "the trigger deletes the logo of a deleted team");
} finally {
  await adb.recursiveDelete(leagueRef).catch(() => {});
  for (const c of ["logo_rejections", "logo_reports"]) {
    for (const d of (await adb.collection(c).where("leagueId", "==", LEAGUE).get()).docs) await d.ref.delete();
  }
  for (const uid of Object.values(uids)) await adb.doc(`logo_attempts/${uid}`).delete().catch(() => {});
  await bucket.deleteFiles({ prefix: "team-logos/" }).catch(() => {});
}

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll checks passed.");
process.exit(failures ? 1 : 0);
