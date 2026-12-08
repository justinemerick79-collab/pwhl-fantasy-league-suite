/**
 * Small PWHL team logo copies (functions/pwhlTeamLogos.js, C3) against the Firestore and Storage emulators.
 *
 *   firebase emulators:exec --only firestore,auth,storage "npx tsx test-pwhl-team-logos.js"
 *
 * Covers: a real copy (stubbed fetch of a made-up PNG → 160×160 WebP in Storage, URL on the team doc); a second run
 * changes nothing; another season's team with the same logo reuses the copy; a new feed URL makes a new copy; a failed
 * copy leaves the fields as they were; a logo off the feed's host is ignored; no Storage emulator → skipped; the
 * browser helper prefers the copy. No network.
 */
import { createRequire } from "node:module";
import { requireEmulator } from "./test-support.js";
import { pwhlTeamLogo } from "./src/services/pwhlTeamLogo.js";

requireEmulator("test-pwhl-team-logos.js");
if (!process.env.FIREBASE_STORAGE_EMULATOR_HOST) {
  console.error("❌ FIREBASE_STORAGE_EMULATOR_HOST not set. Run with the storage emulator (see the header).");
  process.exit(1);
}

const fnRequire = createRequire(new URL("./functions/package.json", import.meta.url));
const { initializeApp } = fnRequire("firebase-admin/app");
const { getFirestore } = fnRequire("firebase-admin/firestore");
const { getStorage } = fnRequire("firebase-admin/storage");
const sharp = fnRequire("sharp");
const { refreshTeamLogos, pathFor } = fnRequire("./pwhlTeamLogos.js");
initializeApp({ projectId: "pwhl-fantasy-mobile-26", storageBucket: "pwhl-fantasy-mobile-26.firebasestorage.app" });
const db = getFirestore();
const bucket = getStorage().bucket();

let failures = 0;
const check = (ok, msg) => { console.log(`${ok ? "✅" : "❌"} ${msg}`); if (!ok) failures++; };
const quiet = () => {};

const S1 = "c3test1", S2 = "c3test2";
const URL_A = "https://assets.leaguestat.com/pwhl/logos/c3-a.png";
const URL_B = "https://assets.leaguestat.com/pwhl/logos/c3-b.png";
const png = await sharp({ create: { width: 400, height: 200, channels: 4, background: { r: 200, g: 20, b: 20, alpha: 1 } } }).png().toBuffer();

// Stubbed fetch: the made-up PNG for the feed's logo host, a 404 for "missing", else the real fetch (Storage emulator).
const realFetch = globalThis.fetch;
const fetched = [];
globalThis.fetch = async (url, opts) => {
  const u = String(url);
  if (u.startsWith("https://assets.leaguestat.com/")) {
    fetched.push(u);
    if (u.includes("missing")) return new Response("no", { status: 404 });
    return new Response(png, { status: 200, headers: { "content-type": "image/png" } });
  }
  return realFetch(url, opts);
};

const teamRef = (s, id) => db.collection("pwhl_teams").doc(`${s}_${id}`);
const write = async (s, rows) => { for (const t of rows) await teamRef(s, t.id).set({ ...t, season_id: s }, { merge: true }); };
const cleanup = async () => {
  for (const s of [S1, S2]) for (const id of ["1", "2", "3", "4"]) await teamRef(s, id).delete();
  for (const u of [URL_A, URL_B]) await bucket.file(pathFor(u)).delete({ ignoreNotFound: true });
};

