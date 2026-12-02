import { StatTable } from '../ui/StatTable';
import { EmptyState } from '../ui/States';
import { PlayerNameCell } from './PlayerNameCell';
import { points1, signed1, sortRows } from './format';
import { useSort } from './useSort';

const renderName = (row) => (
  <PlayerNameCell rank={row.rank} pos={row.pos} name={row.name} teamCode={row.teamCode} teamLogo={row.teamLogo} />
);

const LEADER_COLUMNS = [
  { key: 'gp', label: 'GP', title: 'Games played' },
  { key: 'g', label: 'G', title: 'Goals' },
  { key: 'a', label: 'A', title: 'Assists' },
  { key: 'pts', label: 'PTS', title: 'Points', format: (v) => <span className="font-semibold text-[var(--text-primary)]">{v}</span> },
  { key: 'pim', label: 'PIM', title: 'Penalty minutes' },
];

function vorpCell(v) {
  if (v == null) return '—';
  const tone = v > 0 ? 'text-emerald-700' : v < 0 ? 'text-red-700' : 'text-slate-500';
  return <span className={`font-semibold ${tone}`}>{signed1(v)}</span>;
}

const PROJECTION_COLUMNS = [
  {
    key: 'proj',
    label: 'Proj PTS',
    title: 'Projected fantasy points',
    format: (v) => <span className="font-semibold text-[var(--text-primary)]">{points1(v)}</span>,
  },
  { key: 'vorp', label: 'VORP', title: 'Value over replacement player', format: vorpCell },
];

function RankedTable({ rows, columns, caption, emptyTitle }) {
  const [sort, onSort] = useSort();
  if (rows.length === 0) return <EmptyState title={emptyTitle} />;
  return (
    <StatTable
      caption={caption}
      columns={columns}
      rows={sortRows(rows, sort)}
      sortKey={sort.key}
      sortDir={sort.dir}
      onSort={onSort}
      rowKey={(row) => row.key}
      renderName={renderName}
      nameSortKey="name"
    />
  );
}

/** Feed scoring leaders. */
export function LeadersTable({ rows }) {
  return <RankedTable rows={rows} columns={LEADER_COLUMNS} caption="Leaders" emptyTitle="No stats" />;
}

/** Projected fantasy points and VORP. */
export function ProjectionsTable({ rows }) {
  return (
    <RankedTable rows={rows} columns={PROJECTION_COLUMNS} caption="Projections" emptyTitle="No projections. Run Generate." />
  );
}
