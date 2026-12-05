import { useState } from 'react';
import { Lock, Minus, Pencil, Plus, Shuffle, UserMinus } from 'lucide-react';
import { Button, IconButton } from '../ui/Button';
import { TextField } from '../ui/Form';
import { InlineError } from '../ui/States';
import { TeamAvatar } from '../ui/TeamAvatar';
import { inputClass } from '../ui/styles';
import { leagueMemberIds } from '../../services/leagueStatus.js';
import { CARD, SECTION_TITLE, formatDateTime } from './leagueFormat';
import InviteCard from './InviteCard';
import PlayoffSettingsCard from './PlayoffSettingsCard';
import { MAX_LEAGUE_TEAMS, MIN_LEAGUE_TEAMS } from '../../services/playoffBracket';
import { ownerFullName } from '../../services/ownerName';
import OwnerNameSheet from './OwnerNameSheet';

// League → Tools (commissioner only). Ordered by stage (LG-02): while the league fills, the invite code
// and teams come first; when full, the draft time; the rules form comes after. Display only: every
// save is a League handler.

function CommissionerChip() {
  return (
    <span className="shrink-0 rounded-full border border-[var(--brand-primary-border)] bg-[var(--brand-primary-tint)] px-2 py-0.5 text-xs font-semibold text-[var(--brand-primary-hover)]">
      Commissioner
    </span>
  );
}

// A team's logo and name; tapping it opens the team's roster tray (TeamRosterSheet) when `onOpenTeam` is given.
function TeamButton({ team, onOpenTeam, showAvatar = true, showOwner = false }) {
  const owner = showOwner ? ownerFullName(team) : '';
  const content = (
    <>
      {showAvatar && <TeamAvatar name={team.teamName} logo={team.logo} size="sm" />}
      <span className="flex-1 min-w-0 flex flex-col">
        <span className="truncate text-sm font-semibold text-[var(--text-primary)]">{team.teamName || 'Team'}</span>
        {showOwner && (
          <span className={`truncate text-xs ${owner ? 'text-[var(--text-secondary)]' : 'text-slate-400 italic'}`}>
            {owner || 'No owner name'}
          </span>
        )}
      </span>
    </>
  );
  if (!onOpenTeam) return content;
  return (
    <button
      type="button"
      onClick={() => onOpenTeam(team)}
      aria-label={`${team.teamName || 'Team'} roster`}
      className="flex-1 min-w-0 min-h-[44px] flex items-center gap-3 text-left cursor-pointer rounded-lg hover:bg-[var(--bg-surface-alt)]"
    >
      {content}
    </button>
  );
}

const STEP_BUTTON = 'border border-[var(--border-primary)] bg-white disabled:opacity-40 disabled:cursor-default disabled:hover:bg-white';

