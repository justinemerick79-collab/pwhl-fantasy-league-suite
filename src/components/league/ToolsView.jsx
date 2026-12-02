import { Copy, Lock, Share2, Shuffle } from 'lucide-react';
import { Button } from '../ui/Button';
import { TextField } from '../ui/Form';
import { InlineError } from '../ui/States';
import { TeamAvatar } from '../ui/TeamAvatar';
import { inputClass } from '../ui/styles';
import { formatInviteCode } from '../matchup/matchupFormat';
import { leagueMemberIds } from '../../services/leagueStatus.js';
import { CARD, SECTION_TITLE, formatDateTime } from './leagueFormat';

// League → Tools (commissioner only). Ordered by stage (LG-02): while the league fills, the invite code
// and teams come first; when full, the draft time; the rules form comes after. Display only: every
// save is a League handler.

function canShare() {
  return typeof navigator !== 'undefined' && typeof navigator.share === 'function';
}

function InviteCard({ inviteCode, copied, onCopy }) {
  const sharing = canShare();
  const share = async () => {
    try {
      await navigator.share({ title: 'Jailbreak Fantasy Hockey', text: `Join my league. Invite code: ${inviteCode}` });
    } catch (err) {
      if (err?.name !== 'AbortError') console.error(err);
    }
  };
  return (
    <section className={`${CARD} p-4 text-center`}>
      <h2 className="text-sm font-semibold text-slate-500">Invite code</h2>
      <p className="font-sports text-4xl font-bold tabular-nums tracking-wide text-[var(--text-primary)] mt-1 select-all">
        {formatInviteCode(inviteCode)}
      </p>
      <div className="mt-4 flex gap-2 justify-center">
        <Button variant={sharing ? 'secondary' : 'primary'} onClick={onCopy} className="flex-1 md:flex-none">
          <Copy className="w-4 h-4" aria-hidden="true" /> {copied ? 'Copied' : 'Copy'}
        </Button>
        {sharing && (
          <Button variant="primary" onClick={share} className="flex-1 md:flex-none">
            <Share2 className="w-4 h-4" aria-hidden="true" /> Share
          </Button>
        )}
      </div>
    </section>
  );
}

function CommissionerChip() {
  return (
    <span className="shrink-0 rounded-full border border-[var(--brand-primary-border)] bg-[var(--brand-primary-tint)] px-2 py-0.5 text-xs font-semibold text-[var(--brand-primary-hover)]">
      Commissioner
    </span>
  );
}

