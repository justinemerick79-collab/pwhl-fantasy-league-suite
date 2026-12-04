/**
 * Team logos (CEO, 2026-12-01). One field on the team doc:
 *
 *   logo: null                                        → initials (the default)
 *   logo: { type: "preset", id, color }               → a built-in icon (src/components/ui/teamLogoPresets.js)
 *   logo: { type: "image", url, path, source }        → a 256×256 image in Cloud Storage
 *
 * Every image lives in our bucket under team-logos/{uid}/…, never on another site, and only the server writes it
 * (PRD "Team logo safety checks", CEO 2026-12-04). storage.rules allow no browser write; firestore.rules let the
 * browser set only null or a preset.
 *  - Uploads: the browser crops and resizes to 256×256 (src/services/teamLogo.js) and sends the bytes to
 *    uploadTeamLogo (below).
 *  - Web links: importTeamLogo (below) fetches the image on the server, with an https-only, size- and time-limited,
 *    private-network-blocking fetch. A hot-linked URL could change, vanish, be huge, or tell another site who is
 *    looking at the league.
 * Both then run the same steps (saveCheckedLogo): re-encode to 256×256 WebP → safety check (Cloud Vision
 * SafeSearch, checkImageSafety) → store → set team.logo. A refused image is never stored; only a log entry without
 * the image is written (logo_rejections). If the check cannot run, the image is refused (fail closed).
 * Each user gets MAX_ATTEMPTS_PER_HOUR tries (uploads and links together), counted before the check runs.
 * When a team's image changes or the team is deleted (including a league delete), onTeamLogoChanged removes the old
 * file, so the bucket holds one image per team.
 */
const dns = require("node:dns").promises;
const net = require("node:net");
const crypto = require("node:crypto");
const { HttpsError } = require("firebase-functions/v2/https");
const { getStorage } = require("firebase-admin/storage");

const LOGO_PX = 256;
const MAX_STORED_BYTES = 200 * 1024; // keep in step with storage.rules
const MAX_REMOTE_BYTES = 5 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 8000;
const MAX_REDIRECTS = 3;
const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif", "image/avif"];
const MAX_UPLOAD_BYTES = 512 * 1024; // what uploadTeamLogo accepts from the browser (it sends ≤ 200 KB)
const MAX_ATTEMPTS_PER_HOUR = 10;
const SAFETY_TIMEOUT_MS = 5000;
const VISION_URL = "https://vision.googleapis.com/v1/images:annotate";
const LIKELIHOOD = ["UNKNOWN", "VERY_UNLIKELY", "UNLIKELY", "POSSIBLE", "LIKELY", "VERY_LIKELY"];
// Refuse when a category is at or above this likelihood. "racy" only at VERY_LIKELY: it also flags swimsuit and
// athletic photos (PRD decision 2, recommended; CEO to confirm in issue #128). "spoof" (memes) is not checked.
const BLOCK_AT = { adult: "LIKELY", violence: "LIKELY", medical: "LIKELY", racy: "VERY_LIKELY" };
const REFUSED_MESSAGE = "We can't use this image. Choose a different one.";

const fail = (code, message) => new HttpsError(code, message);

/** True for loopback, private, link-local, CGNAT, unspecified and other non-public addresses. */
function isPrivateAddress(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224
      || (a === 100 && b >= 64 && b <= 127)
      || (a === 169 && b === 254)
      || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168)
      || (a === 198 && (b === 18 || b === 19));
  }
  const v6 = ip.toLowerCase();
  if (v6.startsWith("::ffff:")) return isPrivateAddress(v6.slice(7));
  return v6 === "::" || v6 === "::1" || v6.startsWith("fc") || v6.startsWith("fd") || v6.startsWith("fe8")
    || v6.startsWith("fe9") || v6.startsWith("fea") || v6.startsWith("feb") || v6.startsWith("ff");
}

/** Throws unless the URL is https on a public host. */
async function assertPublicHttpsUrl(raw) {
  let url;
  try { url = new URL(String(raw || "").trim()); } catch { throw fail("invalid-argument", "Enter a full image link (https://…)."); }
  if (url.protocol !== "https:") throw fail("invalid-argument", "Use an https:// link.");
  if (url.username || url.password) throw fail("invalid-argument", "Use a plain image link.");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (!host || host === "localhost" || host.endsWith(".internal") || host.endsWith(".local")) {
    throw fail("invalid-argument", "That link can't be used.");
  }
  const addrs = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true }).catch(() => []);
  if (addrs.length === 0) throw fail("invalid-argument", "That link's site can't be found.");
  if (addrs.some(a => isPrivateAddress(a.address))) throw fail("invalid-argument", "That link can't be used.");
  return url;
}

