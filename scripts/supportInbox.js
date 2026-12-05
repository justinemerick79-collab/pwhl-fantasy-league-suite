/**
 * Read-only view of the customer-support inbox and the suggestions board, for the customer-support agent and the
 * /triage-support skill. Writes nothing. Prints user ids, never emails (the email is in the Admin console).
 *
 *   Emulator:   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 npx tsx scripts/supportInbox.js
 *   Production: npx tsx scripts/supportInbox.js --prod     (needs Application Default Credentials:
 *                                                           `gcloud auth application-default login`)
 *
 * Options: --json (machine-readable), --resolved (the last 20 resolved requests too).
 */
import { createRequire } from "module";

const require = createRequire(new URL("../functions/index.js", import.meta.url));
const { initializeApp } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");
const { findSimilar } = require("./suggestionMatch.js") /* functions/suggestionMatch.js, resolved from functions/ */;

const args = new Set(process.argv.slice(2));
if (!process.env.FIRESTORE_EMULATOR_HOST && !args.has("--prod")) {
  console.error("Set FIRESTORE_EMULATOR_HOST for the emulator, or pass --prod to read production (read-only).");
  process.exit(1);
}

const db = getFirestore(initializeApp({ projectId: "pwhl-fantasy-mobile-26" }, "support-inbox"));
const toIso = (ts) => (ts?.toDate ? ts.toDate().toISOString() : null);
const ageHours = (ts) => (ts?.toMillis ? Math.round((Date.now() - ts.toMillis()) / 36e5) : null);

const open = (await db.collection("support_requests").where("status", "==", "open").limit(200).get()).docs
  .map(d => ({ id: d.id, ...d.data() }))
  .sort((a, b) => (a.createdAt?.toMillis?.() ?? 0) - (b.createdAt?.toMillis?.() ?? 0))
  .map(r => ({ id: r.id, category: r.category, ageHours: ageHours(r.createdAt), createdAt: toIso(r.createdAt), uid: r.uid, page: r.page, leagueId: r.leagueId, message: r.message }));

const resolved = args.has("--resolved")
  ? (await db.collection("support_requests").orderBy("resolvedAt", "desc").limit(20).get()).docs
    .map(d => ({ id: d.id, category: d.get("category"), resolvedAt: toIso(d.get("resolvedAt")), message: d.get("message"), reply: d.get("reply") || null }))
  : [];

const ideas = (await db.collection("suggestions").where("status", "not-in", ["merged", "removed"]).limit(500).get()).docs
  .map(d => ({ id: d.id, ...d.data() }));
const top = [...ideas].sort((a, b) => (b.voteCount || 0) - (a.voteCount || 0)).slice(0, 25)
  .map(s => ({ id: s.id, votes: s.voteCount || 0, status: s.status, title: s.title, merged: (s.mergedFrom || []).length }));
const pairs = [];
for (const s of ideas) {
  for (const m of findSimilar(s, ideas.filter(o => o.id > s.id), { min: 0.5, limit: 3 })) {
    pairs.push({ a: s.id, aTitle: s.title, b: m.id, bTitle: ideas.find(o => o.id === m.id).title, score: m.score });
  }
}

const report = { generatedAt: new Date().toISOString(), openRequests: open, resolvedRecent: resolved, topIdeas: top, likelyDuplicates: pairs };
if (args.has("--json")) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(`Open support requests: ${open.length}`);
  for (const r of open) console.log(`- [${r.category}] ${r.ageHours ?? "?"} h old · ${r.id} · page ${r.page || "-"} · league ${r.leagueId || "-"}\n    ${r.message.replace(/\n/g, " ").slice(0, 300)}`);
  if (resolved.length) {
    console.log(`\nRecently resolved: ${resolved.length}`);
    for (const r of resolved) console.log(`- [${r.category}] ${r.resolvedAt} · ${r.message.slice(0, 120)}${r.reply ? `\n    reply: ${r.reply.slice(0, 160)}` : ""}`);
  }
  console.log(`\nTop ideas (${ideas.length} on the board):`);
  for (const s of top) console.log(`- ${String(s.votes).padStart(3)} votes · ${s.status} · ${s.title}${s.merged ? ` (+${s.merged} merged)` : ""} · ${s.id}`);
  console.log(`\nLikely duplicates: ${pairs.length}`);
  for (const p of pairs) console.log(`- ${p.score} · "${p.aTitle}" (${p.a}) ≈ "${p.bTitle}" (${p.b})`);
}
process.exit(0);
