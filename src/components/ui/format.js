// Small display helpers for kit components (kept in a .js file so Fast Refresh stays happy).

/** Two-letter initials: "Ice Queens" → "IQ", "Fillier" → "FI". */
export function initials(name) {
  const words = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

/** Parse 'YYYY-MM-DD' at local noon, so no time zone moves it to another day. */
export function parseDay(date) {
  return new Date(`${date}T12:00:00`);
}

/** Milliseconds left → "2d 04:12:09" / "04:12:09" / "0:42". */
export function formatCountdown(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const d = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n) => String(n).padStart(2, '0');
  if (d > 0) return `${d}d ${pad(h)}:${pad(m)}:${pad(s)}`;
  if (h > 0) return `${pad(h)}:${pad(m)}:${pad(s)}`;
  return `${m}:${pad(s)}`;
}
