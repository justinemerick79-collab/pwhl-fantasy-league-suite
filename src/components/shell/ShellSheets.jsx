import { Check, Plus, Shield, LogOut, LifeBuoy, MessageCircle, Lightbulb } from 'lucide-react';
import { Sheet } from '../ui/Sheet';
import { Switch } from '../ui/Form';
import { StatusPill } from '../ui/StatusPill';
import { getLeagueStage, leagueStageLine } from '../../services/leagueStage';

const rowClass = `w-full min-h-[48px] flex items-center gap-3 px-3 rounded-lg text-left text-sm font-medium
  hover:bg-[var(--bg-surface-alt)] cursor-pointer`;

/** Switch between my leagues, or open Join or start a league. `now` is the simulated date. */
export function LeagueSheet({ open, onClose, leagues, activeLeagueId, onSelect, onAddLeague, now }) {
  return (
    <Sheet open={open} onClose={onClose} title="Leagues">
      <ul className="flex flex-col gap-1">
        {leagues.map(l => {
          const active = l.id === activeLeagueId;
          const live = getLeagueStage(l, { now }) === 'drafting';
          const line = live ? '' : leagueStageLine(l, { now });
          return (
            <li key={l.id}>
              <button
                type="button"
                onClick={() => onSelect(l.id, l.name)}
                aria-current={active ? 'true' : undefined}
                className={`${rowClass} ${active ? 'bg-[var(--brand-primary-tint)] text-[var(--brand-primary-hover)] font-semibold' : 'text-[var(--text-primary)]'}`}
              >
                <span className="flex-1 min-w-0 flex flex-col items-start gap-0.5 py-1.5">
                  <span className="max-w-full truncate">{l.name}</span>
                  {live ? (
                    <StatusPill tone="live">Draft live</StatusPill>
                  ) : line ? (
                    <span className="max-w-full truncate text-xs font-normal text-[var(--text-secondary)]">{line}</span>
                  ) : null}
                </span>
                {active && <Check className="w-4 h-4 shrink-0" aria-hidden="true" />}
              </button>
            </li>
          );
        })}
      </ul>
      <div className="border-t border-[var(--border-subtle)] mt-2 pt-2">
        <button type="button" onClick={onAddLeague} className={`${rowClass} text-[var(--brand-primary-hover)]`}>
          <Plus className="w-4 h-4" aria-hidden="true" /> Join or start a league
        </button>
      </div>
    </Sheet>
  );
}

/**
 * Account: help, contact support, suggestions, the admin console (admins and the support tier), usage data, sign out.
 * Opened by the avatar in the header.
 */
export function AccountSheet({ open, onClose, email, canOpenConsole, isAdminView, onToggleAdmin, onHelp, onContact, onSuggestions, shareUsageData, onShareUsageData, onSignOut }) {
  return (
    <Sheet open={open} onClose={onClose} title="Account">
      {email && <p className="text-sm text-[var(--text-secondary)] -mt-2 mb-3 truncate">{email}</p>}
      <div className="flex flex-col gap-1">
        <button type="button" onClick={onHelp} className={`${rowClass} text-[var(--text-primary)]`}>
          <LifeBuoy className="w-4 h-4 text-slate-500" aria-hidden="true" /> Help: Fantasy Hockey 101
        </button>
        <button type="button" onClick={onContact} className={`${rowClass} text-[var(--text-primary)]`}>
          <MessageCircle className="w-4 h-4 text-slate-500" aria-hidden="true" /> Contact support
        </button>
        <button type="button" onClick={onSuggestions} className={`${rowClass} text-[var(--text-primary)]`}>
          <Lightbulb className="w-4 h-4 text-slate-500" aria-hidden="true" /> Suggestions
        </button>
        {canOpenConsole && (
          <button type="button" onClick={onToggleAdmin} className={`${rowClass} text-[var(--text-primary)]`}>
            <Shield className="w-4 h-4 text-slate-500" aria-hidden="true" />
            {isAdminView ? 'Close admin console' : 'Admin console'}
          </button>
        )}
        <div className="px-3 border-t border-[var(--border-subtle)] mt-1 pt-1">
          <Switch label="Share usage data" checked={shareUsageData} onChange={onShareUsageData} />
        </div>
        <button type="button" onClick={onSignOut} className={`${rowClass} text-red-700`}>
          <LogOut className="w-4 h-4" aria-hidden="true" /> Sign out
        </button>
      </div>
    </Sheet>
  );
}
