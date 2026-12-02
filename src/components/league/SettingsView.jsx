import { Button } from '../ui/Button';
import { isLeagueInSeason } from '../../services/leagueStatus';
import { TextField } from '../ui/Form';
import { CARD, SECTION_TITLE, GOALIE_SCORING, SKATER_SCORING, formatDateTime, formatRuleValue } from './leagueFormat';

// League → Settings, for every manager: my team name, then the league's rules and scoring (read-only).

function ScoringList({ title, fields, values }) {
  return (
    <div className="min-w-0">
      <table className="w-full border-collapse text-left">
        <caption className="text-left text-sm font-semibold text-[var(--text-primary)] px-4 pt-3 pb-1">{title}</caption>
        <thead className="sr-only">
          <tr><th scope="col">Stat</th><th scope="col">Points</th></tr>
        </thead>
        <tbody>
          {fields.map(f => (
            <tr key={f.key} className="border-b border-[var(--border-subtle)] last:border-b-0">
              <th scope="row" className="px-4 py-2.5 text-sm font-normal text-slate-600" title={f.title}>{f.label}</th>
              <td className="px-4 py-2.5 text-right text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                {formatRuleValue(values?.[f.key] ?? f.def)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Read-only scoring for every manager: stat · points, skaters and goalies. */
export function ScoringTable({ scoringSettings, className = '' }) {
  return (
    <section className={`${CARD} ${className}`}>
      <h2 className={`${SECTION_TITLE} px-4 pt-4`}>Scoring</h2>
      <div className="grid grid-cols-1 sm:grid-cols-2 sm:divide-x divide-[var(--border-subtle)] pb-2">
        <ScoringList title="Skaters" fields={SKATER_SCORING} values={scoringSettings?.skaters} />
        <ScoringList title="Goalies" fields={GOALIE_SCORING} values={scoringSettings?.goalies} />
      </div>
    </section>
  );
}

export default function SettingsView({ leagueData, myTeam, teamNameInput, setTeamNameInput, savingTeam, onSaveTeam }) {
  const weeks = Number(leagueData.scheduleSettings?.matchupDuration || 1);
  const rules = [
    { label: 'Matchup length', value: weeks === 1 ? '1 week' : `${weeks} weeks` },
    { label: 'Playoff teams', value: leagueData.scheduleSettings?.playoffTeams || 4 },
    { label: 'Draft', value: leagueData.status === 'drafting' ? 'Live'
      : isLeagueInSeason(leagueData) ? 'Done'
        : leagueData.draftDate ? formatDateTime(leagueData.draftDate) : 'Not set' },
    { label: 'Teams', value: leagueData.maxTeams },
  ];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <div className="lg:col-span-5 flex flex-col gap-6">
        {myTeam && (
          <form onSubmit={onSaveTeam} className={`${CARD} p-4 flex flex-col gap-3`}>
            <h2 className={SECTION_TITLE}>My team</h2>
            <TextField
              label="Team name"
              value={teamNameInput}
              onChange={e => setTeamNameInput(e.target.value)}
              required
              maxLength={30}
              autoComplete="off"
            />
            <Button type="submit" variant="primary" loading={savingTeam} disabled={!teamNameInput.trim()} className="self-start">
              Save
            </Button>
          </form>
        )}

        <section className={CARD}>
          <h2 className={`${SECTION_TITLE} px-4 pt-4 pb-1`}>Rules</h2>
          <dl>
            {rules.map(r => (
              <div key={r.label} className="flex items-center justify-between gap-3 min-h-[44px] px-4 border-b border-[var(--border-subtle)] last:border-b-0">
                <dt className="text-sm text-slate-600">{r.label}</dt>
                <dd className="text-sm font-semibold tabular-nums text-[var(--text-primary)] text-right">{r.value}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>

      <ScoringTable scoringSettings={leagueData.scoringSettings} className="lg:col-span-7" />
    </div>
  );
}
