import { StatTable } from '../ui/StatTable';
import { EmptyState } from '../ui/States';
import { PlayerNameCell } from './PlayerNameCell';
import { formatTOI, signedInt, sortRows } from './format';
import { useSort } from './useSort';

const strong = (v) => <span className="font-semibold text-[var(--text-primary)]">{v}</span>;

const SKATER_COLUMNS = [
  { key: 'gp', label: 'GP', title: 'Games played' },
  { key: 'g', label: 'G', title: 'Goals' },
  { key: 'a', label: 'A', title: 'Assists' },
  { key: 'pts', label: 'PTS', title: 'Points', format: strong },
  { key: 'pim', label: 'PIM', title: 'Penalty minutes' },
  { key: 'pm', label: '+/-', title: 'Plus/minus', format: signedInt },
  { key: 'ppg', label: 'PPG', title: 'Power-play goals' },
  { key: 'ppa', label: 'PPA', title: 'Power-play assists' },
  { key: 'ppp', label: 'PPP', title: 'Power-play points' },
  { key: 'shg', label: 'SHG', title: 'Short-handed goals' },
  { key: 'sha', label: 'SHA', title: 'Short-handed assists' },
  { key: 'shp', label: 'SHP', title: 'Short-handed points' },
  { key: 'toi', label: 'TOI', title: 'Time on ice', format: formatTOI },
  { key: 'atoi', label: 'ATOI', title: 'Average time on ice', format: formatTOI },
];

const GOALIE_COLUMNS = [
  { key: 'gp', label: 'GP', title: 'Games played' },
  { key: 'w', label: 'W', title: 'Wins', format: strong },
  { key: 'l', label: 'L', title: 'Losses' },
  { key: 'otl', label: 'OTL', title: 'Overtime losses' },
  { key: 'sv', label: 'SV', title: 'Saves' },
  { key: 'ga', label: 'GA', title: 'Goals against' },
  { key: 'toi', label: 'TOI', title: 'Time on ice', format: formatTOI },
  { key: 'atoi', label: 'ATOI', title: 'Average time on ice', format: formatTOI },
];

const renderName = (row) => (
  <PlayerNameCell pos={row.pos} name={row.name} teamCode={row.teamCode} teamLogo={row.teamLogo} />
);

function PlayerStatTable({ rows, columns, caption }) {
  const [sort, onSort] = useSort();
  if (rows.length === 0) return <EmptyState title="No matches" />;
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

/** Skater season stats. rows: view rows built in DataHub (key, name, pos, teamCode, teamLogo, stats). */
export function SkaterTable({ rows }) {
  return <PlayerStatTable rows={rows} columns={SKATER_COLUMNS} caption="Skaters" />;
}

/** Goalie season stats. */
export function GoalieTable({ rows }) {
  return <PlayerStatTable rows={rows} columns={GOALIE_COLUMNS} caption="Goalies" />;
}