/** Fetch an image from a public https URL: redirects re-checked, size- and time-limited. Returns a Buffer. */
async function fetchRemoteImage(raw, fetchImpl = fetch) {
  let url = await assertPublicHttpsUrl(raw);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    for (let hop = 0; ; hop++) {
      const res = await fetchImpl(url, { redirect: "manual", signal: controller.signal, headers: { accept: IMAGE_TYPES.join(",") } });
      if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
        if (hop >= MAX_REDIRECTS) throw fail("invalid-argument", "That link redirects too many times.");
        url = await assertPublicHttpsUrl(new URL(res.headers.get("location"), url).toString());
        continue;
      }
      if (!res.ok) throw fail("invalid-argument", `That link didn't return an image (HTTP ${res.status}).`);
      const type = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
      if (!IMAGE_TYPES.includes(type)) throw fail("invalid-argument", "That link isn't a PNG, JPEG, WebP, GIF or AVIF image.");
      if (Number(res.headers.get("content-length")) > MAX_REMOTE_BYTES) throw fail("invalid-argument", "That image is over 5 MB.");

      const chunks = [];
      let total = 0;
      for await (const chunk of res.body) {
        total += chunk.length;
        if (total > MAX_REMOTE_BYTES) throw fail("invalid-argument", "That image is over 5 MB.");
        chunks.push(Buffer.from(chunk));
      }
      return Buffer.concat(chunks);
    }
  } catch (err) {
    if (err instanceof HttpsError) throw err;
    if (err.name === "AbortError") throw fail("deadline-exceeded", "That link took too long to load.");
    throw fail("invalid-argument", "Couldn't load that link.");
  } finally {
    clearTimeout(timer);
  }
}

/** Any image → 256×256 WebP (centre crop), under MAX_STORED_BYTES. */
async function toLogoWebp(input) {
  const sharp = require("sharp"); // loaded only when a link is imported (keeps cold starts of other functions fast)
  let out;
  try {
    for (const quality of [82, 70, 55]) {
      out = await sharp(input, { limitInputPixels: 40e6, animated: false })
        .rotate()
        .resize(LOGO_PX, LOGO_PX, { fit: "cover", position: "attention" })
        .webp({ quality })
        .toBuffer();
      if (out.length <= MAX_STORED_BYTES) return out;
    }
  } catch {
    throw fail("invalid-argument", "That file isn't an image we can read.");
  }
  throw fail("invalid-argument", "That image can't be made small enough.");
}

/** The team, if the caller may change its logo: its owner, the league's commissioner, or an admin. */
async function loadEditableTeam(db, auth, leagueId, teamId, isAdmin) {
  if (!leagueId || !teamId) throw fail("invalid-argument", "League and team are required.");
  const leagueSnap = await db.collection("fantasy_leagues").doc(String(leagueId)).get();
  if (!leagueSnap.exists) throw fail("not-found", "League not found.");
  const teamRef = leagueSnap.ref.collection("teams").doc(String(teamId));
  const teamSnap = await teamRef.get();
  if (!teamSnap.exists) throw fail("not-found", "Team not found.");
  const league = leagueSnap.data();
  const commissioner = league.commissionerId || league.ownerId;
  if (teamSnap.data().ownerId !== auth.uid && commissioner !== auth.uid && !(await isAdmin(auth))) {
    throw fail("permission-denied", "Only the team's manager or the commissioner can change its logo.");
  }
  return teamRef;
}

/**
 * The Firebase download URL for a file saved with a download token — the same form the browser SDK's getDownloadURL
 * returns, and the form firestore.rules accept for a team logo. The emulator serves its own host.
 */
function downloadUrl(bucketName, path, token) {
  const emulator = process.env.FIREBASE_STORAGE_EMULATOR_HOST;
  const origin = emulator ? `http://${emulator.replace(/^https?:\/\//, "")}` : "https://firebasestorage.googleapis.com";
  return `${origin}/v0/b/${bucketName}/o/${encodeURIComponent(path)}?alt=media&token=${token}`;
}

/** Storage path for a new logo file. The uid folder is what storage.rules check for browser uploads. */
function logoPath(uid, leagueId, teamId) {
  return `team-logos/${uid}/${leagueId}-${teamId}-${Date.now()}-${crypto.randomBytes(4).toString("hex")}.webp`;
}

