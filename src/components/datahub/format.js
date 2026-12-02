// Display helpers for the Data Hub (kept in a .js file so Fast Refresh stays happy).
import { inputClass } from '../ui/styles';

/** Native select: 16 px, 44 px tall, full width on phones, 12 rem from 640 px. */
export const selectClass = `${inputClass} cursor-pointer sm:w-48`;

/** Seconds → "m:ss". */
export function formatTOI(totalSeconds) {
  if (!totalSeconds) return '0:00';
  const m = Math.floor(totalSeconds / 60);
  const s = Math.round(totalSeconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

/** Whole number with sign: +3, −2, 0. */
export function signedInt(n) {
  const v = Number(n) || 0;
  if (v > 0) return `+${v}`;
  if (v < 0) return `−${Math.abs(v)}`;
  return '0';
}

/** Fantasy points, 1 decimal; "—" when missing. */
export function points1(v) {
  return v == null || Number.isNaN(Number(v)) ? '—' : Number(v).toFixed(1);
}

/** Point change, 1 decimal, always signed: +3.0, −1.5, 0.0. */
export function signed1(v) {
  if (v == null || Number.isNaN(Number(v))) return '—';
  const n = Number(v);
  if (n > 0) return `+${n.toFixed(1)}`;
  if (n < 0) return `−${Math.abs(n).toFixed(1)}`;
  return '0.0';
}

/** Feed values are often numeric strings; make them numbers so they sort, keep anything else. */
export function num(v) {
  if (v === '' || v == null) return null;
  const n = Number(v);
  return Number.isNaN(n) ? v : n;
}

/** 'YYYY-MM-DD' → "Sat, Dec 6" (parsed at local noon so no time zone moves the day). */
export function shortDate(date) {
  const s = String(date || '');
  if (!/^\d{4}-\d{2}-\d{2}/.test(s)) return s || '—';
  const d = new Date(`${s.slice(0, 10)}T12:00:00`);
  if (Number.isNaN(d.getTime())) return s;
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

/** Sort view rows by one key. No key = keep the incoming order. Missing values go last. */
export function sortRows(rows, sort) {
  if (!sort.key) return rows;
  const m = sort.dir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const va = a[sort.key];
    const vb = b[sort.key];
    const na = va == null || va === '';
    const nb = vb == null || vb === '';
    if (na || nb) return na === nb ? 0 : na ? 1 : -1;
    if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * m;
    return String(va).localeCompare(String(vb)) * m;
  });
}
