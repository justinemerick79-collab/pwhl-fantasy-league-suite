/**
 * A player's PWHL team as a small chip. A player with no PWHL team (cut, unsigned, or no longer
 * in the feed) shows "FA" with a dashed border — deliberately unlike the league's fantasy
 * "Free agent" availability badge, which is a filled colour pill.
 *
 * Props: `code` (team code; empty or 'FA' = no team), `className` (extra classes, added to the chip),
 * `dark` (on an Ink surface), `logo` (optional team logo URL, shown before the code).
 */
const CHIP = 'inline-flex items-center gap-1 text-xs font-semibold rounded-md px-1.5 py-0.5 border whitespace-nowrap';

export default function PwhlTeamLabel({ code, className = '', dark = false, logo }) {
  if (!code || code === 'FA') {
    const tone = dark ? 'text-white/70 border-white/40' : 'text-slate-500 border-slate-300';
    return (
      <span title="No PWHL team" aria-label="No PWHL team" className={`${CHIP} border-dashed ${tone} ${className}`}>
        FA
      </span>
    );
  }
  const tone = dark ? 'text-white/80 border-transparent' : 'text-slate-600 border-transparent';
  return (
    <span className={`${CHIP} ${tone} ${className}`}>
      {logo && <img src={logo} alt="" className="w-5 h-5 object-contain" />}
      {code}
    </span>
  );
}
