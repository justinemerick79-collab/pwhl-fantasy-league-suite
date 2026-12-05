import { StatusPill } from '../ui/StatusPill';
import { EmptyState } from '../ui/States';
import AdminCard from './AdminCard';

const ROLES = {
  user: { label: 'Manager', tone: 'neutral' },
  support: { label: 'Support', tone: 'warning' },
  admin: { label: 'Admin', tone: 'brand' },
};

// Admin → Users: email · role · a role picker per row (Manager, Support, Admin). `isOwner(user)` marks the account that
// cannot change. Support staff open the Admin console with only Data and Customer Support (CEO, 2026-12-04).
export default function UsersList({ users, isOwner, onChangeRole, className = '' }) {
  return (
    <AdminCard title="Users" className={className}>
      <p className="text-sm text-[var(--text-secondary)] tabular-nums">{users.length} users</p>
      {users.length === 0 ? (
        <EmptyState title="No users" className="py-6" />
      ) : (
        <ul className="-mx-4 border-t border-[var(--border-subtle)]">
          {users.map(user => {
            const role = ROLES[user.role] ? user.role : 'user';
            return (
              <li
                key={user.id}
                className="flex items-center gap-3 px-4 py-2 border-b border-[var(--border-subtle)] last:border-b-0"
              >
                <div className="flex-1 min-w-0 flex flex-col items-start gap-1">
                  <span className="w-full truncate text-sm font-medium text-[var(--text-primary)]" title={user.email}>
                    {user.email}
                  </span>
                  <StatusPill tone={ROLES[role].tone}>{ROLES[role].label}</StatusPill>
                </div>
                {isOwner(user) ? (
                  <StatusPill tone="neutral">Owner</StatusPill>
                ) : (
                  <select
                    aria-label={`Role for ${user.email}`}
                    value={role}
                    onChange={(e) => onChangeRole(user.id, e.target.value, user.email)}
                    className="shrink-0 min-h-[44px] rounded-lg border border-[var(--border-primary)] bg-white px-3 text-sm font-medium cursor-pointer"
                  >
                    {Object.entries(ROLES).map(([value, r]) => <option key={value} value={value}>{r.label}</option>)}
                  </select>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </AdminCard>
  );
}