try {
  await cleanup();

  // 1. Real copy.
  const rows1 = [
    { id: "1", code: "AAA", team_logo_url: URL_A },
    { id: "2", code: "BBB", team_logo_url: URL_A }, // same file: one copy
    { id: "3", code: "CCC", team_logo_url: "https://example.com/logo.png" }, // not the feed's host
  ];
  await write(S1, rows1);
  const r1 = await refreshTeamLogos(db, S1, rows1, { log: quiet });
  check(r1.made === 1 && r1.reused === 1 && r1.failed === 0, `first run: 1 made, 1 reused (got ${JSON.stringify(r1)})`);
  const t1 = (await teamRef(S1, "1").get()).data();
  check(t1.logo_small_from === URL_A && /^http:\/\/.+\/v0\/b\/.+token=/.test(t1.logo_small_url || ""), "team doc has the copy's URL and its source");
  check((await teamRef(S1, "2").get()).data().logo_small_url === t1.logo_small_url, "two teams with one file share one copy");
  check(!(await teamRef(S1, "3").get()).data().logo_small_url, "a logo off the feed's host gets no copy");
  check(t1.team_logo_url === URL_A, "the feed's own URL is kept");
  const [bytes] = await bucket.file(pathFor(URL_A)).download();
  const meta = await sharp(bytes).metadata();
  check(meta.format === "webp" && meta.width === 160 && meta.height === 160 && meta.hasAlpha, `stored file is a 160×160 WebP with transparency (${meta.format} ${meta.width}×${meta.height})`);
  check(bytes.length < png.length, `copy is smaller than the original (${bytes.length} < ${png.length} bytes)`);
  const viaUrl = await realFetch(t1.logo_small_url);
  check(viaUrl.ok && (await viaUrl.arrayBuffer()).byteLength === bytes.length, "the download URL serves the copy without sign-in");

  // 2. Second run: nothing to do.
  fetched.length = 0;
  const r2 = await refreshTeamLogos(db, S1, rows1, { log: quiet });
  check(r2.made === 0 && r2.reused === 0 && r2.kept === 2 && fetched.length === 0, `second run changes nothing (got ${JSON.stringify(r2)})`);

  // 3. Another season, same logo: reuses the copy, no fetch.
  const rows2 = [{ id: "1", code: "AAA", team_logo_url: URL_A }];
  await write(S2, rows2);
  const r3 = await refreshTeamLogos(db, S2, rows2, { log: quiet });
  check(r3.made === 0 && r3.reused === 1 && fetched.length === 0, `another season reuses the copy (got ${JSON.stringify(r3)})`);

  // 4. The feed changes a team's logo: new copy.
  const rows1b = [{ id: "1", code: "AAA", team_logo_url: URL_B }];
  await write(S1, rows1b);
  const r4 = await refreshTeamLogos(db, S1, rows1b, { log: quiet });
  const t1b = (await teamRef(S1, "1").get()).data();
  check(r4.made === 1 && t1b.logo_small_from === URL_B && t1b.logo_small_url !== t1.logo_small_url, "a new feed URL makes a new copy");

  // 5. A failed copy keeps what was there.
  const missing = "https://assets.leaguestat.com/pwhl/logos/missing.png";
  const rows1c = [{ id: "1", code: "AAA", team_logo_url: missing }];
  await write(S1, rows1c);
  const logs = [];
  const r5 = await refreshTeamLogos(db, S1, rows1c, { log: (m) => logs.push(m) });
  const t1c = (await teamRef(S1, "1").get()).data();
  check(r5.failed === 1 && t1c.logo_small_from === URL_B && t1c.logo_small_url === t1b.logo_small_url, "a failed copy leaves the fields as they were");
  check(logs.some(m => m.includes("failed")), "the failure is logged");
  check(pwhlTeamLogo(t1c) === t1b.logo_small_url, "browser helper: the stored copy wins");
  check(pwhlTeamLogo({ team_logo_url: URL_A }) === URL_A && pwhlTeamLogo(null) === "", "browser helper: falls back to the feed's URL, else ''");

  // 6. No Storage emulator → skipped (the copy would go to the real bucket).
  const saved = process.env.FIREBASE_STORAGE_EMULATOR_HOST;
  delete process.env.FIREBASE_STORAGE_EMULATOR_HOST;
  fetched.length = 0;
  const r6 = await refreshTeamLogos(db, S1, [{ id: "4", code: "DDD", team_logo_url: URL_A }], { log: quiet });
  process.env.FIREBASE_STORAGE_EMULATOR_HOST = saved;
  check(r6.made === 0 && r6.reused === 0 && fetched.length === 0, "no Storage emulator: skipped");
} catch (e) {
  failures++;
  console.error("❌ threw:", e);
} finally {
  await cleanup().catch(() => {});
}

console.log(failures ? `\n❌ ${failures} check(s) failed` : "\n✅ all checks passed");
process.exit(failures ? 1 : 0);
