/**
 * test-news.js
 *
 * Home's PWHL news (functions/news.js) with saved feeds (test-fixtures/news/, article text removed) and a stubbed
 * fetch — no network. Checks: both sources parse, Daily Faceoff keeps only PWHL articles, links and images stay on
 * the sources' own https hosts, titles are plain text, a second run changes nothing, a failing or empty feed keeps
 * the old items, old and surplus items are pruned, and the rules (public read; news_sources admin only). Small
 * pictures (thumbUrl): made once per picture, tried again after a failure, deleted with a pruned item — through a
 * stand-in for the picture step (no download, no Storage).
 * Writes only to the emulator and removes what it wrote.
 *
 *   firebase emulators:exec --only firestore,auth "npx tsx test-news.js"
 */
import fs from "node:fs";
import { createRequire } from "module";
import { requireEmulator } from "./test-support.js";

requireEmulator("test-news.js");
process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || "pwhl-fantasy-mobile-26";
const PROJECT = process.env.GCLOUD_PROJECT;

const require = createRequire(import.meta.url);
const fnRequire = createRequire(new URL("./functions/index.js", import.meta.url));
const { initializeApp } = fnRequire("firebase-admin/app");
const { getFirestore, Timestamp } = fnRequire("firebase-admin/firestore");
const db = getFirestore(initializeApp({ projectId: PROJECT }, "test-news"));
const { runNewsSync, parseFeed, SOURCES, MAX_ITEMS } = require("./functions/news.js");

let failures = 0;
const check = (ok, label) => { console.log(`${ok ? "✅" : "❌"} ${label}`); if (!ok) failures++; };

const FEEDS = {
  [SOURCES[0].url]: fs.readFileSync("test-fixtures/news/ixsports-pwhl.xml", "utf8"),
  [SOURCES[1].url]: fs.readFileSync("test-fixtures/news/dailyfaceoff.xml", "utf8"),
};
const fromFixtures = async (url) => FEEDS[url];
const NOW = Date.parse("2026-12-02T20:00:00Z");
const quiet = () => {};

// Stand-in for news.js's picture step: records calls instead of downloading and saving.
const thumbCalls = { made: [], removed: [], failFor: null };
const thumbs = {
  async make(id, imageUrl) {
    if (thumbCalls.failFor === id) throw new Error("HTTP 404");
    thumbCalls.made.push(imageUrl);
    return { url: `https://example.test/news-thumbs/${id}.webp`, path: `news-thumbs/${id}.webp` };
  },
  async remove(path) { thumbCalls.removed.push(path); },
};

const wipe = async () => {
  for (const c of ["news_items", "news_sources"]) {
    const snap = await db.collection(c).get();
    await Promise.all(snap.docs.map(d => d.ref.delete()));
  }
};
const items = async () => (await db.collection("news_items").get()).docs.map(d => ({ id: d.id, ...d.data() }));

