/**
 * PWHL news for the Home screen (CEO, 2026-12-02, Home plan step 4).
 *
 * Every 30 minutes `newsSyncScheduled` reads a fixed list of RSS feeds and writes one doc per article to
 * `news_items/{id}`: title, link, source, date, image, and a small copy of the image in Storage (`thumbUrl`,
 * `news-thumbs/{id}.webp`). **No article text is stored** — the card links to the
 * publisher's page (new tab). Sources (checked 2026-12-02; both robots.txt files allow the feeds):
 *   - The IX Sports (formerly The Ice Garden), its PWHL category feed — PWHL only.
 *   - Daily Faceoff, its main feed — mostly NHL, so only articles that mention the PWHL are kept.
 * The official PWHL site has no RSS feed. Google News RSS is not used (its terms are unclear for app use).
 *
 * Safety: a link must be https on the source's own host; an image must be https on one of the source's image
 * hosts, else no image. Titles are plain text (tags stripped, entities decoded, 200 characters at most).
 * A feed that fails, or parses to no articles, changes nothing for that source (its old items stay).
 * Items older than MAX_AGE_DAYS are deleted, and at most MAX_ITEMS are kept.
 */
const crypto = require("node:crypto");
const { Timestamp } = require("firebase-admin/firestore");

const SOURCES = [
  {
    key: "ixsports", name: "The IX Sports",
    url: "https://www.theixsports.com/category/pwhl/feed/",
    linkHosts: ["www.theixsports.com", "theixsports.com"],
    imageHosts: ["www.theixsports.com", "theixsports.com"],
    pwhlOnly: false,
  },
  {
    key: "dailyfaceoff", name: "Daily Faceoff",
    url: "https://www.dailyfaceoff.com/feed",
    linkHosts: ["www.dailyfaceoff.com", "dailyfaceoff.com"],
    imageHosts: ["publish.dailyfaceoff.com", "www.dailyfaceoff.com", "dailyfaceoff.com"],
    pwhlOnly: true,
  },
];

const MAX_AGE_DAYS = 30;
const MAX_ITEMS = 60;
const FETCH_TIMEOUT_MS = 10000;
const MAX_FEED_BYTES = 3 * 1024 * 1024;
const USER_AGENT = "JailbreakFantasyHockey-News/1.0 (headlines and links only)";
// Small copy of each article picture (mobile speed plan A3, 2026-12-05). Daily Faceoff's feed gives only the full
// 2560 px photo (~470 KB, ~17 MB of phone memory to show) for an 80×56 row; Home showed 8 of them. 240×168 is 3× the
// row size. Made once per picture; a run makes at most MAX_THUMBS_PER_RUN, so the first run after a deploy fills
// the rest over the next runs. A failed copy is tried again next run; until then the app shows the original.
const THUMB_W = 240;
const THUMB_H = 168;
const MAX_THUMBS_PER_RUN = 20;
const THUMB_FETCH_TIMEOUT_MS = 8000;
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
// The league, or a team: nicknames that are unique alone, the rest only with their city (Frost, Fleet, Charge…).
const PWHL_RE = new RegExp([
  String.raw`\bPWHL\b`, String.raw`Professional Women'?s Hockey League`,
  String.raw`\b(?:Sceptres|Victoire|Goldeneyes|Vanguards)\b`,
  String.raw`\b(?:Boston Fleet|Minnesota Frost|New York Sirens|Ottawa Charge|Seattle Torrent|Hamilton Havoc)\b`,
].join("|"), "i");

