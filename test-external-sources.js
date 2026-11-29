/**
 * test-external-sources.js
 *
 * Outside-league data (functions/external): the page parsers on saved pages, the sync's sanity
 * guard, and player matching. No network — the pages are in test-fixtures/external/.
 * Emulator only (the sync part writes); removes what it wrote.
 *
 *   firebase emulators:exec --only functions,firestore,auth "npx tsx test-external-sources.js"
 */
import { createRequire } from "module";
import fs from "fs";
import { requireEmulator } from "./test-support.js";

requireEmulator("test-external-sources.js");
process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || "pwhl-fantasy-mobile-26";
const require = createRequire(import.meta.url);
const P = require("./functions/external/parsers.js");
const { runExternalSync } = require("./functions/external/sync.js");
const { linkPlayers } = require("./functions/external/match.js");
const { isNameMatch, normName } = require("./functions/external/names.js");
const fnRequire = createRequire(new URL("./functions/index.js", import.meta.url));
const { initializeApp } = fnRequire("firebase-admin/app");
const { getFirestore } = fnRequire("firebase-admin/firestore");
const db = getFirestore(initializeApp({ projectId: "pwhl-fantasy-mobile-26" }, "test-external-sources"));

let failures = 0;
const check = (ok, label) => { console.log(`${ok ? "✅" : "❌"} ${label}`); if (!ok) failures++; };
const page = (f) => fs.readFileSync(new URL(`./test-fixtures/external/${f}`, import.meta.url), "utf8");

const chi = P.parseChiSkaters(page("chi-natplayer26.html"), "2025-26");
const chiG = P.parseChiGoalies(page("chi-natgoalie26.html"), "2025-26");
const oly = P.parseOlympedia(page("olympedia-2026.html"), "2025-26", "2026");
const sdhl = P.parseSwehockeyTeams(page("swehockey-sdhl-2025-26.html"), "2025-26");

function part1() {
  console.log("\nPART 1 — parsers");
  const e = chi.find(r => r.name === "Laila Edwards");
  check(chi.length > 1000 && e && e.team === "Wisconsin" && e.gp === 28 && e.g === 12 && e.a === 33 && e.sog === 87 && e.position === "D", `College Hockey Inc.: ${chi.length} skaters; Edwards 28 GP 12-33-45, 87 shots, D`);
  check(e && e.sourcePlayerId === "2680" && e.blocks === 25 && e.plusMinus === 27, "career id, blocks and plus/minus come through");
  const g = chiG.filter(r => r.gp >= 10);
  check(chiG.length > 100 && g.every(r => r.position === "G" && r.shotsAgainst === r.saves + r.ga), `College Hockey Inc. goalies: ${chiG.length} rows, shots against = saves + goals against`);
  const m = oly.find(r => r.name === "Abbey Murphy");
  check(m && m.gp === 7 && m.g === 2 && m.a === 5 && m.sog === 18 && m.plusMinus === 8 && m.team === "USA", "Olympedia: Murphy 7 GP 2-5, 18 shots, +8, USA");
  const f = oly.find(r => r.name === "Aerin Frankel");
  check(f && f.position === "G" && f.saves === 97 && f.shotsAgainst === 99 && f.ga === 2, "Olympedia goalie: Frankel 97 saves on 99 shots (\"98.0%\" read as a fraction)");
  const n = sdhl.find(r => r.name === "Petra Nieminen");
  check(n && n.team === "Luleå HF" && n.gp === 27 && n.g === 24 && n.a === 21 && n.sog === 132, "swehockey: Nieminen (\"Nieminen, Petra\") 27 GP 24-21, 132 shots, Luleå HF");
  check(new Set(sdhl.map(r => r.team)).size === 10 && sdhl.filter(r => r.position === "G").every(r => r.shotsAgainst > 0 || r.gp === 0), "swehockey: 10 teams; goalies come from the goalkeeping table only");
  check(new Set(chi.map(P.rowId)).size === chi.length, "row ids are unique");
}

async function part2() {
  console.log("\nPART 2 — sync and its sanity guard");
  const pages = [{ key: "test_chi", source: "ncaa", season: "2025-26", url: "https://collegehockeyinc.com/test", parse: (h) => P.parseChiSkaters(h, "2025-26") }];
  const count = async () => (await db.collection("external_player_seasons").where("pageKey", "==", "test_chi").get()).size;
  const r1 = await runExternalSync(db, { pages, fetchHtml: async () => page("chi-natplayer26.html"), sleepMs: 0, log: () => {} });
  check(r1.rows === chi.length && (await count()) === chi.length, `first run writes ${chi.length} rows`);
  const edwardsDoc = (await db.collection("external_player_seasons").doc(P.rowId(chi.find(r => r.name === "Laila Edwards"))).get()).data();
  check(edwardsDoc?.g === 12 && edwardsDoc.fetchedAt, "a row is readable by its id");
  // A layout change: the page now parses to a handful of rows.
  const broken = page("chi-natplayer26.html").split("</tr>").slice(0, 12).join("</tr>");
  const r2 = await runExternalSync(db, { pages, fetchHtml: async () => broken, sleepMs: 0, log: () => {} });
  const meta = (await db.collection("external_sources").doc("test_chi").get()).data();
  check(r2.errors === 1 && (await count()) === chi.length && /kept the old data/.test(meta.lastError) && meta.rows === chi.length, "a page that suddenly parses to few rows is not written; the old data and count stay");
  const r3 = await runExternalSync(db, { pages, fetchHtml: async () => { throw new Error("HTTP 503"); }, sleepMs: 0, log: () => {} });
  check(r3.errors === 1 && (await count()) === chi.length, "a failed fetch is logged, not thrown");
}