try {
  await wipe();

  // 1. First run
  const r1 = await runNewsSync(db, { fetchFeed: fromFixtures, now: NOW, log: quiet, thumbs });
  let all = await items();
  const ix = all.filter(i => i.source === "ixsports");
  const df = all.filter(i => i.source === "dailyfaceoff");
  check(r1.added === 10 && ix.length === 6 && df.length === 4, `10 articles: 6 IX Sports, 4 Daily Faceoff (got ${ix.length} / ${df.length})`);
  check(!df.some(i => /Bruins|Avalanche|Stars|Canadiens|Lightning|Swayman/.test(i.title)), "Daily Faceoff NHL articles are dropped");
  check(all.every(i => i.imageUrl && /^https:\/\//.test(i.imageUrl)), "every article has an https image");
  check(all.every(i => { const h = new URL(i.url).hostname; return h.endsWith("theixsports.com") || h.endsWith("dailyfaceoff.com"); }), "links stay on the sources' hosts");
  check(all.every(i => !/[<>]|&#?\w+;/.test(i.title)), "titles are plain text (no tags or entities)");
  check(all.every(i => i.publishedAt instanceof Timestamp && i.title && i.sourceName && !("description" in i) && !("content" in i)), "only title, link, source, date and image are stored");
  const src = (await db.collection("news_sources").doc("dailyfaceoff").get()).data();
  check(src.lastCount === 4 && src.lastError === null, "source status recorded");
  check(all.every(i => i.thumbUrl === `https://example.test/news-thumbs/${i.id}.webp` && i.thumbPath === `news-thumbs/${i.id}.webp` && i.thumbFrom === i.imageUrl),
    "every article gets a small picture, made from its own image");
  check(thumbCalls.made.length === 10, `one small picture per article (${thumbCalls.made.length})`);

  // 2. Same feeds again: nothing changes
  const r2 = await runNewsSync(db, { fetchFeed: fromFixtures, now: NOW, log: quiet, thumbs });
  check(r2.added === 0 && r2.updated === 0 && r2.removed === 0, "second run changes nothing");
  check(thumbCalls.made.length === 10, "second run makes no small picture again");

  // 2b. A picture that changed and fails to copy: tried again next run, the old copy kept meanwhile
  const someone = all[0];
  await db.collection("news_items").doc(someone.id).update({ thumbFrom: "https://www.theixsports.com/older.jpg" });
  thumbCalls.failFor = someone.id;
  await runNewsSync(db, { fetchFeed: fromFixtures, now: NOW, log: quiet, thumbs });
  let one = (await db.collection("news_items").doc(someone.id).get()).data();
  check(one.thumbFrom === "https://www.theixsports.com/older.jpg" && one.thumbUrl === someone.thumbUrl, "a failed copy changes nothing (the app keeps the old picture)");
  thumbCalls.failFor = null;
  await runNewsSync(db, { fetchFeed: fromFixtures, now: NOW, log: quiet, thumbs });
  one = (await db.collection("news_items").doc(someone.id).get()).data();
  check(one.thumbFrom === someone.imageUrl && thumbCalls.made.length === 11, "the next run makes it");

  // 2c. A kept article that is no longer in its feed still gets a small picture
  await db.collection("news_items").doc("off-feed").set({
    title: "Older PWHL story", url: "https://www.theixsports.com/older-story", source: "ixsports", sourceName: "The IX Sports",
    imageUrl: "https://www.theixsports.com/older.jpg", publishedAt: Timestamp.fromMillis(NOW - 3600000), fetchedAt: Timestamp.fromMillis(NOW),
  });
  const madeBefore = thumbCalls.made.length;
  await runNewsSync(db, { fetchFeed: fromFixtures, now: NOW, log: quiet, thumbs });
  const off = (await db.collection("news_items").doc("off-feed").get()).data();
  check(off.thumbFrom === off.imageUrl && off.thumbUrl === "https://example.test/news-thumbs/off-feed.webp" && thumbCalls.made.length === madeBefore + 1,
    "an article no longer in its feed gets its small picture too (and only it)");
  await db.collection("news_items").doc("off-feed").delete();

  // 3. A failing feed and an empty feed keep the old items
  const r3 = await runNewsSync(db, {
    fetchFeed: async (url) => { if (url === SOURCES[0].url) throw new Error("HTTP 503"); return "<rss><channel></channel></rss>"; },
    now: NOW, log: quiet, thumbs,
  });
  all = await items();
  check(all.length === 10 && r3.errors.ixsports === "HTTP 503" && r3.errors.dailyfaceoff === "no articles parsed", "failed and empty feeds keep the old items");
  const ixStatus = (await db.collection("news_sources").doc("ixsports").get()).data();
  check(ixStatus.lastError === "HTTP 503", "the failure is recorded on news_sources");

  // 4. Unsafe items
  const evil = `<rss><channel>
    <item><title>http link PWHL</title><link>http://www.theixsports.com/a</link></item>
    <item><title>other host PWHL</title><link>https://evil.example.com/a</link></item>
    <item><title>script link PWHL</title><link>javascript:alert(1)</link></item>
    <item><title><![CDATA[<b>Bold</b> &amp;amp; PWHL &#8217;s news]]></title><link>https://www.theixsports.com/ok</link>
      <enclosure url="https://evil.example.com/x.jpg" type="image/jpeg"/><pubDate>Wed, 02 Dec 2026 10:00:00 +0000</pubDate></item>
  </channel></rss>`;
  const parsed = parseFeed(evil, SOURCES[0]);
  check(parsed.length === 1 && parsed[0].url === "https://www.theixsports.com/ok", "http, other-host and javascript: links are skipped");
  check(parsed[0].title === "Bold & PWHL ’s news", `title cleaned ("${parsed[0].title}")`);
  check(parsed[0].imageUrl === null, "an image on another host is dropped");

  // 5. Pruning: older than 30 days, and beyond the newest MAX_ITEMS
  const batch = db.batch();
  for (let i = 0; i < MAX_ITEMS + 5; i++) {
    batch.set(db.collection("news_items").doc(`filler-${i}`), {
      title: `Filler ${i}`, url: `https://www.theixsports.com/f${i}`, source: "ixsports", sourceName: "The IX Sports", imageUrl: null,
      publishedAt: Timestamp.fromMillis(NOW - (i + 1) * 3600000), fetchedAt: Timestamp.fromMillis(NOW),
    });
  }
  batch.set(db.collection("news_items").doc("ancient"), {
    title: "Old", url: "https://www.theixsports.com/old", source: "ixsports", sourceName: "The IX Sports", imageUrl: null,
    thumbPath: "news-thumbs/ancient.webp",
    publishedAt: Timestamp.fromMillis(NOW - 40 * 86400000), fetchedAt: Timestamp.fromMillis(NOW),
  });
  await batch.commit();
  await runNewsSync(db, { fetchFeed: fromFixtures, now: NOW, log: quiet, thumbs });
  all = await items();
  check(all.length === MAX_ITEMS, `at most ${MAX_ITEMS} items kept (${all.length})`);
  check(!all.some(i => i.id === "ancient"), "an item older than 30 days is removed");
  check(thumbCalls.removed.includes("news-thumbs/ancient.webp"), "a removed item's small picture is deleted");

  // 6. Rules, through the emulator's REST API as real users
  const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  const fsHost = process.env.FIRESTORE_EMULATOR_HOST;
  const signUp = await fetch(`http://${authHost}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: `news_rules_${Date.now()}@example.com`, password: "TempPassword123!", returnSecureToken: true }),
  }).then(r => r.json());
  const base = `http://${fsHost}/v1/projects/${PROJECT}/databases/(default)/documents`;
  const req = (path, opts = {}, token = signUp.idToken) => fetch(`${base}/${path}`, { ...opts, headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
  const someId = all[0].id;
  check((await req(`news_items/${someId}`, {}, null)).status === 200, "signed out: can read one article (public Home; lists are checked in test-public-home.js)");
  check((await req(`news_items/${someId}`)).status === 200, "signed in: can read news");
  check((await req("news_items/hack", { method: "PATCH", body: JSON.stringify({ fields: { title: { stringValue: "x" } } }) })).status === 403, "signed in: cannot write news");
  check((await req("news_sources/ixsports")).status === 403, "not admin: cannot read news_sources");
} catch (err) {
  console.error(err);
  failures++;
} finally {
  await wipe();
}

console.log(failures ? `\n${failures} failed` : "\nAll passed");
process.exit(failures ? 1 : 0);
