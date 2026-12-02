import { SearchField, SegmentedControl } from '../ui/Form';
import { selectClass } from './format';

const POSITION_OPTIONS = [
  { value: 'all', label: 'All' },
  { value: 'F', label: 'F' },
  { value: 'D', label: 'D' },
  { value: 'G', label: 'G' },
];

/**
 * Search + team + position, shared by Players, Leaders and Projections.
 * teams: [{ id, value, label }] — value is the bare feed team id (see bareTeamId in DataHub).
 */
export function FilterBar({ search, onSearch, team, onTeam, teams, position, onPosition, showPosition = true }) {
  return (
    <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2">
      <SearchField
        value={search}
        onChange={onSearch}
        label="Search players"
        placeholder="Search players"
        className="sm:flex-1 sm:min-w-[12rem]"
      />
      <select aria-label="Team" className={selectClass} value={team} onChange={e => onTeam(e.target.value)}>
        <option value="all">All teams</option>
        {teams.map(t => <option key={t.id} value={t.value}>{t.label}</option>)}
      </select>
      {showPosition && (
        <SegmentedControl
          fullWidth
          className="sm:w-auto sm:flex-none"
          label="Position"
          value={position}
          onChange={onPosition}
          options={POSITION_OPTIONS}
        />
      )}
    </div>
  );
}
