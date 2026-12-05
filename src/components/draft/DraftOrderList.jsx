import { TeamAvatar } from '../ui/TeamAvatar';
import { StatusPill } from '../ui/StatusPill';

// The draft order. The team on the clock is tinted; the manager's own team says "You". Under each name: the owner's
// name (when the team has one), then the last pick, "Your pick in N" or "Commissioner".
// With `onSelectTeam`, each row is a button (the draft room opens that team's roster).
export default function DraftOrderList({
  order,
  getTeamName,
  getTeamLogo,
  getOwnerName,
  currentUid,
  onClockUid,
  commissionerUid,
  autoPickUids = {},
  lastPickLabel,
  picksUntilMine,
  onSelectTeam,
}) {
  if (order.length === 0) {
    return <p className="py-6 text-center text-sm text-[var(--text-secondary)]">No teams yet</p>;
  }

  return (
    <ol aria-label="Draft order" className="flex flex-col divide-y divide-[var(--border-subtle)]">
      {order.map((uid, idx) => {
        const name = getTeamName(uid);
        const isMine = uid === currentUid;
        const onClock = uid === onClockUid;
        const last = lastPickLabel?.(uid);
        const owner = getOwnerName?.(uid) || '';
        const note = isMine && picksUntilMine > 0 ? `Your pick in ${picksUntilMine}` : last || (uid === commissionerUid ? 'Commissioner' : '');
        const subline = [owner, note].filter(Boolean).join(' · ');

        const body = (
          <>
            <span className="w-6 shrink-0 text-right text-sm font-semibold tabular-nums text-[var(--text-secondary)]">
              {idx + 1}
            </span>
            <TeamAvatar name={name} logo={getTeamLogo?.(uid)} size="sm" mine={isMine} />
            <span className="flex-1 min-w-0 flex flex-col">
              <span className="flex items-center gap-1.5 min-w-0">
                <span className="truncate text-sm font-semibold text-[var(--text-primary)]">{name}</span>
                {isMine && (
                  <span className="shrink-0 rounded-md bg-[var(--brand-primary-tint)] px-1.5 text-xs font-semibold text-[var(--brand-primary-hover)]">
                    You
                  </span>
                )}
              </span>
              {subline && <span className="truncate text-xs text-[var(--text-secondary)]">{subline}</span>}
            </span>
            {autoPickUids[uid] === true && <StatusPill tone="neutral">Auto</StatusPill>}
            {onClock && <StatusPill tone="brand">On the clock</StatusPill>}
          </>
        );

        const rowClass = `w-full min-h-[56px] flex items-center gap-3 px-2 py-2 text-left rounded-lg
          ${onClock ? 'bg-[var(--brand-primary-tint)]' : ''}`;

        return (
          <li key={uid} aria-current={onClock ? 'step' : undefined}>
            {onSelectTeam ? (
              <button type="button" onClick={() => onSelectTeam(uid)} className={`${rowClass} cursor-pointer`}>
                {body}
              </button>
            ) : (
              <div className={rowClass}>{body}</div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
