import { track } from '../../services/analytics';
import { Copy, Trophy } from 'lucide-react';
import { Button, IconButton } from '../ui/Button';
import { Countdown } from '../ui/Countdown';
import { StatusPill } from '../ui/StatusPill';
import { TeamAvatar } from '../ui/TeamAvatar';
import { Skeleton } from '../ui/States';
import { useToast } from '../../contexts/FeedbackContext';
import { homeCardState, ordinal } from '../../services/homeCard';
import { formatInviteCode, formatPoints, formatRecord, formatShortDate } from '../matchup/matchupFormat';
import { useLeagueCard } from './useLeagueCard';
import { useLiveDay } from '../../hooks/useLiveStats';
import { getPSTDateStr } from '../../services/leagueService';

// One league on Home (CEO, 2026-12-02): my team, the league, and what matters at its stage
// (services/homeCard.js decides which). Matchup and Roster links on every card; Matchup is greyed, with the reason,
// when there is no matchup to show. A live draft adds "Go to draft".

function Score({ value, leading }) {
  return (
    <span className={`font-sports font-black tabular-nums text-4xl leading-none ${leading ? 'text-[var(--brand-highlight)]' : 'text-white'}`}>
      {value == null ? '–' : formatPoints(value)}
    </span>
  );
}

function Scoreboard({ s, live }) {
  const both = s.myScore != null && s.oppScore != null;
  const label = [s.playoffLabel || (s.week ? `Week ${s.week}` : ''), s.final ? 'Final' : ''].filter(Boolean).join(' · ');
  return (
    <div className="rounded-lg bg-[var(--brand-ink)] text-white px-3 py-3 flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium text-white/80">{label}</p>
        {live && <StatusPill tone="live">LIVE</StatusPill>}
      </div>
      {s.myScore == null && s.oppScore == null ? (
        // No points yet this week (liveScore is written when the first day's points land).
        <p className="text-lg font-semibold truncate">vs {s.opponent?.teamName || 'Opponent'}</p>
      ) : (
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0 flex flex-col gap-1">
          <Score value={s.myScore} leading={both && s.myScore > s.oppScore} />
          <span className="text-sm text-white/80 truncate">You</span>
        </div>
        <div className="min-w-0 flex flex-col items-end gap-1 text-right">
          <Score value={s.oppScore} leading={both && s.oppScore > s.myScore} />
          <span className="text-sm text-white/80 truncate max-w-full">{s.opponent?.teamName || 'Opponent'}</span>
        </div>
      </div>
      )}
    </div>
  );
}

function Body({ s, now, live, onCopyInvite }) {
  switch (s.kind) {
    case 'filling':
      return (
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-2xl font-bold tabular-nums">{s.joined} of {s.maxTeams}</p>
            <p className="text-sm text-[var(--text-secondary)]">teams joined</p>
          </div>
          {s.inviteCode && (
            <div className="flex items-center gap-1">
              <span className="font-sports text-lg font-bold tabular-nums tracking-wide">{formatInviteCode(s.inviteCode)}</span>
              <IconButton label="Copy invite code" onClick={onCopyInvite}><Copy className="w-5 h-5" aria-hidden="true" /></IconButton>
            </div>
          )}
        </div>
      );
    case 'unscheduled':
      return <p className="text-base font-semibold">{s.isCommissioner ? 'Set the draft time' : 'Waiting for the draft time'}</p>;
    case 'scheduled':
    case 'lobby':
      return (
        <div className="flex flex-col gap-1">
          <p className="text-sm text-[var(--text-secondary)]">
            {s.kind === 'lobby' ? 'Draft starts soon' : `Draft ${formatShortDate(s.draftDate?.toDate ? s.draftDate.toDate() : s.draftDate)}`}
          </p>
          <Countdown target={s.draftDate?.toMillis ? s.draftDate.toMillis() : Date.parse(s.draftDate)} now={now} />
        </div>
      );
    case 'drafting':
      return (
        <div className="flex flex-col items-start gap-2">
          <StatusPill tone="live">Draft live</StatusPill>
          <p className="text-xl font-bold">{s.myTurn ? "You're up" : s.pick ? `Pick ${s.pick}` : 'Draft is live'}</p>
        </div>
      );
    case 'preseason':
      return (
        <div className="flex items-center gap-3">
          {s.opponent && <TeamAvatar name={s.opponent.teamName} logo={s.opponent.logo} size="sm" />}
          <div className="min-w-0">
            <p className="text-base font-semibold truncate">{s.opponent ? `Week 1 vs ${s.opponent.teamName}` : 'Season starts soon'}</p>
            {s.startDate && <p className="text-sm text-[var(--text-secondary)]">Starts {formatShortDate(s.startDate)}</p>}
          </div>
        </div>
      );
    case 'matchup':
      return <Scoreboard s={s} live={live} />;
    case 'bye':
      return <p className="text-base font-semibold">{s.playoff ? 'Playoff bye' : 'Bye this week'}</p>;
    case 'off_week':
      return <p className="text-base font-semibold">No PWHL games this week</p>;
    case 'eliminated':
      return <p className="text-base font-semibold">Out of the playoffs</p>;
    case 'complete':
      return s.isChampion ? (
        <p className="flex items-center gap-2 text-xl font-bold">
          <Trophy className="w-6 h-6 text-amber-500" aria-hidden="true" /> Champion
        </p>
      ) : (
        <div>
          <p className="text-base font-semibold">Season over{s.place ? ` · ${s.place}` : ''}</p>
          {s.champion && <p className="text-sm text-[var(--text-secondary)] truncate">Champion: {s.champion.teamName}</p>}
        </div>
      );
    default:
      return null;
  }
}