function part3() {
  console.log("\nPART 3 — player matching");
  check(isNameMatch("Abby Cook", "Abbey Cook") && isNameMatch("Britta Curl", "Britta Curl-Salemme") && isNameMatch("Kristýna Kaltounková", "Kristyna Kaltounkova") && !isNameMatch("Emma Smith", "Emily Jones"), "names: nickname, compound surname and accents match; different people do not");
  check(normName("Ann-Renée Desbiens") === "ann renee desbiens", "normalized form");
  const rows = [...chi, ...oly, ...sdhl];
  const drafts = [{ year: 2026, picks: [
    { round: 1, pick: 4, name: "Laila Edwards", position: "D", team: "San Jose Sea Lions", formerTeam: "Wisconsin", formerLeague: "NCAA" },
    { round: 1, pick: 99, name: "Nobody Atall", position: "F", team: "X", formerTeam: "Y", formerLeague: "NCAA" },
  ] }];
  const bios = [
    { playerId: "330", name: "Laila Edwards", birthdate: "2004-01-15", position: "D", firstPwhlLabel: null },
    { playerId: "18", name: "Hilary Knight", birthdate: "1989-07-12", position: "F", firstPwhlLabel: "2023-24" },
    { playerId: "500", name: "Petra Nieminen", birthdate: "1999-05-04", position: "F", firstPwhlLabel: null },
  ];
  const { links, report } = linkPlayers({ bios, rows, drafts });
  const le = links.get("330");
  check(le?.draft?.pick === 4 && le.ncaa.length === 1 && le.ncaa[0].includes("2680") && le.olympics.length === 1, "Edwards: draft pick 4, her College Hockey Inc. row and her Olympic row");
  check((links.get("18")?.ncaa || []).length === 0, "an established veteran is never linked to a college row (age check)");
  check(links.get("500")?.sdhl.length === 1, "an SDHL player is linked by name");
  check(report.unmatchedDraftees.some(d => d.name === "Nobody Atall"), "a draftee with no PWHL player is reported");

  // A nickname listing: the PWHL lists the 2026 1st overall pick as "KK Harvey".
  const kk = linkPlayers({ bios: [{ playerId: "327", name: "KK Harvey", birthdate: "2002-10-14", position: "D", firstPwhlLabel: null }], rows,
    drafts: [{ year: 2026, picks: [{ round: 1, pick: 1, name: "Caroline Harvey", position: "D", formerTeam: "Wisconsin", formerLeague: "NCAA" }] }] });
  const h = kk.links.get("327");
  check(h?.draft?.pick === 1 && h.ncaa.length === 1 && h.olympics.length === 1 && !kk.report.unmatchedDraftees.length, "\"KK Harvey\" is linked to pick 1 (\"Caroline Harvey\") and, through it, to her college and Olympic rows");

  // Two college players with the same name: ambiguous until the draft file's team decides.
  const twin = (team, id) => ({ ...chi.find(r => r.name === "Laila Edwards"), team, sourcePlayerId: id, name: "Jordan Twin", normName: "jordan twin" });
  const twins = [twin("Wisconsin", "t1"), twin("Yale", "t2")];
  const bio = [{ playerId: "900", name: "Jordan Twin", birthdate: "2004-02-02", position: "D", firstPwhlLabel: null }];
  const a = linkPlayers({ bios: bio, rows: twins, drafts: [] });
  check(a.links.get("900") === undefined && a.report.ambiguous.some(x => x.playerId === "900"), "two same-name college players: reported as ambiguous, not guessed");
  const b = linkPlayers({ bios: bio, rows: twins, drafts: [{ year: 2026, picks: [{ round: 2, pick: 9, name: "Jordan Twin", position: "D", formerTeam: "Yale University" }] }] });
  check(b.links.get("900")?.ncaa[0]?.includes("t2"), "the draft file's former team resolves it (Yale)");
  const c = linkPlayers({ bios: bio, rows: twins, drafts: [], overrides: { 900: { ncaa: null, note: "test" } } });
  check(c.links.get("900")?.ncaa.length === 0 && c.links.get("900").method.ncaa === "manual-none" && !c.report.ambiguous.length, "a manual \"no link\" override wins and clears the report");
  const d = linkPlayers({ bios: bio, rows: twins, drafts: [], overrides: { 900: { ncaa: ["t1", "t2"] } } });
  check(d.links.get("900")?.ncaa.length === 2 && !d.report.ambiguous.length, "an override list joins two name variants of one player");
}

try {
  part1();
  await part2();
  part3();
} catch (err) {
  console.error("❌ unexpected error:", err.stack || err);
  failures++;
} finally {
  const docs = await db.collection("external_player_seasons").where("pageKey", "==", "test_chi").get();
  for (let i = 0; i < docs.docs.length; i += 400) { const b = db.batch(); docs.docs.slice(i, i + 400).forEach(d => b.delete(d.ref)); await b.commit(); }
  await db.collection("external_sources").doc("test_chi").delete();
}
console.log(failures ? `\n${failures} check(s) failed.` : "\nAll checks passed.");
process.exit(failures ? 1 : 0);
