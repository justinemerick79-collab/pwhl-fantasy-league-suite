import { useState } from 'react';
import { Flag } from 'lucide-react';
import { isLeagueInSeason } from '../../services/leagueStatus';
import ReportSheet from './ReportSheet';
import { CARD, SECTION_TITLE, GOALIE_SCORING, SKATER_SCORING, formatDateTime, formatRuleValue } from './leagueFormat';

// League → League info, for every manager: the league's basic settings, roster settings and scoring (read-only;
// the commissioner edits them in LM Tools). Team name and logo are edited from Roster (roster/EditTeamSheet.jsx).
// "Report or hide" (ReportSheet): report a team or league name or a logo, or hide a team on your own screens.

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

function InfoList({ title, rows }) {
  return (
    <section className={CARD}>
      <h2 className={`${SECTION_TITLE} px-4 pt-4 pb-1`}>{title}</h2>
      <dl>
        {rows.map(r => (
          <div key={r.label} className="flex items-center justify-between gap-3 min-h-[44px] px-4 border-b border-[var(--border-subtle)] last:border-b-0">
            <dt className="text-sm text-slate-600">{r.label}</dt>
            <dd className="text-sm font-semibold tabular-nums text-[var(--text-primary)] text-right">{r.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

export default function LeagueInfoView({ leagueData, leagueId, teams = [], myUid }) {
  const [reporting, setReporting] = useState(false);
  const isCommissioner = Boolean(myUid) && (leagueData.commissionerId || leagueData.ownerId) === myUid;
  const canReport = Boolean(leagueId && myUid) && (teams.some(t => t.ownerId !== myUid) || !isCommissioner);
  const weeks = Number(leagueData.scheduleSettings?.matchupDuration || 1);
  const trade = leagueData.tradeSettings || {};
  const vetoes = trade.enableVetoes !== false;
  const basic = [
    { label: 'League', value: leagueData.name || '' },
    { label: 'Teams', value: leagueData.maxTeams },
    { label: 'Draft', value: leagueData.status === 'drafting' ? 'Live'
      : isLeagueInSeason(leagueData) ? 'Done'
        : leagueData.draftDate ? formatDateTime(leagueData.draftDate) : 'Not set' },
    { label: 'Draft type', value: 'Snake' },
    { label: 'Matchup length', value: plural(weeks, 'week', 'weeks') },
    { label: 'Playoff teams', value: (leagueData.scheduleSettings?.playoffTeams ?? 4) === 0 ? 'No playoffs' : Math.min(leagueData.scheduleSettings?.playoffTeams ?? 4, 8) },
    { label: 'Waivers', value: '48 hours' },
    { label: 'Trade review', value: plural(Number(trade.tradeReviewHours ?? 48), 'hour', 'hours') },
    { label: 'Vetoes to block a trade', value: vetoes ? (trade.vetoThreshold ?? 3) : 'Off' },
  ];

  const r = leagueData.rosterSettings || {};
  const slot = (pos, def) => ({ starters: pos?.starters ?? def.starters, max: pos?.max ?? def.max });
  const f = slot(r.forwards, { starters: 6, max: 10 });
  const d = slot(r.defense, { starters: 4, max: 8 });
  const g = slot(r.goalies, { starters: 1, max: 3 });
  const bench = r.bench ?? 4;
  const roster = [
    { label: 'Forwards', value: `${f.starters} start · ${f.max} max` },
    { label: 'Defense', value: `${d.starters} start · ${d.max} max` },
    { label: 'Goalies', value: `${g.starters} start · ${g.max} max` },
    { label: 'Bench', value: bench },
    { label: 'Roster size', value: f.starters + d.starters + g.starters + bench },
  ];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <div className="lg:col-span-5 flex flex-col gap-6">
        <InfoList title="Settings" rows={basic} />
        <InfoList title="Roster" rows={roster} />
        {canReport && (
          <button
            type="button"
            onClick={() => setReporting(true)}
            className="self-start inline-flex items-center gap-2 min-h-[44px] px-1 text-sm font-medium text-slate-600 hover:text-[var(--text-primary)] cursor-pointer"
          >
            <Flag className="w-4 h-4" aria-hidden="true" />
            Report or hide
          </button>
        )}
      </div>

      <ScoringTable scoringSettings={leagueData.scoringSettings} className="lg:col-span-7" />
      {reporting && (
        <ReportSheet
          leagueId={leagueId}
          leagueName={leagueData.name}
          isCommissioner={isCommissioner}
          teams={teams}
          myUid={myUid}
          onClose={() => setReporting(false)}
        />
      )}
    </div>
  );
}
