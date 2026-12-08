// Small copies of the PWHL team logos (C3, 2026-12-08).
//
// The feed's team_logo_url files are 44–126 KB PNGs (about 860 KB for the 12 teams); the app shows them at 16–56 px.
// After each sync writes pwhl_teams, this keeps one 160×160 WebP per distinct logo URL at
// pwhl-team-logos/<sha1 of the URL>.webp and stores on the team doc:
//   logo_small_url   download URL with a token (works signed out: the public Home schedule shows logos)
//   logo_small_from  the team_logo_url it was made from; a new URL in the feed makes a new copy
// A failure leaves the fields as they were; the app falls back to team_logo_url (src/services/pwhlTeamLogo.js).
const crypto = require("crypto");

const SIZE = 160; // 56 px × 3 (phone screens) rounded up
const LOGO_HOSTS = ["assets.leaguestat.com"];
const FETCH_TIMEOUT_MS = 8000;
const MAX_BYTES = 5 * 1024 * 1024;

const pathFor = (url) => `pwhl-team-logos/${crypto.createHash("sha1").update(url).digest("hex")}.webp`;

/** The feed URL when it is https on the logo host, else null. */
function logoSource(raw) {
  try {
    const u = new URL(String(raw || "").trim());
    return u.protocol === "https:" && LOGO_HOSTS.includes(u.hostname.toLowerCase()) ? u.toString() : null;
  } catch (e) {
    return null;
  }
}

function downloadUrl(bucketName, path, token) {
  const emulator = process.env.FIREBASE_STORAGE_EMULATOR_HOST;
  const origin = emulator ? `http://${emulator.replace(/^https?:\/\//, "")}` : "https://firebasestorage.googleapis.com";
  return `${origin}/v0/b/${bucketName}/o/${encodeURIComponent(path)}?alt=media&token=${token}`;
}

/** Real copies: fetch (no redirects), resize into a transparent 160×160 square, WebP, save. → url */
const defaultMaker = {
  async make(sourceUrl) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
    let bytes;
    try {
      const res = await fetch(sourceUrl, { headers: { Accept: "image/*" }, redirect: "error", signal: ctrl.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      bytes = Buffer.from(await res.arrayBuffer());
      if (bytes.length > MAX_BYTES) throw new Error("image too large");
    } finally {
      clearTimeout(timer);
    }
    const sharp = require("sharp");
    const image = await sharp(bytes, { limitInputPixels: 50e6 })
      .resize(SIZE, SIZE, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 }, withoutEnlargement: false })
      .webp({ quality: 82 }).toBuffer();
    const { getStorage } = require("firebase-admin/storage");
    const bucket = getStorage().bucket();
    const path = pathFor(sourceUrl);
    const token = crypto.randomUUID();
    await bucket.file(path).save(image, {
      contentType: "image/webp",
      metadata: { cacheControl: "public, max-age=31536000, immutable", metadata: { firebaseStorageDownloadTokens: token } },
    });
    return downloadUrl(bucket.name, path, token);
  },
};

/**
 * Makes the missing small copies for a season's teams. Never throws: a logo that fails is logged and tried next sync.
 * @param {FirebaseFirestore.Firestore} db
 * @param {string} seasonId
 * @param {Array<object>} teams  the feed rows just written to pwhl_teams/<season>_<id>
 * @returns {Promise<{made:number, reused:number, kept:number, failed:number}>}
 */
async function refreshTeamLogos(db, seasonId, teams, { maker = defaultMaker, log = console.log } = {}) {
  const out = { made: 0, reused: 0, kept: 0, failed: 0 };
  // In the emulator without the Storage emulator, the copy would go to (or wait on) the real bucket.
  if (maker === defaultMaker && process.env.FIRESTORE_EMULATOR_HOST && !process.env.FIREBASE_STORAGE_EMULATOR_HOST) {
    log("  team logos: skipped (no Storage emulator)");
    return out;
  }
  const rows = teams.filter(t => t.id);
  if (rows.length === 0) return out;
  const refs = rows.map(t => db.collection("pwhl_teams").doc(`${seasonId}_${t.id}`));
  const snaps = await db.getAll(...refs);
  const byUrl = new Map(); // one copy per URL in this run (teams of other seasons share logos)
  for (let i = 0; i < rows.length; i++) {
    const src = logoSource(rows[i].team_logo_url);
    if (!src) continue;
    const cur = snaps[i].exists ? snaps[i].data() : {};
    if (cur.logo_small_from === src && cur.logo_small_url) { out.kept++; continue; }
    let url = byUrl.get(src);
    if (url) {
      out.reused++;
    } else {
      // Another season's team doc may already have a copy of the same file.
      const other = await db.collection("pwhl_teams").where("logo_small_from", "==", src).limit(1).get();
      url = other.empty ? null : other.docs[0].data().logo_small_url;
      if (url) {
        out.reused++;
      } else {
        try {
          url = await maker.make(src);
          out.made++;
        } catch (e) {
          out.failed++;
          log(`  team logo ${rows[i].id} failed: ${e.message}`);
          continue;
        }
      }
      byUrl.set(src, url);
    }
    await refs[i].set({ logo_small_url: url, logo_small_from: src }, { merge: true });
  }
  if (out.made || out.reused || out.failed) {
    log(`  team logos: ${out.made} made, ${out.reused} reused, ${out.kept} unchanged, ${out.failed} failed`);
  }
  return out;
}

module.exports = { refreshTeamLogos, logoSource, pathFor, SIZE };
