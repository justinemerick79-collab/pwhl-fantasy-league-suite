// Display helpers for the League screens (kept in a .js file so Fast Refresh stays happy).
import { normalizePosition } from '../../services/pwhlService';

/** A player id → { id, name, pos (F/D/G), teamCode } from League's playersMap. Never shows a bare id. */
export function playerInfo(playersMap, id) {
  const p = playersMap?.[String(id)];
  return {
    id: String(id),
    name: p?.name || `Player ${id}`,
    pos: p?.pos ? normalizePosition(p.pos) : '',
    teamCode: p?.teamCode || '',
    image: p?.image || '',
  };
}

/** Most players a team may hold: bench + every starter slot (league.rosterSettings, defaults 4 + 6 F + 4 D + 1 G). */
export function maxRosterSize(leagueData) {
  const r = leagueData?.rosterSettings || {};
  return (r.bench ?? 4) + (r.forwards?.starters ?? 6) + (r.defense?.starters ?? 4) + (r.goalies?.starters ?? 1);
}

/** Firestore Timestamp, Date, ISO string or millis → Date (null when missing or invalid). */
export function toDate(value) {
  if (!value) return null;
  const d = typeof value.toDate === 'function' ? value.toDate() : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** "Sat, Dec 6, 7:00 PM" in the reader's locale. */
export function formatDateTime(value) {
  const d = toDate(value);
  if (!d) return '';
  return d.toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

/** "Sat 7:00 PM" in the reader's locale. */
export function formatWeekdayTime(value) {
  const d = toDate(value);
  if (!d) return '';
  const day = d.toLocaleDateString(undefined, { weekday: 'short' });
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return `${day} ${time}`;
}

/** When a trade under review ends: the server's `processDeadline`, else acceptedDate + review hours. */
export function tradeReviewEnd(trade, reviewHours) {
  const deadline = toDate(trade?.processDeadline);
  if (deadline) return deadline;
  const accepted = toDate(trade?.acceptedDate);
  const hours = Number(reviewHours);
  if (!accepted || !Number.isFinite(hours)) return null;
  return new Date(accepted.getTime() + hours * 3600000);
}

/** A scoring weight as shown to managers: "0.5", "2", "−2" (true minus). */
export function formatRuleValue(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '–';
  return String(n).replace('-', '−');
}

/** A point change, always signed, 1 decimal, true minus: "+0.5", "−2.0", "0.0". */
export function formatSignedPoints(delta) {
  const n = Number(delta) || 0;
  const abs = Math.abs(n).toFixed(1);
  if (n > 0) return `+${abs}`;
  if (n < 0) return `−${abs}`;
  return abs;
}

/** A scoring weight typed by the commissioner: a plain decimal, optionally negative ("-2", "0.5", ".5"). */
export function isValidWeight(value) {
  return /^-?(\d+(\.\d*)?|\.\d+)$/.test(String(value ?? '').trim());
}

/** Flip the sign of a typed weight (the iOS decimal pad has no minus key). */
export function toggleSign(value) {
  const s = String(value ?? '').trim();
  if (s.startsWith('-')) return s.slice(1);
  return `-${s}`;
}

// Scoring weights shown to every manager and edited by the commissioner. Defaults match League's loader
// and services/scoring.js (DEFAULT_SKATERS / DEFAULT_GOALIES).
export const SKATER_SCORING = [
  { key: 'goals', label: 'Goals', def: 2 },
  { key: 'assists', label: 'Assists', def: 1 },
  { key: 'plusMinus', label: 'Plus/minus', def: 0.5 },
  { key: 'ppp', label: 'Power-play points', def: 0.5 },
  { key: 'shp', label: 'Short-handed points', def: 0.5 },
  { key: 'sog', label: 'Shots on goal', def: 0.1 },
  { key: 'hits', label: 'Hits', def: 0.1 },
  { key: 'blocks', label: 'Blocks', def: 0.5 },
  { key: 'defensePoints', label: 'D points', def: 0.5, title: 'Extra per goal or assist by a defender' },
];

export const GOALIE_SCORING = [
  { key: 'wins', label: 'Wins', def: 4 },
  { key: 'otl', label: 'OT losses', def: 1 },
  { key: 'ga', label: 'Goals against', def: -2 },
  { key: 'saves', label: 'Saves', def: 0.2 },
  { key: 'shutouts', label: 'Shutouts', def: 3 },
];

// Shared class strings: cards are rounded-xl with a border and no shadow; section titles 16 px semibold.
export const CARD = 'rounded-xl border border-[var(--border-primary)] bg-white';
export const SECTION_TITLE = 'text-base font-semibold text-[var(--text-primary)]';