function LinkButton({ label, reason, enabled, onClick }) {
  return (
    <button
      type="button"
      onClick={enabled ? onClick : undefined}
      aria-disabled={!enabled}
      className={`flex-1 min-h-[44px] px-3 py-1.5 rounded-lg border text-sm font-semibold flex flex-col items-center justify-center
        ${enabled
          ? 'bg-white border-[var(--border-primary)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-alt)] cursor-pointer'
          : 'bg-[var(--bg-surface-alt)] border-transparent text-slate-400 cursor-default'}`}
    >
      <span>{label}</span>
      {!enabled && reason && <span className="text-xs font-medium text-slate-500">{reason}</span>}
    </button>
  );
}

export default function LeagueCard({ league: initialLeague, uid, now: globalNow, onOpen }) {
  const toast = useToast();
  const { league, teams, matchups, seasonWeeks, draft, now, loading } = useLeagueCard(initialLeague, globalNow, uid);
  const s = homeCardState({ league, uid, teams, matchups, seasonWeeks, draft, now });
  // LIVE while today's games are being played (daily_game_stats/{today}.status), on a week not yet settled.
  const liveDay = useLiveDay(s.kind === 'matchup' && !s.final ? getPSTDateStr(now) : null);
  const live = liveDay?.status === 'live';
  const team = s.myTeam;
  const inSeason = !['filling', 'unscheduled', 'scheduled', 'lobby', 'drafting'].includes(s.stage);
  const sub = [league.name, inSeason && team ? formatRecord(team) : '', inSeason && s.rank ? ordinal(s.rank) : ''].filter(Boolean).join(' · ');
  const open = (tab) => {
    track('home_card_tap', { league_id: league.id, target: tab, stage: s.stage });
    onOpen(league.id, league.name, tab);
  };

  const copyInvite = async () => {
    try {
      await navigator.clipboard.writeText(String(league.inviteCode));
      toast('Invite code copied');
    } catch (e) {
      toast("Couldn't copy. Select the code instead.", { tone: 'error' });
    }
  };

  const primary = (s.kind === 'drafting' || s.kind === 'lobby')
    ? { label: 'Go to draft', tab: 'draft_room' }
    : (s.kind === 'unscheduled' && s.isCommissioner) ? { label: 'Set draft', tab: 'matchup' } : null;
  const matchupReason = s.kind === 'preseason' && s.startDate ? `Starts ${formatShortDate(s.startDate)}` : s.matchupReason;

  return (
    <article
      aria-label={`${team?.teamName || 'My team'}, ${league.name}`}
      className="h-full rounded-xl border border-[var(--border-primary)] bg-white p-4 flex flex-col gap-4"
    >
      {/* Logo or name → this league's Roster (CEO, 2026-12-04). */}
      <header className="min-w-0">
        <button
          type="button"
          onClick={() => open('roster')}
          aria-label={`${team?.teamName || 'My team'} roster`}
          className="w-full min-h-[44px] flex items-center gap-3 min-w-0 rounded-lg text-left cursor-pointer hover:bg-[var(--bg-surface-alt)]"
        >
          <TeamAvatar name={team?.teamName || league.name} logo={team?.logo} size="md" mine />
          <span className="min-w-0 flex flex-col">
            <span className="text-base font-semibold truncate text-[var(--text-primary)]">{team?.teamName || league.name}</span>
            <span className="text-sm text-[var(--text-secondary)] truncate">{sub}</span>
          </span>
        </button>
      </header>

      <div className="flex-1 flex flex-col justify-center">
        {loading ? <Skeleton className="h-16 w-full" /> : <Body s={s} now={now} live={live} onCopyInvite={copyInvite} />}
      </div>

      <div className="flex flex-col gap-2">
        {primary && !loading && (
          <Button variant="primary" fullWidth onClick={() => open(primary.tab)}>{primary.label}</Button>
        )}
        <div className="flex gap-2">
          <LinkButton label="Matchup" enabled={!loading && s.matchupEnabled} reason={loading ? '' : matchupReason} onClick={() => open('matchup')} />
          <LinkButton label="Roster" enabled onClick={() => open('roster')} />
        </div>
      </div>
    </article>
  );
}
