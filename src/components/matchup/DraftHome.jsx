import { useState } from 'react';
import { Calendar, Copy, Share2 } from 'lucide-react';
import { Button } from '../ui/Button';
import { Countdown } from '../ui/Countdown';
import { TextField } from '../ui/Form';
import LeagueTeamsList from '../shared/LeagueTeamsList';
import { userErrorMessage } from '../../services/userErrors';
import { formatInviteCode, formatShortDate, formatTime } from './matchupFormat';

// The first tab before the draft is done ("Draft"): one card per stage, then who has joined.
// stage: a pre-draft stage from leagueStage.js — 'filling' | 'unscheduled' | 'scheduled' | 'lobby' | 'drafting'.
// Display only, apart from the draft-time form's own input state: every action is a handler from Matchup.

const WHITE_CARD = 'rounded-xl border border-[var(--border-primary)] bg-white p-4 md:p-6';
const INK_CARD = 'rounded-2xl bg-[var(--brand-ink)] text-white p-4 md:p-6';
const TITLE = 'font-sports text-2xl font-bold leading-tight';

function canShare() {
  return typeof navigator !== 'undefined' && typeof navigator.share === 'function';
}

/** A Date as the value of a datetime-local input ("2026-12-06T19:00"), in local time. */
function toLocalInput(date) {
  if (!date) return '';
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function InviteCard({ inviteCode, onCopyInvite }) {
  const sharing = canShare();
  const share = async () => {
    try {
      await navigator.share({ title: 'Jailbreak Fantasy Hockey', text: `Join my league. Invite code: ${inviteCode}` });
    } catch (err) {
      if (err?.name !== 'AbortError') console.error(err);
    }
  };
  return (
    <section className={`${WHITE_CARD} text-center`} aria-label="Invite code">
      <h2 className="text-sm font-semibold text-slate-500">Invite code</h2>
      <p className="font-sports text-4xl font-bold tabular-nums tracking-wide text-[var(--text-primary)] mt-1">
        {formatInviteCode(inviteCode)}
      </p>
      <div className="mt-4 flex gap-2 justify-center">
        <Button variant={sharing ? 'secondary' : 'primary'} onClick={onCopyInvite} className="flex-1 md:flex-none">
          <Copy className="w-4 h-4" aria-hidden="true" /> Copy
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

/** Commissioner's draft time: datetime-local + "Set draft". `onSetDraft(Date)` resolves when saved. */
function DraftTimeForm({ now, initial, onSetDraft, onCancel }) {
  const [value, setValue] = useState(() => toLocalInput(initial));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (!value) { setError('Pick a date and time.'); return; }
    const when = new Date(value);
    if (Number.isNaN(when.getTime())) { setError('Pick a date and time.'); return; }
    if (now && when.getTime() <= new Date(now).getTime()) { setError('Pick a future time.'); return; }
    setError('');
    setSaving(true);
    try {
      await onSetDraft(when);
      onCancel?.();
    } catch (err) {
      console.error('Failed to set draft time:', err);
      setError(userErrorMessage(err, "Couldn't set the draft. Try again."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="mt-4 flex flex-col gap-3">
      <TextField
        type="datetime-local"
        label="Date and time"
        value={value}
        min={toLocalInput(now)}
        onChange={(e) => { setValue(e.target.value); setError(''); }}
        error={error}
      />
      <div className="flex flex-col md:flex-row gap-2">
        <Button type="submit" variant="primary" loading={saving} className="w-full md:w-auto">Set draft</Button>
        {onCancel && <Button variant="ghost" onClick={onCancel} className="w-full md:w-auto">Cancel</Button>}
      </div>
    </form>
  );
}

function TeamsSection({ teams, maxTeams, commissionerId, myUid, joined }) {
  return (
    <section aria-label="Teams">
      <div className="flex items-baseline justify-between gap-3 mb-2 px-1">
        <h2 className="text-lg font-semibold text-[var(--text-primary)]">Teams</h2>
        <span className="text-sm text-slate-500 tabular-nums">{joined} of {maxTeams} teams</span>
      </div>
      <LeagueTeamsList teams={teams} maxTeams={maxTeams} commissionerId={commissionerId} myUid={myUid} />
    </section>
  );
}

export default function DraftHome({
  stage,
  inviteCode,
  onCopyInvite,
  teams = [],
  memberCount = 0,
  maxTeams = 0,
  commissionerId,
  myUid,
  isCommissioner = false,
  now,
  draftDate,
  draftOpen = false,
  onSetDraft,
  onOpenDetails,
  onGoToDraft,
  onRankPlayers,
  showTestLobby = false,
}) {
  const [editingTime, setEditingTime] = useState(false);
  const teamsSection = (
    <TeamsSection teams={teams} maxTeams={maxTeams} commissionerId={commissionerId} myUid={myUid} joined={memberCount} />
  );

  if (stage === 'filling') {
    return (
      <div className="flex flex-col gap-4">
        <InviteCard inviteCode={inviteCode} onCopyInvite={onCopyInvite} />
        {isCommissioner && (
          <div className="flex flex-col items-stretch md:items-start gap-1">
            <Button variant="secondary" disabled className="w-full md:w-auto">
              <Calendar className="w-4 h-4" aria-hidden="true" /> Set draft time
            </Button>
            <p className="text-xs text-slate-500 tabular-nums px-1">{memberCount} of {maxTeams} teams joined</p>
          </div>
        )}
        {teamsSection}
      </div>
    );
  }

  if (stage === 'unscheduled') {
    return (
      <div className="flex flex-col gap-4">
        <section className={WHITE_CARD}>
          <h2 className={TITLE}>{isCommissioner ? 'Draft time' : 'The commissioner will set the draft'}</h2>
          {isCommissioner && <DraftTimeForm now={now} onSetDraft={onSetDraft} />}
          {isCommissioner && showTestLobby && (
            <Button variant="ghost" onClick={onOpenDetails} className="mt-2 w-full md:w-auto">Draft</Button>
          )}
        </section>
        {teamsSection}
      </div>
    );
  }

  if (stage === 'scheduled') {
    return (
      <div className="flex flex-col gap-4">
        <section className={WHITE_CARD}>
          <h2 className={TITLE}>Draft</h2>
          <p className="text-sm text-slate-500 mt-1">{formatShortDate(draftDate)} · {formatTime(draftDate)}</p>
          <Countdown target={new Date(draftDate)} now={now} size="lg" className="mt-3 text-[var(--text-primary)]" />
          {editingTime ? (
            <DraftTimeForm now={now} initial={draftDate} onSetDraft={onSetDraft} onCancel={() => setEditingTime(false)} />
          ) : (
            <div className="mt-4 flex flex-col md:flex-row gap-2">
              <Button variant="secondary" onClick={onRankPlayers} className="w-full md:w-auto">Rank players</Button>
              <Button variant="ghost" onClick={onOpenDetails} className="w-full md:w-auto">Details</Button>
              {isCommissioner && (
                <Button variant="ghost" onClick={() => setEditingTime(true)} className="w-full md:w-auto">Change time</Button>
              )}
            </div>
          )}
        </section>
        {teamsSection}
      </div>
    );
  }

  if (stage === 'lobby' || stage === 'drafting') {
    const live = stage === 'drafting';
    return (
      <section className={INK_CARD}>
        <h2 className={TITLE}>{live ? 'Draft live' : draftOpen ? 'Draft room open' : 'Draft starts soon'}</h2>
        {!live && !draftOpen && draftDate && (
          <Countdown target={new Date(draftDate)} now={now} size="lg" className="mt-2 text-[var(--brand-highlight)]" />
        )}
        <Button variant="primary" size="lg" fullWidth onClick={onGoToDraft} className="mt-4">Go to draft</Button>
      </section>
    );
  }

  return null;
}