const ENTITIES = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", ndash: "–", mdash: "—", hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“" };
function decode(s) {
  return String(s)
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);
}
const unCdata = (s) => String(s ?? "").replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, "$1");
const tag = (xml, name) => {
  const m = new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`, "i").exec(xml);
  return m ? unCdata(m[1]) : "";
};
/** Plain text: CDATA removed, tags stripped, entities decoded (twice: feeds often double-encode), spaces collapsed. */
const plain = (s) => decode(decode(unCdata(s).replace(/<[^>]+>/g, " "))).replace(/\s+/g, " ").trim();

function safeUrl(raw, hosts) {
  try {
    const u = new URL(decode(String(raw || "").trim()));
    return u.protocol === "https:" && hosts.includes(u.hostname.toLowerCase()) ? u.toString() : null;
  } catch (e) {
    return null;
  }
}

/** The article's picture: enclosure / media:content / media:thumbnail, else the first <img> in the body. */
function imageOf(itemXml, hosts) {
  const candidates = [];
  for (const m of itemXml.matchAll(/<(?:enclosure|media:content|media:thumbnail)\b[^>]*\burl="([^"]+)"[^>]*>/gi)) {
    if (!/type="(?!image)/i.test(m[0])) candidates.push(m[1]);
  }
  const body = tag(itemXml, "content:encoded") + tag(itemXml, "description");
  const img = /<img\b[^>]*\bsrc="([^"]+)"/i.exec(decode(body));
  if (img) candidates.push(img[1]);
  for (const c of candidates) {
    const ok = safeUrl(c, hosts);
    if (ok) return ok;
  }
  return null;
}

/**
 * Articles of one feed. @returns {Array<{id,title,url,source,sourceName,publishedAtMs,imageUrl}>}
 */
function parseFeed(xml, source) {
  const out = [];
  for (const m of String(xml).matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)) {
    const it = m[1];
    const title = plain(tag(it, "title")).slice(0, 200);
    const url = safeUrl(plain(tag(it, "link")), source.linkHosts);
    if (!title || !url) continue;
    if (source.pwhlOnly) {
      const cats = [...it.matchAll(/<category\b[^>]*>([\s\S]*?)<\/category>/gi)].map(c => plain(c[1])).join(" ");
      const text = `${title} ${cats} ${plain(tag(it, "description"))} ${plain(tag(it, "content:encoded"))}`;
      if (!PWHL_RE.test(text)) continue;
    }
    const publishedAtMs = Date.parse(plain(tag(it, "pubDate")) || plain(tag(it, "dc:date")));
    out.push({
      id: crypto.createHash("sha1").update(url).digest("hex").slice(0, 20),
      title, url, source: source.key, sourceName: source.name,
      publishedAtMs: Number.isFinite(publishedAtMs) ? publishedAtMs : null,
      imageUrl: imageOf(it, source.imageHosts),
    });
  }
  return out;
}

async function defaultFetchFeed(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { headers: { "User-Agent": USER_AGENT, Accept: "application/rss+xml, application/xml" }, signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    if (text.length > MAX_FEED_BYTES) throw new Error("feed too large");
    return text;
  } finally {
    clearTimeout(timer);
  }
}

/** Storage path of an article's small picture. */
const thumbPath = (id) => `news-thumbs/${id}.webp`;

/** Download URL with a token (as functions/teamLogos.js): works signed out, so the public Home can show it. */
function downloadUrl(bucketName, path, token) {
  const emulator = process.env.FIREBASE_STORAGE_EMULATOR_HOST;
  const origin = emulator ? `http://${emulator.replace(/^https?:\/\//, "")}` : "https://firebasestorage.googleapis.com";
  return `${origin}/v0/b/${bucketName}/o/${encodeURIComponent(path)}?alt=media&token=${token}`;
}

/**
 * Real picture copies: fetch the original (its host was checked by safeUrl; redirects refused so it cannot leave that
 * host), re-encode to a 240×168 WebP and save it in Storage. → { url, path }
 */
const defaultThumbs = {
  async make(id, imageUrl) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), THUMB_FETCH_TIMEOUT_MS);
    let bytes;
    try {
      const res = await fetch(imageUrl, { headers: { "User-Agent": USER_AGENT, Accept: "image/*" }, redirect: "error", signal: ctrl.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      if (Number(res.headers.get("content-length")) > MAX_IMAGE_BYTES) throw new Error("image too large");
      bytes = Buffer.from(await res.arrayBuffer());
      if (bytes.length > MAX_IMAGE_BYTES) throw new Error("image too large");
    } finally {
      clearTimeout(timer);
    }
    const sharp = require("sharp");
    const image = await sharp(bytes, { limitInputPixels: 50e6 }).rotate()
      .resize(THUMB_W, THUMB_H, { fit: "cover" }).webp({ quality: 72 }).toBuffer();
    const { getStorage } = require("firebase-admin/storage");
    const bucket = getStorage().bucket();
    const path = thumbPath(id);
    const token = crypto.randomUUID();
    await bucket.file(path).save(image, {
      contentType: "image/webp",
      metadata: { cacheControl: "public, max-age=31536000, immutable", metadata: { firebaseStorageDownloadTokens: token } },
    });
    return { url: downloadUrl(bucket.name, path, token), path };
  },
  async remove(path) {
    const { getStorage } = require("firebase-admin/storage");
    await getStorage().bucket().file(path).delete({ ignoreNotFound: true });
  },
};

/**
 * Reads every source and updates news_items. @returns {Promise<{added:number, updated:number, removed:number, errors:object}>}
 */
