/**
 * test-home-snapshot.js — Home kept on the device (src/services/homeSnapshot.js, mobile speed plan B3).
 * Pure logic, no emulator: `npx tsx test-home-snapshot.js`.
 *
 *   1. league list round trip, per account; Timestamps come back as Timestamps
 *   2. card round trip; the week map is saved without its game lists; a card for a league not in the list is not saved
 *   3. a new list drops the cards of leagues that left it
 *   4. old, broken, oversize or other-version data is ignored; sign-out clears every account's view
 */
import { Timestamp } from "firebase/firestore";

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  key: (i) => [...store.keys()][i] ?? null,
  get length() { return store.size; },
};

const { readHomeLeagues, saveHomeLeagues, readHomeCard, saveHomeCard, clearHomeSnapshots } =
  await import("./src/services/homeSnapshot.js");

let failed = 0;
const check = (ok, label) => { console.log(`${ok ? "✅" : "❌"} ${label}`); if (!ok) failed++; };

// ── 1 ──
const draftDate = Timestamp.fromMillis(Date.UTC(2026, 11, 10, 2, 0));
saveHomeLeagues("u1", [{ id: "L1", name: "One", draftDate, status: "scheduled" }, { id: "L2", name: "Two" }]);
const got = readHomeLeagues("u1");
check(got?.length === 2 && got[0].name === "One", "the league list comes back");
check(got[0].draftDate instanceof Timestamp && got[0].draftDate.toMillis() === draftDate.toMillis(), "a Timestamp comes back as a Timestamp (toDate / toMillis work)");
check(readHomeLeagues("u2") === null, "another account sees nothing");
check(readHomeLeagues(null) === null, "signed out sees nothing");

// ── 2 ──
const weeks = [{ week: 1, start: "2026-11-23T08:00:00.000Z", end: "2026-11-30T07:59:59.999Z", isOffWeek: false, gameCount: 3, games: ["1", "2", "3"] }];
saveHomeCard("u1", "L1", {
  league: { id: "L1", season_id: "11" }, teams: [{ id: "t1", teamName: "A", updatedAt: Timestamp.fromMillis(5000) }],
  seasonWeeks: weeks, matchups: [{ id: "m1", week: 1 }], matchupsKey: "L1:1", draft: null,
});
const card = readHomeCard("u1", "L1");
check(card?.teams?.[0]?.teamName === "A" && card.matchups[0].id === "m1" && card.matchupsKey === "L1:1", "a card comes back");
check(card.teams[0].updatedAt instanceof Timestamp, "nested Timestamps come back too");
check(card.seasonWeeks[0].week === 1 && card.seasonWeeks[0].isOffWeek === false && !("games" in card.seasonWeeks[0]), "the week map is saved without its game lists");
saveHomeCard("u1", "L9", { league: { id: "L9" }, teams: [], seasonWeeks: [], matchups: [] });
check(readHomeCard("u1", "L9") === null, "a card for a league not in the list is not saved");
check(readHomeLeagues("u1").length === 2, "saving a card keeps the list");

// ── 3 ──
saveHomeLeagues("u1", [{ id: "L2", name: "Two" }]);
check(readHomeCard("u1", "L1") === null, "a league that left the list loses its card");
saveHomeCard("u1", "L2", { league: { id: "L2" }, teams: [], seasonWeeks: [], matchups: [] });
saveHomeLeagues("u1", [{ id: "L2", name: "Two renamed" }]);
check(readHomeCard("u1", "L2") !== null && readHomeLeagues("u1")[0].name === "Two renamed", "a league still in the list keeps its card");

// ── 4 ──
const raw = JSON.parse(store.get("jb_home_u1"));
store.set("jb_home_u1", JSON.stringify({ ...raw, savedAt: Date.now() - 15 * 24 * 3600 * 1000 }));
check(readHomeLeagues("u1") === null, "a view older than 14 days is not shown");
store.set("jb_home_u1", JSON.stringify({ ...raw, v: 99 }));
check(readHomeLeagues("u1") === null, "a view from another version is not shown");
store.set("jb_home_u1", "{not json");
check(readHomeLeagues("u1") === null, "broken data is ignored");
saveHomeLeagues("u1", [{ id: "big", name: "x".repeat(1_100_000) }]);
check(store.get("jb_home_u1") === "{not json", "a view over 1 MB is not saved (the old one stays, and is ignored)");
saveHomeLeagues("u1", [{ id: "L1", name: "One" }]);
saveHomeLeagues("u3", [{ id: "L3", name: "Three" }]);
store.set("pwhl_active_league", "L1");
clearHomeSnapshots();
check(readHomeLeagues("u1") === null && readHomeLeagues("u3") === null, "sign-out clears every account's view");
check(store.get("pwhl_active_league") === "L1", "sign-out leaves other keys alone");

console.log(failed ? `\n${failed} failed` : "\nAll passed");
process.exit(failed ? 1 : 0);
