// Example data for the dev-only kit gallery.

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Monday–Sunday week, `offset` weeks from this one; today flagged. */
export function buildWeek(offset = 0) {
  const now = new Date();
  now.setHours(12, 0, 0, 0);
  const monday = new Date(now);
  monday.setDate(now.getDate() - ((now.getDay() + 6) % 7) + offset * 7);
  const today = iso(now);
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    const date = iso(d);
    return { date, isToday: date === today, disabled: i === 2 && date !== today };
  });
  const fmt = (d) => d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  return { days, today, label: `${fmt(monday)} – ${fmt(sunday)}` };
}
