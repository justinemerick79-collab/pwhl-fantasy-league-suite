import { Timestamp } from 'firebase/firestore';

// Home kept on the device (mobile speed plan B3, 2026-12-05).
// The last Home view — the league list and what each league card showed — is saved in localStorage per account and
// shown at once on the next visit, while the live reads start. Each live result replaces the saved one as it arrives,
// and is saved again. Nothing here is a source of truth: it is only the first paint.
//
// One key per account (`jb_home_<uid>`), removed on sign-out. Only the account's own leagues, which it may read anyway.
// Firestore Timestamps are stored as { __ts: millis } and come back as real Timestamps, so `.toDate()` /
// `.toMillis()` keep working. A saved view older than MAX_AGE_MS is not shown.

const VERSION = 1;
const PREFIX = 'jb_home_';
const MAX_AGE_MS = 14 * 24 * 3600 * 1000;
const MAX_BYTES = 1_000_000; // well under the ~5 MB localStorage limit; a larger view is not saved

const keyFor = (uid) => `${PREFIX}${uid}`;

function replacer(key, value) {
  const raw = this[key]; // before toJSON
  if (raw instanceof Timestamp) return { __ts: raw.toMillis() };
  return value;
}
function reviver(_key, value) {
  if (value && typeof value === 'object' && typeof value.__ts === 'number' && Object.keys(value).length === 1) {
    return Timestamp.fromMillis(value.__ts);
  }
  return value;
}

function readRaw(uid) {
  if (!uid) return null;
  try {
    const text = localStorage.getItem(keyFor(uid));
    if (!text) return null;
    const data = JSON.parse(text, reviver);
    if (data?.v !== VERSION || Date.now() - (data.savedAt || 0) > MAX_AGE_MS) return null;
    return data;
  } catch {
    return null;
  }
}

function writeRaw(uid, data) {
  if (!uid) return;
  try {
    const text = JSON.stringify({ ...data, v: VERSION, savedAt: Date.now() }, replacer);
    if (text.length > MAX_BYTES) return;
    localStorage.setItem(keyFor(uid), text);
  } catch {
    // Private mode or a full storage: Home just loads as before.
  }
}

/** The saved league list for this account, or null. */
export function readHomeLeagues(uid) {
  const data = readRaw(uid);
  return Array.isArray(data?.leagues) ? data.leagues : null;
}

/** Save the league list. Cards of leagues no longer in it are dropped. */
export function saveHomeLeagues(uid, leagues) {
  if (!uid || !Array.isArray(leagues)) return;
  const prev = readRaw(uid);
  const ids = new Set(leagues.map(l => l.id));
  const cards = Object.fromEntries(Object.entries(prev?.cards || {}).filter(([id]) => ids.has(id)));
  writeRaw(uid, { leagues, cards });
}

/** What one card showed last time: { league, teams, matchups, seasonWeeks, draft }, or null. */
export function readHomeCard(uid, leagueId) {
  return readRaw(uid)?.cards?.[leagueId] || null;
}

// The week map without each week's game list (the card needs only week, start, end and off weeks).
const slimWeeks = (weeks) => (weeks || []).map(({ games: _games, ...w }) => w);

/** Save one card's live data. Written only for a league already in the saved list. */
export function saveHomeCard(uid, leagueId, card) {
  const prev = readRaw(uid);
  if (!prev?.leagues?.some(l => l.id === leagueId)) return;
  const slim = { ...card, seasonWeeks: slimWeeks(card.seasonWeeks) };
  writeRaw(uid, { ...prev, cards: { ...(prev.cards || {}), [leagueId]: slim } });
}

/** Sign-out: remove every saved Home view on this device. */
export function clearHomeSnapshots() {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k && k.startsWith(PREFIX)) localStorage.removeItem(k);
    }
  } catch {
    // nothing saved, nothing to clear
  }
}
