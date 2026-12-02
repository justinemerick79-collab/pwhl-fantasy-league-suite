import { ArrowRightLeft, Minus, Plus } from 'lucide-react';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/States';
import { PlayerRow } from '../ui/PlayerRow';
import StatCorrectionsFeed from '../StatCorrectionsFeed';
import TradeCard from './TradeCard';
import { CARD, SECTION_TITLE, formatWeekdayTime, playerInfo, tradeReviewEnd } from './leagueFormat';

// League → Moves (transactions). Order (LG-32): trades for you → my claims → sent → in review →
// waiver order → stat corrections. Empty groups are hidden. Display only: every action is a handler
// from League, which confirms and calls the server.

function Group({ title, count, children }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className={`${SECTION_TITLE} flex items-center gap-2`}>
        {title}
        {count > 0 && (
          <span className="inline-flex items-center justify-center min-w-[1.5rem] h-6 px-1.5 rounded-full bg-[var(--bg-surface-alt)] text-xs font-semibold tabular-nums text-slate-600">
            {count}
          </span>
        )}
      </h2>
      {children}
    </section>
  );
}

function ClaimLine({ verb, tone, Icon, player }) {
  return (
    <div className="flex items-center">
      <span className={`w-16 shrink-0 inline-flex items-center gap-1 pl-3 text-xs font-semibold ${tone}`}>
        <Icon className="w-3.5 h-3.5" aria-hidden="true" /> {verb}
      </span>
      <PlayerRow density="compact" pos={player.pos} name={player.name} team={player.teamCode} className="flex-1 min-w-0 rounded-lg" />
    </div>
  );
}

