import { TeamAvatar } from '../ui/TeamAvatar';
import { StatusPill } from '../ui/StatusPill';

/**
 * Who has joined a league, with open slots. Used by the Draft home (Matchup before the draft) and League → Teams.
 *
 * @param {object[]} teams       team docs ({ id, teamName, ownerId, isBot })
 * @param {number}   maxTeams
 * @param {string}   commissionerId  league.ownerId
 * @param {string}   myUid
 */
export default function LeagueTeamsList({ teams = [], maxTeams = 0, commissionerId, myUid, className = '' }) {
  const openSlots = Math.max(0, maxTeams - teams.length);
  return (
    <ul className={`rounded-xl border border-[var(--border-primary)] bg-white divide-y divide-[var(--border-subtle)] ${className}`}>
      {teams.map(t => {
        const mine = t.ownerId && t.ownerId === myUid;
        return (
          <li key={t.id} className={`flex items-center gap-3 px-3 min-h-[56px] ${mine ? 'bg-[var(--brand-primary-tint)]' : ''}`}>
            <TeamAvatar name={t.teamName} logo={t.logo} size="sm" mine={mine} />
            <span className="flex-1 min-w-0 truncate text-sm font-semibold text-[var(--text-primary)]">
              {t.teamName || 'Team'}
            </span>
            {mine && <span className="text-xs font-semibold text-[var(--brand-primary-hover)]">You</span>}
            {t.ownerId && t.ownerId === commissionerId && <StatusPill tone="brand">Commissioner</StatusPill>}
          </li>
        );
      })}
      {Array.from({ length: openSlots }, (_, i) => (
        <li key={`open-${i}`} className="flex items-center gap-3 px-3 min-h-[56px]">
          <span className="w-8 h-8 rounded-full border-2 border-dashed border-slate-300" aria-hidden="true" />
          <span className="text-sm text-[var(--text-secondary)]">Open slot</span>
        </li>
      ))}
    </ul>
  );
}