/** An access token for Google APIs, from the Functions service account (no key in code). */
async function defaultAccessToken() {
  const { applicationDefault } = require("firebase-admin/app");
  const { access_token: token } = await applicationDefault().getAccessToken();
  return token;
}

/**
 * Cloud Vision SafeSearch on one image. Returns { ok, blocked: [category…], ratings: { adult, violence, … } }.
 * Throws HttpsError "unavailable" when the check cannot run (network, auth, API error, timeout): callers must then
 * refuse the image, never save it.
 */
async function checkImageSafety(image, { fetchImpl = fetch, getToken = defaultAccessToken, timeoutMs = SAFETY_TIMEOUT_MS } = {}) {
  const unavailable = (why) => {
    console.error(`[Team logos] Safety check failed: ${why}`);
    return fail("unavailable", "We can't check images right now. Try again later.");
  };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let annotation;
  try {
    const token = await getToken();
    const res = await fetchImpl(VISION_URL, {
      method: "POST",
      signal: controller.signal,
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ requests: [{ image: { content: Buffer.from(image).toString("base64") }, features: [{ type: "SAFE_SEARCH_DETECTION" }] }] }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = await res.json();
    const first = body?.responses?.[0];
    if (first?.error) throw new Error(`Vision error ${first.error.code}: ${first.error.message}`);
    annotation = first?.safeSearchAnnotation;
    if (!annotation) throw new Error("no safeSearchAnnotation in the answer");
  } catch (err) {
    throw unavailable(err.name === "AbortError" ? `timed out after ${timeoutMs} ms` : err.message);
  } finally {
    clearTimeout(timer);
  }
  const ratings = {};
  const blocked = [];
  for (const [category, limit] of Object.entries(BLOCK_AT)) {
    const rating = annotation[category] || "UNKNOWN";
    ratings[category] = rating;
    if (LIKELIHOOD.indexOf(rating) >= LIKELIHOOD.indexOf(limit)) blocked.push(category);
  }
  return { ok: blocked.length === 0, blocked, ratings };
}

/** The checker the callables use. The Functions emulator has no Vision access, so there it passes with a warning. */
async function defaultSafetyCheck(image) {
  if (process.env.FUNCTIONS_EMULATOR === "true") {
    console.warn("[Team logos] Emulator: image safety check skipped.");
    return { ok: true, blocked: [], ratings: {}, skipped: true };
  }
  return checkImageSafety(image);
}

/** Counts one logo attempt for the user; throws resource-exhausted past MAX_ATTEMPTS_PER_HOUR in the last hour. */
async function countAttempt(db, uid, now = Date.now()) {
  const ref = db.collection("logo_attempts").doc(uid);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const recent = (snap.exists ? snap.data().times || [] : []).filter(t => t > now - 3600 * 1000);
    if (recent.length >= MAX_ATTEMPTS_PER_HOUR) throw fail("resource-exhausted", "Too many tries. Try again later.");
    tx.set(ref, { times: [...recent, now] });
  });
}

/**
 * Re-encode → safety check → store → set team.logo. A refused image is not stored; a log entry without the image or
 * any URL is written to logo_rejections.
 */
async function saveCheckedLogo(db, auth, teamRef, { leagueId, teamId, source, input, checkSafety }) {
  const image = await toLogoWebp(input);
  const verdict = await (checkSafety || defaultSafetyCheck)(image);
  if (!verdict.ok) {
    await db.collection("logo_rejections").add({
      uid: auth.uid, leagueId: String(leagueId), teamId: String(teamId), source,
      blocked: verdict.blocked, ratings: verdict.ratings,
      sha256: crypto.createHash("sha256").update(image).digest("hex"),
      createdAt: new Date(),
    });
    throw fail("invalid-argument", REFUSED_MESSAGE);
  }
  const path = logoPath(auth.uid, leagueId, teamId);
  const bucket = getStorage().bucket();
  const token = crypto.randomUUID();
  await bucket.file(path).save(image, {
    contentType: "image/webp",
    metadata: { cacheControl: "public, max-age=31536000, immutable", metadata: { firebaseStorageDownloadTokens: token } },
  });
  const logo = { type: "image", url: downloadUrl(bucket.name, path, token), path, source };
  await teamRef.update({ logo });
  return { logo };
}

/**
 * Callable: import a logo from a web link. Stores our own checked, resized copy and sets team.logo.
 * @param {{ leagueId: string, teamId: string, url: string }} data
 */
