/**
 * Team logos (CEO, 2026-12-01). One field on the team doc:
 *
 *   logo: null                                        → initials (the default)
 *   logo: { type: "preset", id, color }               → a built-in icon (src/components/ui/teamLogoPresets.js)
 *   logo: { type: "image", url, path, source }        → a 256×256 image in Cloud Storage
 *
 * Every image lives in our bucket under team-logos/{uid}/…, never on another site:
 *  - Uploads: the browser crops and resizes to 256×256 WebP before upload (src/services/teamLogo.js); storage.rules
 *    refuse anything over MAX_STORED_BYTES or not an image, and only into the uploader's own folder.
 *  - Web links: importTeamLogo (below) fetches the image on the server, with an https-only, size- and time-limited,
 *    private-network-blocking fetch, re-encodes it the same way and stores our copy. A hot-linked URL could
 *    change, vanish, be huge, or tell another site who is looking at the league.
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

/**
 * Callable: import a logo from a web link. Stores our own resized copy and sets team.logo.
 * @param {{ leagueId: string, teamId: string, url: string }} data
 */
async function importTeamLogo(db, auth, data, { isAdmin, fetchImpl } = {}) {
  const teamRef = await loadEditableTeam(db, auth, data.leagueId, data.teamId, isAdmin || (async () => false));
  const image = await toLogoWebp(await fetchRemoteImage(data.url, fetchImpl));
  const path = logoPath(auth.uid, data.leagueId, data.teamId);
  const bucket = getStorage().bucket();
  const token = crypto.randomUUID();
  await bucket.file(path).save(image, {
    contentType: "image/webp",
    metadata: { cacheControl: "public, max-age=31536000, immutable", metadata: { firebaseStorageDownloadTokens: token } },
  });
  const logo = { type: "image", url: downloadUrl(bucket.name, path, token), path, source: "link" };
  await teamRef.update({ logo });
  return { logo };
}

/** Trigger body: delete the previous logo file when a team's image changes or the team is deleted. */
async function deleteReplacedLogo(before, after) {
  const oldPath = before?.logo?.type === "image" ? before.logo.path : null;
  const newPath = after?.logo?.type === "image" ? after.logo.path : null;
  if (!oldPath || oldPath === newPath || !String(oldPath).startsWith("team-logos/")) return false;
  await getStorage().bucket().file(oldPath).delete({ ignoreNotFound: true });
  return true;
}

module.exports = { importTeamLogo, deleteReplacedLogo, isPrivateAddress, assertPublicHttpsUrl, MAX_STORED_BYTES, LOGO_PX };