function TeamsCard({ teams, leagueData }) {
  const open = Math.max(0, (leagueData.maxTeams || 0) - teams.length);
  return (
    <section className={CARD}>
      <div className="flex items-center justify-between gap-3 px-4 pt-4 pb-2">
        <h2 className={SECTION_TITLE}>Teams</h2>
        <span className="text-sm tabular-nums text-slate-600">{teams.length} of {leagueData.maxTeams} teams</span>
      </div>
      <ul>
        {teams.map(team => (
          <li key={team.id} className="flex items-center gap-3 min-h-[52px] px-4 border-t border-[var(--border-subtle)]">
            <TeamAvatar name={team.teamName} size="sm" />
            <span className="flex-1 min-w-0 truncate text-sm font-semibold text-[var(--text-primary)]">{team.teamName || 'Team'}</span>
            {team.ownerId === leagueData.ownerId && <CommissionerChip />}
          </li>
        ))}
        {Array.from({ length: open }).map((_, i) => (
          <li key={`open-${i}`} className="flex items-center gap-3 min-h-[52px] px-4 border-t border-[var(--border-subtle)]">
            <span className="w-8 h-8 shrink-0 rounded-full border border-dashed border-slate-300" aria-hidden="true" />
            <span className="text-sm text-slate-500">Open slot</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function DraftTimeCard({ isFull, memberCount, maxTeams, draftDate, setDraftDate, activating, activateError, onActivate }) {
  return (
    <form onSubmit={onActivate} className={`${CARD} p-4 flex flex-col gap-3`}>
      <h2 className={SECTION_TITLE}>Draft time</h2>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="tools-draft-date" className="text-sm font-medium text-[var(--text-primary)]">Date and time</label>
        <input
          id="tools-draft-date"
          type="datetime-local"
          value={draftDate}
          onChange={e => setDraftDate(e.target.value)}
          required
          disabled={!isFull}
          className={inputClass}
        />
      </div>
      <InlineError>{activateError}</InlineError>
      <Button type="submit" variant="primary" fullWidth loading={activating} disabled={!isFull}>Set draft</Button>
      <p className="text-xs text-[var(--text-secondary)] tabular-nums">
        {isFull ? 'Rules lock when you set it.' : `${memberCount} of ${maxTeams} teams joined`}
      </p>
    </form>
  );
}

function DraftScheduledCard({ draftDate, onUnschedule }) {
  return (
    <section className={`${CARD} p-4 flex items-center gap-3`}>
      <div className="flex-1 min-w-0">
        <h2 className="text-sm font-semibold text-slate-500">Draft</h2>
        <p className="text-base font-semibold text-[var(--text-primary)]">{formatDateTime(draftDate)}</p>
      </div>
      <Button variant="secondary" onClick={onUnschedule}>Unschedule</Button>
    </section>
  );
}

function DraftOrderCard({ leagueData, teams, isDraftScheduled, randomizing, onRandomize }) {
  const order = leagueData.draftOrder || leagueMemberIds(leagueData);
  return (
    <section className={CARD}>
      <div className="flex items-center justify-between gap-3 px-4 pt-4 pb-2">
        <h2 className={SECTION_TITLE}>Draft order</h2>
        {isDraftScheduled && (
          <span className="inline-flex items-center gap-1 text-sm font-medium text-slate-600">
            <Lock className="w-4 h-4" aria-hidden="true" /> Locked
          </span>
        )}
      </div>
      <ol>
        {order.map((uid, idx) => {
          const team = teams.find(t => t.ownerId === uid);
          return (
            <li key={uid} className="flex items-center gap-3 min-h-[44px] px-4 border-t border-[var(--border-subtle)]">
              <span className="w-6 shrink-0 text-right text-sm font-semibold tabular-nums text-slate-500">{idx + 1}</span>
              <span className={`flex-1 min-w-0 truncate text-sm ${team ? 'font-semibold text-[var(--text-primary)]' : 'text-slate-500'}`}>
                {team ? team.teamName : 'Open slot'}
              </span>
              {uid === leagueData.ownerId && <CommissionerChip />}
            </li>
          );
        })}
      </ol>
      {!isDraftScheduled && (
        <div className="px-4 pb-4 pt-2">
          <Button variant="secondary" fullWidth loading={randomizing} onClick={onRandomize}>
            {!randomizing && <Shuffle className="w-4 h-4" aria-hidden="true" />} Shuffle
          </Button>
        </div>
      )}
    </section>
  );
}

function LeagueNameCard({ leagueData, leagueNameInput, setLeagueNameInput, setLeagueNameStatus, saving, status, onSave }) {
  const error = status && status !== 'saved' ? status : '';
  return (
    <form onSubmit={onSave} className={`${CARD} p-4 flex flex-col gap-3`}>
      <TextField
        label="League name"
        value={leagueNameInput}
        onChange={e => { setLeagueNameInput(e.target.value); setLeagueNameStatus(''); }}
        maxLength={60}
        autoComplete="off"
        error={error}
      />
      <div className="flex items-center gap-3">
        <Button
          type="submit"
          variant="secondary"
          loading={saving}
          disabled={!leagueNameInput.trim() || leagueNameInput.trim() === leagueData.name}
        >
          Save
        </Button>
        {status === 'saved' && <span role="status" className="text-sm font-medium text-emerald-700">Saved</span>}
      </div>
    </form>
  );
}

export default function ToolsView({
  leagueData,
  teams,
  isPending,
  isDraftUnderway,
  isFull,
  isDraftScheduled,
  memberCount,
  draftDate,
  setDraftDate,
  activating,
  activateError,
  onActivate,
  onUnschedule,
  randomizing,
  onRandomize,
  leagueNameInput,
  setLeagueNameInput,
  setLeagueNameStatus,
  savingLeagueName,
  leagueNameStatus,
  onSaveLeagueName,
  inviteCopied,
  onCopyInvite,
  onDeleteLeague,
  rulesForm,
}) {
  const filling = isPending && !isFull;
  const canSchedule = isPending && !isDraftUnderway;

  const invite = <InviteCard key="invite" inviteCode={leagueData.inviteCode} copied={inviteCopied} onCopy={onCopyInvite} />;
  const teamsCard = <TeamsCard key="teams" teams={teams} leagueData={leagueData} />;
  const draftTime = canSchedule && (isDraftScheduled
    ? <DraftScheduledCard key="draft" draftDate={leagueData.draftDate} onUnschedule={onUnschedule} />
    : (
      <DraftTimeCard
        key="draft"
        isFull={isFull}
        memberCount={memberCount}
        maxTeams={leagueData.maxTeams}
        draftDate={draftDate}
        setDraftDate={setDraftDate}
        activating={activating}
        activateError={activateError}
        onActivate={onActivate}
      />
    ));
  // Draft order matters only before the draft is done; shuffling stops once it is scheduled or running.
  const draftOrder = isPending ? (
    <DraftOrderCard
      key="order"
      leagueData={leagueData}
      teams={teams}
      isDraftScheduled={isDraftScheduled || isDraftUnderway}
      randomizing={randomizing}
      onRandomize={onRandomize}
    />
  ) : null;
  const leagueName = (
    <LeagueNameCard
      key="name"
      leagueData={leagueData}
      leagueNameInput={leagueNameInput}
      setLeagueNameInput={setLeagueNameInput}
      setLeagueNameStatus={setLeagueNameStatus}
      saving={savingLeagueName}
      status={leagueNameStatus}
      onSave={onSaveLeagueName}
    />
  );

  // Stage order. While filling: invite + teams first. Otherwise: draft time first, teams near the end.
  const first = filling ? [invite, teamsCard, draftTime] : [draftTime];
  const later = filling ? [] : [teamsCard];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <div className="lg:col-span-5 flex flex-col gap-6">
        {first.filter(Boolean)}
        {draftOrder}
        {leagueName}
        {later}
      </div>
      <div className="lg:col-span-7 flex flex-col gap-6">
        {rulesForm}
        <section className={`${CARD} p-4`}>
          <button
            type="button"
            onClick={onDeleteLeague}
            className="w-full md:w-auto min-h-[44px] px-4 rounded-lg border border-red-200 bg-white text-sm font-semibold text-red-700
              hover:bg-red-50 active:scale-[0.98] transition-colors cursor-pointer"
          >
            Delete league
          </button>
        </section>
      </div>
    </div>
  );
}
