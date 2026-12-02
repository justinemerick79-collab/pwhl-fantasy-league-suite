import { Check } from 'lucide-react';

// "F 4/6 · D 2/4 · G 0/1": the manager's drafted count against each starter minimum.
// A short position is amber with "need N"; a filled one gets a check. Never colour alone.
export default function RosterNeeds({ needs }) {
  return (
    <ul aria-label="Roster needs" className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm tabular-nums">
      {needs.map(({ pos, have, min }, i) => {
        const short = Math.max(0, min - have);
        return (
          <li key={pos} className="flex items-center gap-1">
            {i > 0 && <span aria-hidden="true" className="text-slate-300 mr-2">·</span>}
            {short > 0 ? (
              <span className="font-semibold text-amber-700">
                {pos} {have}/{min} <span className="font-medium">need {short}</span>
              </span>
            ) : (
              <span className="font-semibold text-[var(--text-primary)] inline-flex items-center gap-1">
                {pos} {have}/{min}
                <Check className="w-3.5 h-3.5 text-slate-500" aria-label="done" />
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