async function importTeamLogo(db, auth, data, { isAdmin, fetchImpl, checkSafety } = {}) {
  const teamRef = await loadEditableTeam(db, auth, data.leagueId, data.teamId, isAdmin || (async () => false));
  await countAttempt(db, auth.uid);
  const input = await fetchRemoteImage(data.url, fetchImpl);
  return saveCheckedLogo(db, auth, teamRef, { leagueId: data.leagueId, teamId: data.teamId, source: "link", input, checkSafety });
}

/**
 * Callable: an image the browser prepared (src/services/teamLogo.js#prepareLogoImage), as base64. The server never
 * stores these bytes as sent: it re-encodes, checks, then stores its own copy and sets team.logo.
 * @param {{ leagueId: string, teamId: string, image: string }} data
 */
async function uploadTeamLogo(db, auth, data, { isAdmin, checkSafety } = {}) {
  const teamRef = await loadEditableTeam(db, auth, data.leagueId, data.teamId, isAdmin || (async () => false));
  const raw = typeof data.image === "string" ? data.image.replace(/^data:[^,]*,/, "") : "";
  if (!raw || raw.length > Math.ceil(MAX_UPLOAD_BYTES / 3) * 4 + 4) throw fail("invalid-argument", "Choose a smaller image.");
  const input = Buffer.from(raw, "base64");
  if (input.length === 0) throw fail("invalid-argument", "Choose an image.");
  await countAttempt(db, auth.uid);
  return saveCheckedLogo(db, auth, teamRef, { leagueId: data.leagueId, teamId: data.teamId, source: "upload", input, checkSafety });
}

/**
 * Admin: run the image safety check once over every team's stored image logo (issue #126). Logos saved before the
 * check existed (2026-12-04) never had one. A refused logo is reset to initials, its file is deleted, and a
 * logo_rejections doc (source "rescan") is written. A logo whose check cannot run is left as it is and counted as
 * "unchecked", so a second run picks it up; a logo that changed while it was checked is left alone. Running it twice
 * changes nothing the second time. Returns counts and the refused teams.
 */
async function rescanTeamLogos(db, { checkSafety } = {}) {
  const check = checkSafety || defaultSafetyCheck;
  const bucket = getStorage().bucket();
  const summary = { teams: 0, images: 0, passed: 0, refused: 0, missingFile: 0, unchecked: 0, refusedTeams: [] };
  // Every team; the beta has fewer than 100. Only fantasy_leagues/{id}/teams (the legacy leagues/ tree is not used).
  const snap = await db.collectionGroup("teams").get();
  for (const teamDoc of snap.docs) {
    const leagueRef = teamDoc.ref.parent.parent;
    if (!leagueRef || leagueRef.parent.id !== "fantasy_leagues") continue;
    summary.teams++;
    const logo = teamDoc.data().logo;
    if (logo?.type !== "image" || !String(logo.path || "").startsWith("team-logos/")) continue;
    summary.images++;
    const where = `${leagueRef.id}/${teamDoc.id}`;

    const [exists] = await bucket.file(logo.path).exists();
    if (!exists) {
      summary.missingFile++;
      console.warn(`[Team logos] Rescan: ${where} points at a missing file (${logo.path}); left as it is.`);
      continue;
    }
    const [image] = await bucket.file(logo.path).download();
    let verdict;
    try {
      verdict = await check(image);
    } catch (err) {
      summary.unchecked++;
      console.error(`[Team logos] Rescan: ${where} could not be checked: ${err.message}`);
      continue;
    }
    if (verdict.ok) { summary.passed++; continue; }

    // Reset only if the team still shows this file; a new logo saved meanwhile went through the check already.
    const reset = await db.runTransaction(async (tx) => {
      const now = await tx.get(teamDoc.ref);
      if (!now.exists || now.data().logo?.path !== logo.path) return false;
      tx.update(teamDoc.ref, { logo: null });
      return true;
    });
    if (!reset) { summary.passed++; continue; }
    await db.collection("logo_rejections").add({
      uid: logo.path.split("/")[1] || null, leagueId: leagueRef.id, teamId: teamDoc.id, source: "rescan",
      blocked: verdict.blocked, ratings: verdict.ratings,
      sha256: crypto.createHash("sha256").update(image).digest("hex"),
      createdAt: new Date(),
    });
    // onTeamLogoChanged deletes it too; deleting here keeps the result certain even if the trigger is late.
    await bucket.file(logo.path).delete({ ignoreNotFound: true });
    summary.refused++;
    summary.refusedTeams.push({ leagueId: leagueRef.id, teamId: teamDoc.id, blocked: verdict.blocked });
    console.warn(`[Team logos] Rescan: ${where} refused (${verdict.blocked.join(", ")}); reset to initials.`);
  }
  console.log(`[Team logos] Rescan: ${JSON.stringify({ ...summary, refusedTeams: summary.refusedTeams.length })}`);
  return summary;
}

