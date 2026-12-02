// Display helpers for the player card (kept in a .js file so Fast Refresh stays happy).
// Missing fields are left out — never "N/A".

const present = (v) => v !== undefined && v !== null && String(v).trim() !== '' && String(v).trim().toUpperCase() !== 'N/A';

/** "#29 · Shoots L · 5'7" · Toronto, ON" — only the fields the player doc has. */
export function bioLine(p = {}) {
  const parts = [];
  if (present(p.jersey_number)) parts.push(`#${p.jersey_number}`);
  if (present(p.shoots)) parts.push(`Shoots ${p.shoots}`);
  const height = p.height || p.h;
  if (present(height)) parts.push(String(height));
  const hometown = p.hometown || p.homeplace;
  if (present(hometown)) parts.push(String(hometown));
  return parts.join(' · ');
}

/** "2024 · Rd 1, Pick 3 · NY · Wisconsin" from the card's draftInfo, or '' when there is none. */
export function draftLine(d) {
  if (!d) return '';
  const parts = [];
  if (present(d.year)) parts.push(String(d.year));
  if (present(d.round) && present(d.pick)) parts.push(`Rd ${d.round}, Pick ${d.pick}`);
  else if (present(d.round)) parts.push(`Rd ${d.round}`);
  if (present(d.draftedBy)) parts.push(String(d.draftedBy));
  if (present(d.formerTeam)) parts.push(String(d.formerTeam));
  return parts.join(' · ');
}

/** Signed number with a true minus: "+3", "−2", "0". */
export function signed(n) {
  const v = Number(n) || 0;
  if (v > 0) return `+${v}`;
  return String(v).replace('-', '−');
}

const num = (v) => Number(v) || 0;

/**
 * Season stat strip items, from the fields the card already loads.
 * Skaters: GP G A +/- SOG BLK HIT. Goalies: GP W OTL GA SV% GAA SO
 * (SV% = saves ÷ (saves + GA) as ".912"; GAA = GA × 3600 ÷ seconds played; "—" when not computable).
 */
export function seasonStatItems(p = {}) {
  if (p.pos === 'G') {
    const saves = num(p.sog_sv);
    const ga = num(p.pm_ga);
    const shots = saves + ga;
    const svPct = shots > 0 ? (saves / shots).toFixed(3).replace(/^0/, '') : '—';
    const toi = num(p.toi);
    const gaa = toi > 0 ? ((ga * 3600) / toi).toFixed(2) : '—';
    return [
      { label: 'GP', value: num(p.gp) },
      { label: 'W', value: num(p.g_w) },
      { label: 'OTL', value: num(p.a_otl) },
      { label: 'GA', value: ga },
      { label: 'SV%', value: svPct },
      { label: 'GAA', value: gaa },
      { label: 'SO', value: num(p.blk_so) },
    ];
  }
  return [
    { label: 'GP', value: num(p.gp) },
    { label: 'G', value: num(p.g_w) },
    { label: 'A', value: num(p.a_otl) },
    { label: '+/-', value: signed(p.pm_ga) },
    { label: 'SOG', value: num(p.sog_sv) },
    { label: 'BLK', value: num(p.blk_so) },
    { label: 'HIT', value: num(p.hits) },
  ];
}

/** "Sat, Dec 6" for a feed date ('YYYY-MM-DD' is read as that calendar day, not UTC midnight). */
export function gameDateText(date) {
  if (!date) return '';
  const s = String(date);
  const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T12:00:00`) : new Date(s);
  if (Number.isNaN(d.getTime())) return s;
  return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

/** One game's stat line: skater "1G · 1A · +1 · 3SOG"; goalie "W · 30 SV · 2 GA". */
export function gameStatLine(stats = {}, isGoalie) {
  const parts = [];
  if (isGoalie) {
    if (num(stats.wins) > 0) parts.push('W');
    else if (num(stats.otl) > 0) parts.push('OTL');
    parts.push(`${num(stats.saves)} SV`, `${num(stats.ga)} GA`);
    if (num(stats.shutouts) > 0) parts.push('SO');
    return parts.join(' · ');
  }
  if (num(stats.goals) > 0) parts.push(`${num(stats.goals)}G`);
  if (num(stats.assists) > 0) parts.push(`${num(stats.assists)}A`);
  if (num(stats.plusminus) !== 0) parts.push(signed(stats.plusminus));
  parts.push(`${num(stats.shots)}SOG`);
  if (num(stats.blocks) > 0) parts.push(`${num(stats.blocks)}BLK`);
  if (num(stats.hits) > 0) parts.push(`${num(stats.hits)}HIT`);
  return parts.join(' · ');
}
