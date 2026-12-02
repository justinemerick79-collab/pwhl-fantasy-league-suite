import { Lock } from 'lucide-react';
import { Button } from '../ui/Button';
import { SegmentedControl, Switch } from '../ui/Form';
import { inputClass } from '../ui/styles';
import { CARD, SECTION_TITLE, isValidWeight, toggleSign } from './leagueFormat';

// Commissioner rules form (League → Tools). Every value and setter belongs to League, which saves them
// with handleSaveLeagueSettings exactly as before. Locked (all fields disabled) once a draft is scheduled.
//   roster: [{ key, label, name, starters: { val, set, min, max }, max: { val, set, min, max } }]
//   skaters / goalies: [{ key, label, title?, val, set }]

const SUBTITLE = 'text-sm font-semibold text-[var(--text-primary)]';
const NUMBER_INPUT = `${inputClass} text-center tabular-nums px-2`;

function NumberCell({ label, field, disabled }) {
  return (
    <input
      type="number"
      inputMode="numeric"
      aria-label={label}
      min={field.min}
      max={field.max}
      disabled={disabled}
      value={field.val}
      onChange={e => field.set(e.target.value)}
      className={NUMBER_INPUT}
    />
  );
}

function WeightField({ item, disabled }) {
  const invalid = !isValidWeight(item.val);
  const negative = String(item.val ?? '').trim().startsWith('-');
  const id = `rule-weight-${item.key}`;
  return (
    <div className="flex items-center gap-2 min-h-[44px]">
      <label htmlFor={id} title={item.title} className="flex-1 min-w-0 text-sm text-slate-700">{item.label}</label>
      <button
        type="button"
        disabled={disabled}
        aria-label={`${item.label}: ${negative ? 'make positive' : 'make negative'}`}
        onClick={() => item.set(toggleSign(item.val))}
        className="w-11 h-11 shrink-0 rounded-lg border border-[var(--border-primary)] bg-white text-base font-semibold text-slate-600
          enabled:hover:bg-[var(--bg-surface-alt)] disabled:opacity-50 cursor-pointer"
      >
        ±
      </button>
      <input
        id={id}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        disabled={disabled}
        aria-invalid={invalid || undefined}
        value={item.val}
        onChange={e => item.set(e.target.value)}
        className={`${NUMBER_INPUT} !w-24 shrink-0 ${invalid ? 'border-red-500' : ''}`}
      />
    </div>
  );
}

