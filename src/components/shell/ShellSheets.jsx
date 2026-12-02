import { Check, Plus, Shield, LogOut } from 'lucide-react';
import { Sheet } from '../ui/Sheet';
import { Switch } from '../ui/Form';

const rowClass = `w-full min-h-[48px] flex items-center gap-3 px-3 rounded-lg text-left text-sm font-medium
  hover:bg-[var(--bg-surface-alt)] cursor-pointer`;

/** Switch between my leagues, or open Join or start a league. */
export function LeagueSheet({ open, onClose, leagues, activeLeagueId, onSelect, onAddLeague }) {
  return (
    <Sheet open={open} onClose={onClose} title="Leagues">
      <ul className="flex flex-col gap-1">
        {leagues.map(l => {
          const active = l.id === activeLeagueId;
          return (
            <li key={l.id}>
              <button
                type="button"
                onClick={() => onSelect(l.id, l.name)}
                aria-current={active ? 'true' : undefined}
                className={`${rowClass} ${active ? 'bg-[var(--brand-primary-tint)] text-[var(--brand-primary-hover)] font-semibold' : 'text-[var(--text-primary)]'}`}
              >
                <span className="flex-1 truncate">{l.name}</span>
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

/** Account: admin console (admins), usage data, sign out. Opened by "More" (phones) or the avatar. */
export function AccountSheet({ open, onClose, email, isAdmin, isAdminView, onToggleAdmin, shareUsageData, onShareUsageData, onSignOut }) {
  return (
    <Sheet open={open} onClose={onClose} title="Account">
      {email && <p className="text-sm text-[var(--text-secondary)] -mt-2 mb-3 truncate">{email}</p>}
      <div className="flex flex-col gap-1">
        {isAdmin && (
          <button type="button" onClick={onToggleAdmin} className={`${rowClass} text-[var(--text-primary)]`}>
            <Shield className="w-4 h-4 text-slate-500" aria-hidden="true" />
            {isAdminView ? 'Close admin console' : 'Admin console'}
          </button>
        )}
        <div className="px-3">
          <Switch label="Share usage data" checked={shareUsageData} onChange={onShareUsageData} />
        </div>
        <button type="button" onClick={onSignOut} className={`${rowClass} text-red-700`}>
          <LogOut className="w-4 h-4" aria-hidden="true" /> Sign out
        </button>
      </div>
    </Sheet>
  );
}
