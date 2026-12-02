/**
 * Team logos end to end against the emulators (functions/teamLogos.js, storage.rules, firestore.rules).
 *
 *   firebase emulators:exec --only functions,firestore,auth,storage "npx tsx test-team-logos.js"
 *
 * Covers: team name / logo rules as real signed-in users; Storage upload limits (own folder, size, type);
 * an uploaded logo saved on the team; the trigger deleting the replaced file; importing a logo from a web link
 * (stubbed fetch) and the link guard (https only, no private addresses, size, type, redirects).
 */
import { createRequire } from "node:module";
import { connectAuthEmulator, createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut } from "firebase/auth";
import { connectFirestoreEmulator, doc, updateDoc } from "firebase/firestore";
import { connectStorageEmulator, ref, uploadBytes, getDownloadURL } from "firebase/storage";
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
const BUCKET = "pwhl-fantasy-mobile-26.firebasestorage.app";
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

  console.log("\n1. TEAM NAME AND BUILT-IN LOGO (firestore.rules)");
  await signInAs("B");
  await allowed("owner renames own team", () => updateDoc(teamB, { teamName: "Team Bravo" }));
  await denied("owner sets a 31-character name", () => updateDoc(teamB, { teamName: "x".repeat(31) }));
  await denied("owner sets a blank name", () => updateDoc(teamB, { teamName: "   " }));
  await allowed("owner picks a built-in icon", () => updateDoc(teamB, { logo: { type: "preset", id: "flame", color: "red" } }));
  await denied("owner adds extra fields to a preset", () => updateDoc(teamB, { logo: { type: "preset", id: "flame", color: "red", x: 1 } }));
  await denied("owner points the logo at another site", () => updateDoc(teamB, { logo: { type: "image", url: "https://evil.example/x.png", path: `team-logos/${uids.B}/x.webp`, source: "upload" } }));
  await denied("member changes another team's logo", () => updateDoc(teamA, { logo: { type: "preset", id: "zap", color: "ink" } }));
  await allowed("owner removes the logo", () => updateDoc(teamB, { logo: null }));

  console.log("\n2. UPLOADS (storage.rules)");
  const small = await webp();
  check(small.length < 200 * 1024, `a 256×256 WebP is small (${small.length} bytes)`);
  const ownPath = `team-logos/${uids.B}/${LEAGUE}-tB-1.webp`;
  await allowed("upload a WebP to own folder", () => uploadBytes(ref(storage, ownPath), small, { contentType: "image/webp" }));
  await denied("upload into another user's folder", () => uploadBytes(ref(storage, `team-logos/${uids.A}/${LEAGUE}-tB-2.webp`), small, { contentType: "image/webp" }));
  await denied("upload a 300 KB file", () => uploadBytes(ref(storage, `team-logos/${uids.B}/${LEAGUE}-tB-3.webp`), new Uint8Array(300 * 1024), { contentType: "image/webp" }));
  await denied("upload a non-image", () => uploadBytes(ref(storage, `team-logos/${uids.B}/${LEAGUE}-tB-4.webp`), new Uint8Array(100), { contentType: "text/html" }));
  await denied("upload outside team-logos/", () => uploadBytes(ref(storage, `other/${uids.B}.webp`), small, { contentType: "image/webp" }));
  await denied("overwrite an existing logo file", () => uploadBytes(ref(storage, ownPath), small, { contentType: "image/webp" }));

  console.log("\n3. SAVE AN UPLOADED LOGO, THEN REPLACE IT");
  const url = await getDownloadURL(ref(storage, ownPath));
  await allowed("owner saves the uploaded logo", () => updateDoc(teamB, { logo: { type: "image", url, path: ownPath, source: "upload" } }));
  await denied("owner saves someone else's file path", () => updateDoc(teamB, { logo: { type: "image", url, path: `team-logos/${uids.A}/a.webp`, source: "upload" } }));
  check((await bucket.file(ownPath).exists())[0], "the uploaded file is in the bucket");
  await allowed("owner switches to a built-in icon", () => updateDoc(teamB, { logo: { type: "preset", id: "star", color: "gold" } }));
  check(await waitFor(async () => !(await bucket.file(ownPath).exists())[0]), "the trigger deletes the replaced file");

  console.log("\n4. IMPORT FROM A WEB LINK (functions/teamLogos.js)");
  const big = await png(1200, 800);
  const okFetch = async () => new Response(big, { status: 200, headers: { "content-type": "image/png", "content-length": String(big.length) } });
  const out = await teamLogos.importTeamLogo(adb, { uid: uids.B }, { leagueId: LEAGUE, teamId: "tB", url: "https://example.com/team.png" }, { fetchImpl: okFetch });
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
  await rejects("a redirect to a private address", () => teamLogos.importTeamLogo(adb, { uid: uids.B }, { leagueId: LEAGUE, teamId: "tB", url: "https://example.com/r" }, { fetchImpl: redirectToPrivate }), /can't be used/);
  const huge = async () => new Response("x", { status: 200, headers: { "content-type": "image/png", "content-length": String(6 * 1024 * 1024) } });
  await rejects("an image over 5 MB", () => teamLogos.importTeamLogo(adb, { uid: uids.B }, { leagueId: LEAGUE, teamId: "tB", url: "https://example.com/big.png" }, { fetchImpl: huge }), /over 5 MB/);
  const html = async () => new Response("<html>", { status: 200, headers: { "content-type": "text/html" } });
  await rejects("a web page instead of an image", () => teamLogos.importTeamLogo(adb, { uid: uids.B }, { leagueId: LEAGUE, teamId: "tB", url: "https://example.com/page" }, { fetchImpl: html }), /isn't a PNG/);
  const fakePng = async () => new Response("not really a png", { status: 200, headers: { "content-type": "image/png" } });
  await rejects("bytes that are not an image", () => teamLogos.importTeamLogo(adb, { uid: uids.B }, { leagueId: LEAGUE, teamId: "tB", url: "https://example.com/fake.png" }, { fetchImpl: fakePng }), /isn't an image/);

  console.log("\n5. DELETING THE TEAM REMOVES ITS LOGO FILE");
  await leagueRef.collection("teams").doc("tB").delete();
  check(await waitFor(async () => !(await bucket.file(saved.path).exists())[0]), "the trigger deletes the logo of a deleted team");
} finally {
  await adb.recursiveDelete(leagueRef).catch(() => {});
  await bucket.deleteFiles({ prefix: "team-logos/" }).catch(() => {});
}

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll checks passed.");
process.exit(failures ? 1 : 0);