export default function MovesView({
  activeLeagueId,
  leagueData,
  teams,
  myTeam,
  currentUserId,
  trades,
  waiverClaims,
  playersMap,
  onOpenTradeBuilder,
  onAcceptTrade,
  onRejectTrade,
  onVetoTrade,
  onCancelTrade,
  onCancelClaim,
}) {
  const teamName = (id) => teams.find(t => t.id === id)?.teamName || 'Team';

  const incoming = myTeam ? trades.filter(t => t.receiverTeamId === myTeam.id && t.status === 'pending') : [];
  const myClaims = myTeam ? waiverClaims.filter(c => c.teamId === myTeam.id) : [];
  const outgoing = myTeam ? trades.filter(t => t.proposerTeamId === myTeam.id && t.status === 'pending') : [];
  const underReview = trades.filter(t => t.status === 'accepted');
  const vetoThreshold = leagueData?.tradeSettings?.vetoThreshold ?? 3;
  const reviewHours = leagueData?.tradeSettings?.tradeReviewHours ?? 48;

  const waiverOrder = leagueData?.waiverOrder || teams.map(t => t.id);
  const orderedTeams = waiverOrder.map(tId => teams.find(t => t.id === tId)).filter(Boolean);

  const noMoves = incoming.length + myClaims.length + outgoing.length + underReview.length === 0;

  return (
    <div className="flex flex-col gap-6">
      {myTeam && (
        <div className="flex justify-end">
          <Button variant="primary" fullWidth onClick={onOpenTradeBuilder} className="md:hidden">
            <ArrowRightLeft className="w-4 h-4" aria-hidden="true" /> Trade
          </Button>
          <Button variant="secondary" onClick={onOpenTradeBuilder} className="hidden md:inline-flex">
            <ArrowRightLeft className="w-4 h-4" aria-hidden="true" /> Trade
          </Button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 flex flex-col gap-6">
          {noMoves && (
            <section className={CARD}>
              <EmptyState icon={<ArrowRightLeft className="w-8 h-8" />} title="No moves yet" />
            </section>
          )}

          {incoming.length > 0 && (
            <Group title="For you" count={incoming.length}>
              {incoming.map(trade => (
                <TradeCard
                  key={trade.id}
                  title={`From ${teamName(trade.proposerTeamId)}`}
                  pill={{ tone: 'warning', label: 'Pending' }}
                  playersMap={playersMap}
                  sides={[
                    { label: 'You give', ids: trade.receiverSends },
                    { label: 'You get', ids: trade.proposerSends },
                  ]}
                >
                  <div className="flex gap-2">
                    <Button variant="primary" onClick={() => onAcceptTrade(trade)} className="flex-1">Accept</Button>
                    <Button variant="secondary" onClick={() => onRejectTrade(trade)} className="flex-1">Reject</Button>
                  </div>
                </TradeCard>
              ))}
            </Group>
          )}

          {myClaims.length > 0 && (
            <Group title="My claims" count={myClaims.length}>
              {myClaims.map(claim => {
                const addP = playerInfo(playersMap, claim.playerId);
                const dropP = claim.dropPlayerId ? playerInfo(playersMap, claim.dropPlayerId) : null;
                return (
                  <article key={claim.id} className={`${CARD} p-2 flex flex-col gap-1`}>
                    <ClaimLine verb="Add" tone="text-emerald-700" Icon={Plus} player={addP} />
                    {dropP && <ClaimLine verb="Drop" tone="text-red-700" Icon={Minus} player={dropP} />}
                    <div className="flex justify-end pt-1 px-1">
                      <Button variant="secondary" onClick={() => onCancelClaim(claim, addP)}>Cancel</Button>
                    </div>
                  </article>
                );
              })}
            </Group>
          )}

          {outgoing.length > 0 && (
            <Group title="Sent" count={outgoing.length}>
              {outgoing.map(trade => (
                <TradeCard
                  key={trade.id}
                  title={`To ${teamName(trade.receiverTeamId)}`}
                  pill={{ tone: 'neutral', label: 'Pending' }}
                  playersMap={playersMap}
                  sides={[
                    { label: 'You give', ids: trade.proposerSends },
                    { label: 'You get', ids: trade.receiverSends },
                  ]}
                >
                  <div className="flex justify-end">
                    <Button variant="secondary" onClick={() => onCancelTrade(trade)}>Cancel</Button>
                  </div>
                </TradeCard>
              ))}
            </Group>
          )}

          {underReview.length > 0 && (
            <Group title="In review" count={underReview.length}>
              {underReview.map(trade => {
                const a = teamName(trade.proposerTeamId);
                const b = teamName(trade.receiverTeamId);
                const vetoesCount = (trade.vetoes || []).length;
                const isMyTrade = myTeam && (myTeam.id === trade.proposerTeamId || myTeam.id === trade.receiverTeamId);
                const hasVetoed = (trade.vetoes || []).includes(currentUserId);
                const ends = tradeReviewEnd(trade, reviewHours);
                const pct = Math.min(100, (vetoesCount / (vetoThreshold || 1)) * 100);
                return (
                  <TradeCard
                    key={trade.id}
                    title={`${a} ⇄ ${b}`}
                    pill={{ tone: 'warning', label: ends ? `Ends ${formatWeekdayTime(ends)}` : 'In review' }}
                    playersMap={playersMap}
                    sides={[
                      { label: `${a} gives`, ids: trade.proposerSends },
                      { label: `${b} gives`, ids: trade.receiverSends },
                    ]}
                  >
                    <div className="flex items-center gap-3">
                      <div
                        role="progressbar"
                        aria-label="Vetoes"
                        aria-valuemin={0}
                        aria-valuemax={vetoThreshold}
                        aria-valuenow={vetoesCount}
                        aria-valuetext={`${vetoesCount} of ${vetoThreshold} vetoes`}
                        className="flex-1 h-2 bg-slate-200 rounded-full overflow-hidden"
                      >
                        <div className="h-full bg-red-500 transition-all duration-300" style={{ width: `${pct}%` }} />
                      </div>
                      <span className="shrink-0 text-sm tabular-nums text-slate-600">
                        {vetoesCount} of {vetoThreshold} vetoes
                      </span>
                    </div>
                    {!isMyTrade && (
                      <Button variant="secondary" fullWidth disabled={hasVetoed} onClick={() => onVetoTrade(trade)} className="mt-3">
                        {hasVetoed ? 'Vetoed' : 'Veto'}
                      </Button>
                    )}
                  </TradeCard>
                );
              })}
            </Group>
          )}
        </div>

        <div className="lg:col-span-5 flex flex-col gap-6">
          {orderedTeams.length > 0 && (
            <Group title="Waiver order">
              <ol className={`${CARD} overflow-hidden`}>
                {orderedTeams.map((team, idx) => {
                  const isMe = Boolean(myTeam && team.id === myTeam.id);
                  return (
                    <li
                      key={team.id}
                      aria-current={isMe || undefined}
                      className={`flex items-center gap-3 min-h-[44px] px-3 border-b border-[var(--border-subtle)] last:border-b-0
                        ${isMe ? 'bg-[var(--brand-primary-tint)]' : ''}`}
                    >
                      <span className="w-6 shrink-0 text-right text-sm font-semibold tabular-nums text-slate-500">{idx + 1}</span>
                      <span className="flex-1 min-w-0 truncate text-sm font-semibold text-[var(--text-primary)]">{team.teamName || 'Team'}</span>
                      {isMe && <span className="shrink-0 text-xs font-semibold text-[var(--brand-primary-hover)]">You</span>}
                    </li>
                  );
                })}
              </ol>
            </Group>
          )}

          <StatCorrectionsFeed leagueId={activeLeagueId} leagueData={leagueData} teams={teams} playersMap={playersMap} />
        </div>
      </div>
    </div>
  );
}
