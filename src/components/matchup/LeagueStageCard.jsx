import { Calendar, Copy, Share2, Users } from 'lucide-react';
import { Button } from '../ui/Button';
import { Countdown } from '../ui/Countdown';
import { formatInviteCode, formatShortDate, formatTime } from './matchupFormat';

// One card for every stage before the season (fantasy-patterns.md → "League lifecycle screens").
// stage: 'waiting' | 'unscheduled' | 'scheduled' | 'soon' | 'live' | 'preseason'.
// Display only: every action is a handler from Matchup.

const WHITE_CARD = 'rounded-xl border border-[var(--border-primary)] bg-white p-4 md:p-6';
const INK_CARD = 'rounded-2xl bg-[var(--brand-ink)] text-white p-4 md:p-6';
const TITLE = 'font-sports text-2xl font-bold leading-tight';

function canShare() {
  return typeof navigator !== 'undefined' && typeof navigator.share === 'function';
}

function StageIcon({ children }) {
  return (
    <span className="w-11 h-11 shrink-0 rounded-xl bg-[var(--brand-primary-tint)] text-[var(--brand-primary-hover)] flex items-center justify-center" aria-hidden="true">
      {children}
    </span>
  );
}

export default function LeagueStageCard({
  stage,
  memberCount = 0,
  maxTeams = 0,
  inviteCode,
  onCopyInvite,
  isCommissioner = false,
  onScheduleDraft,
  showTestLobby = false,
  draftDate,
  now,
  draftOpen = false,
  onOpenDetails,
  onGoToDraft,
  seasonStart,
  onViewRoster,
}) {
  if (stage === 'waiting') {
    const share = async () => {
      try {
        await navigator.share({ title: 'Jailbreak Fantasy Hockey', text: `Join my league. Invite code: ${inviteCode}` });
      } catch (err) {
        if (err?.name !== 'AbortError') console.error(err);
      }
    };
    const sharing = canShare();
    return (
      <section className={WHITE_CARD}>
        <div className="flex items-center gap-3">
          <StageIcon><Users className="w-5 h-5" /></StageIcon>
          <div className="min-w-0">
            <h2 className={TITLE}>Waiting for teams</h2>
            <p className="text-sm text-slate-500 tabular-nums">{memberCount} of {maxTeams} teams</p>
          </div>
        </div>
        <div className="mt-6 text-center">
          <p className="text-xs font-semibold text-slate-500">Invite code</p>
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
        </div>
      </section>
    );
  }

  if (stage === 'unscheduled') {
    return (
      <section className={WHITE_CARD}>
        <div className="flex items-center gap-3">
          <StageIcon><Calendar className="w-5 h-5" /></StageIcon>
          <h2 className={TITLE}>{isCommissioner ? 'Set your draft time' : 'The commissioner will set the draft'}</h2>
        </div>
        {isCommissioner && (
          <div className="mt-4 flex flex-col md:flex-row gap-2">
            <Button variant="primary" onClick={onScheduleDraft} className="w-full md:w-auto">Schedule draft</Button>
            {showTestLobby && (
              <Button variant="secondary" onClick={onOpenDetails} className="w-full md:w-auto">Draft</Button>
            )}
          </div>
        )}
      </section>
    );
  }

  if (stage === 'scheduled') {
    return (
      <section className={WHITE_CARD}>
        <h2 className={TITLE}>Draft</h2>
        <p className="text-sm text-slate-500 mt-1">{formatShortDate(draftDate)} · {formatTime(draftDate)}</p>
        <Countdown target={new Date(draftDate)} now={now} size="lg" className="mt-3 text-[var(--text-primary)]" />
        <div className="mt-4 flex flex-col md:flex-row gap-2">
          <Button variant="ghost" onClick={onOpenDetails} className="w-full md:w-auto">Details</Button>
          {isCommissioner && (
            <Button variant="secondary" onClick={onScheduleDraft} className="w-full md:w-auto">Settings</Button>
          )}
        </div>
      </section>
    );
  }

  if (stage === 'soon' || stage === 'live') {
    const live = stage === 'live';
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

  if (stage === 'preseason') {
    return (
      <section className={WHITE_CARD}>
        <div className="flex items-center gap-3">
          <StageIcon><Calendar className="w-5 h-5" /></StageIcon>
          <h2 className={TITLE}>{seasonStart ? `Season starts ${formatShortDate(seasonStart)}` : 'Season not started'}</h2>
        </div>
        {onViewRoster && (
          <Button variant="secondary" onClick={onViewRoster} className="mt-4 w-full md:w-auto">View roster</Button>
        )}
      </section>
    );
  }

  return null;
}