async function runNewsSync(db, { fetchFeed = defaultFetchFeed, sources = SOURCES, now = Date.now(), log = console.log, thumbs = defaultThumbs } = {}) {
  const coll = db.collection("news_items");
  const fetchedAt = Timestamp.fromMillis(now);
  let added = 0;
  let updated = 0;
  let thumbsMade = 0;
  let thumbsTried = 0;
  const thumbTriedIds = new Set(); // tried this run (made or failed): not tried again by the stored-articles pass
  const errors = {};

  for (const source of sources) {
    let items;
    try {
      items = parseFeed(await fetchFeed(source.url), source);
      if (items.length === 0) throw new Error("no articles parsed");
    } catch (err) {
      errors[source.key] = err.message;
      log(`[News] ${source.key}: ${err.message} (old items kept)`);
      await db.collection("news_sources").doc(source.key).set({ name: source.name, url: source.url, lastError: err.message, lastErrorAt: fetchedAt }, { merge: true });
      continue;
    }
    for (const item of items) {
      const ref = coll.doc(item.id);
      const snap = await ref.get();
      const old = snap.exists ? snap.data() : null;
      const doc = {
        title: item.title, url: item.url, source: item.source, sourceName: item.sourceName,
        imageUrl: item.imageUrl,
        publishedAt: Timestamp.fromMillis(item.publishedAtMs ?? (old ? old.publishedAt.toMillis() : now)),
      };
      // The small picture: kept while it was made from the same original; else made now (within this run's limit).
      // `thumbFrom` = the original it was made from. Left unset after a failure, so the next run tries again.
      let thumbChanged = false;
      if (!old || old.thumbFrom !== item.imageUrl) {
        if (!item.imageUrl) {
          Object.assign(doc, { thumbUrl: null, thumbPath: null, thumbFrom: null });
          thumbChanged = true;
        } else if (thumbsTried < MAX_THUMBS_PER_RUN) {
          thumbsTried++;
          thumbTriedIds.add(item.id);
          try {
            const t = await thumbs.make(item.id, item.imageUrl);
            Object.assign(doc, { thumbUrl: t.url, thumbPath: t.path, thumbFrom: item.imageUrl });
            thumbChanged = true;
            thumbsMade++;
          } catch (err) {
            log(`[News] ${item.id}: no small picture (${err.message}); the original shows until a later run makes one`);
          }
        }
        if (thumbChanged && old?.thumbPath && old.thumbPath !== doc.thumbPath) {
          await thumbs.remove(old.thumbPath).catch(() => {});
        }
      }
      if (!old) {
        await ref.set({ ...doc, fetchedAt });
        added++;
      } else if (thumbChanged || old.title !== doc.title || old.imageUrl !== doc.imageUrl || old.publishedAt?.toMillis() !== doc.publishedAt.toMillis()) {
        await ref.update(doc);
        updated++;
      }
    }
    await db.collection("news_sources").doc(source.key).set({ name: source.name, url: source.url, lastOkAt: fetchedAt, lastCount: items.length, lastError: null }, { merge: true });
  }

  // Prune: too old, or beyond the newest MAX_ITEMS.
  const cutoff = Timestamp.fromMillis(now - MAX_AGE_DAYS * 86400000);
  const all = await coll.orderBy("publishedAt", "desc").get();
  const doomed = all.docs.filter((d, i) => i >= MAX_ITEMS || d.data().publishedAt.toMillis() < cutoff.toMillis());
  await Promise.all(doomed.map(async (d) => {
    const path = d.data().thumbPath;
    if (path) await thumbs.remove(path).catch(() => {});
    await d.ref.delete();
  }));

  // Kept articles that left their feed still need a small picture (2026-12-05: after the first deploy, 4 older Daily
  // Faceoff articles on Home kept their 2560 px photo, because only articles in the current feed were handled).
  // Newest first, within the same per-run limit.
  const doomedIds = new Set(doomed.map(d => d.id));
  for (const d of all.docs) {
    if (thumbsTried >= MAX_THUMBS_PER_RUN) break;
    if (doomedIds.has(d.id) || thumbTriedIds.has(d.id)) continue;
    const item = d.data();
    if (!item.imageUrl || item.thumbFrom === item.imageUrl) continue;
    thumbsTried++;
    try {
      const t = await thumbs.make(d.id, item.imageUrl);
      await d.ref.update({ thumbUrl: t.url, thumbPath: t.path, thumbFrom: item.imageUrl });
      if (item.thumbPath && item.thumbPath !== t.path) await thumbs.remove(item.thumbPath).catch(() => {});
      thumbsMade++;
    } catch (err) {
      log(`[News] ${d.id}: no small picture (${err.message}); the original shows until a later run makes one`);
    }
  }

  log(`[News] +${added} new, ${updated} updated, ${doomed.length} removed, ${thumbsMade} small pictures${Object.keys(errors).length ? `, errors: ${JSON.stringify(errors)}` : ""}`);
  return { added, updated, removed: doomed.length, thumbsMade, errors };
}

module.exports = { SOURCES, MAX_ITEMS, MAX_AGE_DAYS, MAX_THUMBS_PER_RUN, parseFeed, runNewsSync };