// Team slots (4–12) and removing a team: only before the draft is scheduled (functions/leagueManager.js).
// `lockText` says why editing is off; null = editable.
function TeamsCard({ leagueId, teams, leagueData, lockText, saving, onChangeCount, onRemoveTeam, onOpenTeam, onOwnerNameSaved }) {
  const [editingOwner, setEditingOwner] = useState(null); // the team whose owner name is being entered
  const maxTeams = leagueData.maxTeams || 0;
  const open = Math.max(0, maxTeams - teams.length);
  const commissionerId = leagueData.commissionerId || leagueData.ownerId;
  const editable = !lockText && Boolean(onChangeCount);
  const minSlots = Math.max(MIN_LEAGUE_TEAMS, teams.length);
  const hint = lockText || (teams.length > MIN_LEAGUE_TEAMS && maxTeams <= teams.length ? `Remove a team to go below ${teams.length}.` : '');
  return (
    <section className={CARD}>
      <div className="flex items-center justify-between gap-3 px-4 pt-4 pb-2">
        <h2 className={SECTION_TITLE}>Teams</h2>
        <span className="text-sm tabular-nums text-slate-600">{teams.length} of {maxTeams} teams</span>
      </div>
      <div className="flex items-center gap-3 px-4 pb-3">
        <span className="flex-1 text-sm font-medium text-[var(--text-primary)]">Team slots</span>
        <IconButton
          label="Remove a team slot"
          className={STEP_BUTTON}
          disabled={!editable || saving || maxTeams <= minSlots}
          onClick={() => onChangeCount(maxTeams - 1)}
        >
          <Minus className="w-4 h-4" aria-hidden="true" />
        </IconButton>
        <span className="w-6 text-center text-base font-semibold tabular-nums" aria-live="polite">{maxTeams}</span>
        <IconButton
          label="Add a team slot"
          className={STEP_BUTTON}
          disabled={!editable || saving || maxTeams >= MAX_LEAGUE_TEAMS}
          onClick={() => onChangeCount(maxTeams + 1)}
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
        </IconButton>
      </div>
      {hint && <p className="px-4 pb-3 -mt-1 text-xs text-[var(--text-secondary)]">{hint}</p>}
      <ul>
        {teams.map(team => {
          const isCommissioner = team.ownerId === commissionerId;
          return (
            <li key={team.id} className="flex items-center gap-3 min-h-[52px] px-4 border-t border-[var(--border-subtle)]">
              <TeamButton team={team} onOpenTeam={onOpenTeam} showOwner={!team.isBot} />
              {isCommissioner && <CommissionerChip />}
              {!team.isBot && (
                <IconButton label={`Edit owner name for ${team.teamName || 'team'}`} className="-mr-1" onClick={() => setEditingOwner(team)}>
                  <Pencil className="w-4 h-4" aria-hidden="true" />
                </IconButton>
              )}
              {editable && !isCommissioner && (
                <IconButton
                  label={`Remove ${team.teamName || 'team'}`}
                  className="-mr-2 text-red-600 hover:bg-red-50 hover:text-red-700 disabled:opacity-40"
                  disabled={saving}
                  onClick={() => onRemoveTeam(team)}
                >
                  <UserMinus className="w-5 h-5" aria-hidden="true" />
                </IconButton>
              )}
            </li>
          );
        })}
        {Array.from({ length: open }).map((_, i) => (
          <li key={`open-${i}`} className="flex items-center gap-3 min-h-[52px] px-4 border-t border-[var(--border-subtle)]">
            <span className="w-8 h-8 shrink-0 rounded-full border border-dashed border-slate-300" aria-hidden="true" />
            <span className="text-sm text-slate-500">Open slot</span>
          </li>
        ))}
      </ul>
      {editingOwner && (
        <OwnerNameSheet
          leagueId={leagueId}
          team={editingOwner}
          onClose={() => setEditingOwner(null)}
          onSaved={onOwnerNameSaved}
        />
      )}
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

function DraftOrderCard({ leagueData, teams, isDraftScheduled, randomizing, onRandomize, onOpenTeam }) {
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
              {team ? (
                <TeamButton team={team} onOpenTeam={onOpenTeam} showAvatar={false} />
              ) : (
                <span className="flex-1 min-w-0 truncate text-sm text-slate-500">Open slot</span>
              )}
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
  leagueId,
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
  teamsSaving,
  onChangeTeamCount,
  onRemoveTeam,
  playoffSaving,
  onSavePlayoffTeams,
  rulesForm,
  onOpenTeam,
  onOwnerNameSaved,
}) {
  const filling = isPending && !isFull;
  const canSchedule = isPending && !isDraftUnderway;

  const invite = <InviteCard key="invite" inviteCode={leagueData.inviteCode} copied={inviteCopied} onCopy={onCopyInvite} />;
  // Teams can change until the draft is scheduled; playoffs until the draft is done (functions/leagueManager.js).
  const teamsLockText = !isPending || isDraftUnderway ? 'Teams are locked once the draft starts.'
    : isDraftScheduled ? 'Unschedule the draft to change teams.' : null;
  const teamsCard = (
    <TeamsCard
      key="teams"
      leagueId={leagueId}
      teams={teams}
      leagueData={leagueData}
      lockText={teamsLockText}
      saving={teamsSaving}
      onChangeCount={onChangeTeamCount}
      onRemoveTeam={onRemoveTeam}
      onOpenTeam={onOpenTeam}
      onOwnerNameSaved={onOwnerNameSaved}
    />
  );
  const savedPlayoffTeams = Math.min(leagueData.scheduleSettings?.playoffTeams ?? 4, 8);
  const playoffsCard = (
    <PlayoffSettingsCard
      key={`playoffs-${savedPlayoffTeams}-${leagueData.maxTeams}`}
      maxTeams={leagueData.maxTeams}
      savedTeams={savedPlayoffTeams}
      locked={!isPending}
      saving={playoffSaving}
      onSave={onSavePlayoffTeams}
    />
  );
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
      onOpenTeam={onOpenTeam}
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
        {playoffsCard}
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
