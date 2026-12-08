import { StatTable } from '../ui/StatTable';
import { EmptyState } from '../ui/States';
import { StatusPill } from '../ui/StatusPill';
import { initials } from '../ui/format';
import { pwhlTeamLogo } from '../../services/pwhlTeamLogo';

const LIST = 'flex flex-col rounded-xl border border-[var(--border-primary)] bg-white divide-y divide-[var(--border-subtle)] overflow-hidden';

/** PWHL teams of the season: logo, city and name, division; code and feed id as quiet secondary text. */
export function TeamsList({ teams }) {
  if (teams.length === 0) return <EmptyState title="No teams. Run Sync." />;
  return (
    <ul className={LIST}>
      {teams.map(t => {
        const bareId = String(t.team_id || t.id || '').split('_').pop();
        return (
          <li key={t.id} className="flex items-center gap-3 px-3 py-2 min-h-[56px]">
            {pwhlTeamLogo(t) ? (
              <img src={pwhlTeamLogo(t)} alt={t.name || t.city || ''} className="w-9 h-9 object-contain shrink-0" />
            ) : (
              <span
                aria-hidden="true"
                className="w-9 h-9 shrink-0 inline-flex items-center justify-center rounded-lg bg-[var(--bg-surface-alt)] text-xs font-semibold text-slate-600"
              >
                {initials(t.name || t.city)}
              </span>
            )}
            <span className="flex-1 min-w-0">
              <span className="block text-sm font-semibold text-[var(--text-primary)] truncate">
                {[t.city, t.name].filter(Boolean).join(' ')}
              </span>
              <span className="block text-xs text-slate-500 tabular-nums truncate">
                {[t.code, `ID ${bareId}`].filter(Boolean).join(' · ')}
              </span>
            </span>
            <StatusPill tone="neutral">{t.division || 'PWHL'}</StatusPill>
          </li>
        );
      })}
    </ul>
  );
}

const SEASON_COLUMNS = [
  { key: 'seasonId', label: 'ID', sortable: false },
  { key: 'start', label: 'Start', sortable: false, align: 'left' },
  { key: 'end', label: 'End', sortable: false, align: 'left' },
  { key: 'weeks', label: 'Weeks', sortable: false },
];

/** Seasons from pwhl_seasons: id, name, dates, week count; the season on view is marked. */
export function SeasonsTable({ seasons, selectedSeason }) {
  if (seasons.length === 0) return <EmptyState title="No seasons. Run Sync." />;
  const rows = seasons.map(s => ({
    key: s.id,
    name: s.season_name,
    seasonId: s.season_id,
    start: s.start_date || '—',
    end: s.end_date || '—',
    // DH-02: the week map is `weeks` (written by the season sync).
    weeks: Array.isArray(s.weeks) ? s.weeks.length : '—',
    viewing: String(s.season_id) === String(selectedSeason),
  }));
  return (
    <StatTable
      caption="Seasons"
      nameLabel="Season"
      columns={SEASON_COLUMNS}
      rows={rows}
      rowKey={(row) => row.key}
      highlightRow={(row) => row.viewing}
      renderName={(row) => (
        <span className="flex items-center gap-2 whitespace-nowrap">
          <span className="text-sm font-semibold text-[var(--text-primary)]">{row.name}</span>
          {row.viewing && <StatusPill tone="brand">Viewing</StatusPill>}
        </span>
      )}
    />
  );
}