export default function RulesForm({
  locked,
  saving,
  onSubmit,
  maxTeams,
  matchupWeeksInput,
  setMatchupWeeksInput,
  playoffTeamsInput,
  setPlayoffTeamsInput,
  roster,
  benchSize,
  setBenchSize,
  skaters,
  goalies,
  tradeReviewHours,
  setTradeReviewHours,
  vetoThreshold,
  setVetoThreshold,
  enableVetoes,
  setEnableVetoes,
  notifyAcceptedTrades,
  setNotifyAcceptedTrades,
  isCommissioner,
}) {
  const hasInvalid = [...skaters, ...goalies].some(item => !isValidWeight(item.val));
  const tradeLocked = locked || !isCommissioner;

  return (
    <form onSubmit={onSubmit} className={`${CARD} p-4 flex flex-col gap-6`}>
      <div className="flex flex-col gap-1">
        <h2 className={SECTION_TITLE}>Rules</h2>
        {locked && (
          <p className="flex items-center gap-1.5 text-sm font-medium text-amber-700">
            <Lock className="w-4 h-4 shrink-0" aria-hidden="true" /> Locked: draft is scheduled
          </p>
        )}
      </div>

      <fieldset disabled={locked} className="flex flex-col gap-6 min-w-0 disabled:opacity-70">
        <section className="flex flex-col gap-3">
          <h3 className={SUBTITLE}>Schedule</h3>
          <div className="flex flex-col gap-1.5">
            <span className="text-sm text-slate-700">Matchup length</span>
            <SegmentedControl
              label="Matchup length"
              fullWidth
              options={[{ value: 1, label: '1 week' }, { value: 2, label: '2 weeks' }]}
              value={Number(matchupWeeksInput)}
              onChange={setMatchupWeeksInput}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-sm text-slate-700">Playoff teams</span>
            <SegmentedControl
              label="Playoff teams"
              fullWidth
              options={[4, 6, 8].filter(n => n <= (maxTeams || 8)).map(n => ({ value: n, label: String(n) }))}
              value={Number(playoffTeamsInput)}
              onChange={setPlayoffTeamsInput}
            />
          </div>
        </section>

        <section className="flex flex-col gap-2">
          <h3 className={SUBTITLE}>Roster</h3>
          <table className="w-full max-w-sm border-collapse">
            <thead>
              <tr>
                <th scope="col"><span className="sr-only">Position</span></th>
                <th scope="col" className="pb-1 text-xs font-semibold text-slate-500 text-center">Starters</th>
                <th scope="col" className="pb-1 text-xs font-semibold text-slate-500 text-center">Max</th>
              </tr>
            </thead>
            <tbody>
              {roster.map(row => (
                <tr key={row.key}>
                  <th scope="row" className="pr-3 py-1 text-left text-sm font-semibold text-slate-700 w-16" title={row.name}>
                    {row.label}<span className="sr-only"> ({row.name})</span>
                  </th>
                  <td className="px-1 py-1"><NumberCell label={`${row.name} starters`} field={row.starters} disabled={locked} /></td>
                  <td className="px-1 py-1"><NumberCell label={`${row.name} max`} field={row.max} disabled={locked} /></td>
                </tr>
              ))}
              <tr>
                <th scope="row" className="pr-3 py-1 text-left text-sm font-semibold text-slate-700">Bench</th>
                <td className="px-1 py-1">
                  <NumberCell label="Bench" field={{ val: benchSize, set: setBenchSize, min: 0, max: 15 }} disabled={locked} />
                </td>
                <td />
              </tr>
            </tbody>
          </table>
        </section>

        <section className="flex flex-col gap-1">
          <h3 className={SUBTITLE}>Skater scoring</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6">
            {skaters.map(item => <WeightField key={item.key} item={item} disabled={locked} />)}
          </div>
        </section>

        <section className="flex flex-col gap-1">
          <h3 className={SUBTITLE}>Goalie scoring</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6">
            {goalies.map(item => <WeightField key={item.key} item={item} disabled={locked} />)}
          </div>
        </section>

        <section className="flex flex-col gap-3">
          <h3 className={SUBTITLE}>Trades</h3>
          <div className="flex flex-col gap-1.5">
            <span className="text-sm text-slate-700">Review period</span>
            <SegmentedControl
              label="Review period"
              fullWidth
              options={[
                { value: 0, label: 'None' },
                { value: 24, label: '24 h' },
                { value: 48, label: '48 h' },
                { value: 72, label: '72 h' },
              ]}
              value={Number(tradeReviewHours)}
              onChange={tradeLocked ? () => {} : setTradeReviewHours}
            />
          </div>
          <Switch label="Allow vetoes" checked={enableVetoes} onChange={setEnableVetoes} disabled={tradeLocked} />
          <div className="flex items-center gap-3">
            <label htmlFor="rules-vetoes" className="flex-1 text-sm text-slate-700">Vetoes to block</label>
            <input
              id="rules-vetoes"
              type="number"
              inputMode="numeric"
              min="1"
              max="10"
              value={vetoThreshold}
              onChange={e => setVetoThreshold(e.target.value)}
              disabled={tradeLocked || !enableVetoes}
              className={`${NUMBER_INPUT} !w-24 shrink-0`}
            />
          </div>
          {/* LG-27: left exactly as it was until the CEO decides whether this email is built. */}
          <label className="flex items-center gap-2 text-xs text-gray-700 font-bold cursor-pointer">
            <input
              type="checkbox"
              checked={notifyAcceptedTrades}
              onChange={e => setNotifyAcceptedTrades(e.target.checked)}
              disabled={locked || !isCommissioner}
              className="rounded border-gray-300 text-indigo-600 focus:ring-0"
            />
            <span>Email All Managers When Trade Accepted</span>
          </label>
        </section>
      </fieldset>

      {!locked && (
        <div className="sticky bottom-[calc(64px+env(safe-area-inset-bottom))] md:bottom-4 z-10 -mx-4 px-4 py-3 -mb-4 bg-white border-t border-[var(--border-subtle)] rounded-b-xl flex flex-col gap-1.5">
          {hasInvalid && <p role="alert" className="text-sm text-red-700">Fix the marked values.</p>}
          <Button type="submit" variant="primary" fullWidth loading={saving} disabled={hasInvalid}>
            Save rules
          </Button>
        </div>
      )}
    </form>
  );
}