/** One report doc per logo file: the same logo reported by many members is one entry with a count. */
function logoReportId(leagueId, teamId, path) {
  return `${leagueId}_${teamId}_${crypto.createHash("sha1").update(String(path)).digest("hex").slice(0, 12)}`;
}

/**
 * Callable: a league member reports another team's image logo (issue #127; Apple App Review 1.2). Writes or adds to
 * logo_reports/{id} (admin read only). A member counts once per logo; a repeat returns { alreadyReported: true }.
 * A new report on a logo an admin kept opens it again.
 * @param {{ leagueId: string, teamId: string }} data
 */
async function reportTeamLogo(db, auth, data, { loadLeagueForMember }) {
  const { ref: leagueRef, league } = await loadLeagueForMember(db, auth, data.leagueId);
  if (!data.teamId) throw fail("invalid-argument", "Team is required.");
  const teamSnap = await leagueRef.collection("teams").doc(String(data.teamId)).get();
  if (!teamSnap.exists) throw fail("not-found", "Team not found.");
  const team = teamSnap.data();
  if (team.ownerId === auth.uid) throw fail("failed-precondition", "You can't report your own logo.");
  const logo = team.logo;
  if (logo?.type !== "image" || !logo.path) throw fail("failed-precondition", "This team has no logo to report.");

  const reportRef = db.collection("logo_reports").doc(logoReportId(leagueRef.id, teamSnap.id, logo.path));
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(reportRef);
    const reporters = snap.exists ? snap.data().reporters || [] : [];
    if (reporters.includes(auth.uid)) return { alreadyReported: true };
    const now = new Date();
    tx.set(reportRef, {
      leagueId: leagueRef.id, leagueName: league.name || "", teamId: teamSnap.id, teamName: team.teamName || "",
      ownerId: team.ownerId || null, logoUrl: logo.url || "", logoPath: logo.path,
      reporters: [...reporters, auth.uid], reportCount: reporters.length + 1,
      firstReportedAt: snap.exists ? snap.data().firstReportedAt : now, lastReportedAt: now,
      status: "open",
    });
    return { alreadyReported: false };
  });
}

/**
 * Admin: close a logo report. action "reset" sets the team's logo to initials (only if it still shows the reported
 * file; onTeamLogoChanged then deletes the file); "keep" leaves it. Returns { status, logoChanged }.
 * @param {{ reportId: string, action: "reset" | "keep" }} data
 */
async function resolveLogoReport(db, auth, data) {
  if (!["reset", "keep"].includes(data.action)) throw fail("invalid-argument", "Choose reset or keep.");
  if (!data.reportId) throw fail("invalid-argument", "Report is required.");
  const reportRef = db.collection("logo_reports").doc(String(data.reportId));
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(reportRef);
    if (!snap.exists) throw fail("not-found", "Report not found.");
    const report = snap.data();
    const teamRef = db.collection("fantasy_leagues").doc(report.leagueId).collection("teams").doc(report.teamId);
    const teamSnap = await tx.get(teamRef);
    const stillShown = teamSnap.exists && teamSnap.data().logo?.path === report.logoPath;
    let logoChanged = false;
    if (data.action === "reset" && stillShown) {
      tx.update(teamRef, { logo: null });
      logoChanged = true;
    }
    const status = data.action === "reset" ? "reset" : "kept";
    tx.update(reportRef, { status, resolvedBy: auth.uid, resolvedAt: new Date(), logoStillShown: stillShown });
    return { status, logoChanged };
  });
}

/** Trigger body: delete the previous logo file when a team's image changes or the team is deleted. */
async function deleteReplacedLogo(before, after) {
  const oldPath = before?.logo?.type === "image" ? before.logo.path : null;
  const newPath = after?.logo?.type === "image" ? after.logo.path : null;
  if (!oldPath || oldPath === newPath || !String(oldPath).startsWith("team-logos/")) return false;
  await getStorage().bucket().file(oldPath).delete({ ignoreNotFound: true });
  return true;
}

module.exports = {
  importTeamLogo, uploadTeamLogo, rescanTeamLogos, reportTeamLogo, resolveLogoReport, deleteReplacedLogo, checkImageSafety, isPrivateAddress, assertPublicHttpsUrl,
  MAX_STORED_BYTES, LOGO_PX, MAX_ATTEMPTS_PER_HOUR, BLOCK_AT,
};
