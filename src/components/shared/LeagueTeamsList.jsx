import { TeamAvatar } from '../ui/TeamAvatar';
import { StatusPill } from '../ui/StatusPill';
import { ownerFullName } from '../../services/ownerName';

function TeamName({ team, mine, onOpen }) {
  const content = (
    <>
      <TeamAvatar name={team.teamName} logo={team.logo} size="sm" mine={mine} />
      <span className="flex-1 min-w-0 flex flex-col">
        <span className="truncate text-sm font-semibold text-[var(--text-primary)]">{team.teamName || 'Team'}</span>
        {ownerFullName(team) && <span className="truncate text-xs text-[var(--text-secondary)]">{ownerFullName(team)}</span>}
      </span>
    </>
  );
  if (!onOpen) return content;
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`${team.teamName || 'Team'} roster`}
      className="flex-1 min-w-0 min-h-[44px] flex items-center gap-3 text-left cursor-pointer rounded-lg hover:bg-[var(--bg-surface-alt)]"
    >
      {content}
    </button>
  );
}

/**
 * Who has joined a league, with open slots. Used by the Draft home (Matchup before the draft) and League → Teams.
 *
 * @param {object[]} teams       team docs ({ id, teamName, ownerId, isBot })
 * @param {number}   maxTeams
 * @param {string}   commissionerId  league.ownerId
 * @param {string}   myUid
 * @param {Function} [onOpenTeam]  (team) => void; other teams' rows open their roster (TeamRosterSheet)
 */
export default function LeagueTeamsList({ teams = [], maxTeams = 0, commissionerId, myUid, onOpenTeam, className = '' }) {
  const openSlots = Math.max(0, maxTeams - teams.length);
  return (
    <ul className={`rounded-xl border border-[var(--border-primary)] bg-white divide-y divide-[var(--border-subtle)] ${className}`}>
      {teams.map(t => {
        const mine = t.ownerId && t.ownerId === myUid;
        return (
          <li key={t.id} className={`flex items-center gap-3 px-3 min-h-[56px] ${mine ? 'bg-[var(--brand-primary-tint)]' : ''}`}>
            <TeamName team={t} mine={mine} onOpen={onOpenTeam && !mine ? () => onOpenTeam(t) : undefined} />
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
