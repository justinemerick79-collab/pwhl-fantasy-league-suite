import { Button } from '../ui/Button';
import { StatusPill } from '../ui/StatusPill';
import { EmptyState } from '../ui/States';
import AdminCard from './AdminCard';

// Admin → Users: email · role · one role action per row. `isOwner(user)` marks the account that cannot change.
export default function UsersList({ users, isOwner, onToggleRole, className = '' }) {
  return (
    <AdminCard title="Users" className={className}>
      <p className="text-sm text-[var(--text-secondary)] tabular-nums">{users.length} users</p>
      {users.length === 0 ? (
        <EmptyState title="No users" className="py-6" />
      ) : (
        <ul className="-mx-4 border-t border-[var(--border-subtle)]">
          {users.map(user => {
            const admin = user.role === 'admin';
            return (
              <li
                key={user.id}
                className="flex items-center gap-3 px-4 py-2 border-b border-[var(--border-subtle)] last:border-b-0"
              >
                <div className="flex-1 min-w-0 flex flex-col items-start gap-1">
                  <span className="w-full truncate text-sm font-medium text-[var(--text-primary)]" title={user.email}>
                    {user.email}
                  </span>
                  <StatusPill tone={admin ? 'brand' : 'neutral'}>{admin ? 'Admin' : 'Manager'}</StatusPill>
                </div>
                {isOwner(user) ? (
                  <StatusPill tone="neutral">Owner</StatusPill>
                ) : (
                  <Button variant="secondary" className="shrink-0" onClick={() => onToggleRole(user.id, user.role, user.email)}>
                    {admin ? 'Remove admin' : 'Make admin'}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </AdminCard>
  );
}
