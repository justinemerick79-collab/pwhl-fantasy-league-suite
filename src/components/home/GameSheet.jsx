import { useState } from 'react';
import { CalendarPlus, ExternalLink, MapPin, Ticket, Tv } from 'lucide-react';
import { Sheet } from '../ui/Sheet';
import { boxSummary, dayLabel, goalTimeline, teamFantasyRows, timeLabel } from '../../services/pwhlSchedule';
import { useBoxScore } from './useSchedule';
import { StatusPill } from '../ui/StatusPill';
import { SegmentedControl } from '../ui/Form';
import { PlayerRow } from '../ui/PlayerRow';
import { formatPoints } from '../matchup/matchupFormat';

// The game tray (CEO, 2026-12-02). Every game: teams, time or score, venue, where to watch, tickets.
// Opened from Home's schedule and from Matchup's games list (CEO, 2026-12-09).
// A started game (live or final) has tabs under the score (CEO, 2026-12-09): Gamecast (shots, goal rows, goalies,
// venue) and one tab per team, listing the players who played with their fantasy points — the league's scoring when
// opened from a league (`scoringSettings`), else the default. All from game_box_scores/{id}, written by the live
// poller, so it follows the game every few minutes.

export function GameStatusLine({ game, nowMs }) {
  if (game.state === 'live') return <StatusPill tone="live">LIVE · {game.period}{game.clock ? ` ${game.clock}` : ''}</StatusPill>;
  if (game.state === 'unofficial') return <StatusPill tone="warning">{game.finalLabel} (unofficial)</StatusPill>;
  if (game.state === 'final') return <StatusPill tone="neutral">{game.finalLabel}</StatusPill>;
  return (
    <span className="text-xs font-semibold text-[var(--text-secondary)] tabular-nums">
      {dayLabel(game.startMs, nowMs)} · {timeLabel(game.startMs)}
    </span>
  );
}

export function TeamLogo({ team, size = 'sm' }) {
  const [failed, setFailed] = useState(false);
  const box = size === 'lg' ? 'w-14 h-14' : 'w-6 h-6';
  if (!team.logo || failed) {
    return (
      <span aria-hidden="true" className={`${box} shrink-0 rounded-full bg-[var(--bg-surface-alt)] flex items-center justify-center
        ${size === 'lg' ? 'text-sm' : 'text-[12px] leading-none'} font-semibold text-[var(--text-secondary)]`}>
        {size === 'lg' ? team.code : team.code.slice(0, 1)}
      </span>
    );
  }
  return <img src={team.logo} alt="" onError={() => setFailed(true)} className={`${box} shrink-0 object-contain`} />;
}

function Side({ team, goals, started, lead }) {
  return (
    <div className="flex flex-col items-center gap-2 min-w-0 text-center">
      <TeamLogo team={team} size="lg" />
      <span className="text-sm font-semibold leading-tight text-[var(--text-primary)]">{team.name}</span>
      {started && <span className={`font-sports text-4xl tabular-nums ${lead ? 'font-black' : 'font-bold text-[var(--text-secondary)]'}`}>{goals}</span>}
    </div>
  );
}

function LiveDetails({ game, box }) {
  if (!box) return null;
  const s = boxSummary(box);
  const timeline = goalTimeline(box); // null for box scores saved before the goal list (old scorer list instead)
  const code = (side) => (side === 'home' ? game.home.code : game.away.code);
  return (
    <div className="flex flex-col gap-4">
      {s.hasShots && (
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 text-center">
          <span className="font-sports text-lg font-bold tabular-nums">{s.shots.visitor}</span>
          <span className="text-xs font-semibold text-[var(--text-secondary)]">Shots</span>
          <span className="font-sports text-lg font-bold tabular-nums">{s.shots.home}</span>
        </div>
      )}
      {timeline ? (
        timeline.length > 0 && <GoalTimeline groups={timeline} game={game} />
      ) : s.points.length > 0 && (
        <DetailList title="Scoring">
          {s.points.map(p => (
            <li key={`${p.team}-${p.name}`} className="flex items-center gap-2 text-sm">
              <span className="w-10 shrink-0 text-xs font-semibold text-[var(--text-secondary)]">{code(p.team)}</span>
              <span className="flex-1 min-w-0 truncate text-[var(--text-primary)]">{p.name}</span>
              <span className="tabular-nums text-[var(--text-secondary)]">{p.goals} G · {p.assists} A</span>
            </li>
          ))}
        </DetailList>
      )}
      {s.goalies.length > 0 && (
        <DetailList title="Goalies">
          {s.goalies.map(g => (
            <li key={`${g.team}-${g.name}`} className="flex items-center gap-2 text-sm">
              <span className="w-10 shrink-0 text-xs font-semibold text-[var(--text-secondary)]">{code(g.team)}</span>
              <span className="flex-1 min-w-0 truncate text-[var(--text-primary)]">{g.name}</span>
              <span className="tabular-nums text-[var(--text-secondary)]">{g.saves}/{g.shotsAgainst} saves</span>
            </li>
          ))}
        </DetailList>
      )}
    </div>
  );
}

// One row per goal, as sports apps show it: time, team, scorer, the score after the goal; the assists below.
function GoalTimeline({ groups, game }) {
  return (
    <div className="flex flex-col gap-3">
      <h3 className="text-xs font-semibold text-[var(--text-secondary)]">Scoring</h3>
      {groups.map(group => (
        <section key={group.period} className="flex flex-col gap-2" aria-label={group.title}>
          <h4 className="text-xs font-semibold text-[var(--text-secondary)]">{group.title}</h4>
          <ol className="flex flex-col divide-y divide-[var(--border-primary)]">
            {group.goals.map(goal => {
              const team = goal.team === 'home' ? game.home : game.away;
              return (
                <li key={goal.key} className="flex items-start gap-3 py-2">
                  <span className="w-10 shrink-0 pt-0.5 text-xs tabular-nums text-[var(--text-secondary)]">{goal.time}</span>
                  <TeamLogo team={team} />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="truncate text-sm font-semibold text-[var(--text-primary)]">{goal.scorer}</span>
                      <span className="sr-only">({team.code})</span>
                      {goal.tags.map(t => (
                        <span key={t} className="shrink-0 rounded px-1 text-[12px] leading-5 font-semibold bg-[var(--bg-surface-alt)] text-[var(--text-secondary)]">{t}</span>
                      ))}
                    </div>
                    <p className="text-xs text-[var(--text-secondary)] truncate">
                      {goal.assists.length ? goal.assists.join(', ') : 'Unassisted'}
                    </p>
                  </div>
                  <span className="shrink-0 pt-0.5 font-sports text-sm tabular-nums" aria-label={`${game.away.code} ${goal.away}, ${game.home.code} ${goal.home}`}>
                    <span className={goal.team === 'visitor' ? 'font-bold text-[var(--text-primary)]' : 'text-[var(--text-secondary)]'}>{goal.away}</span>
                    <span className="text-[var(--text-secondary)]">–</span>
                    <span className={goal.team === 'home' ? 'font-bold text-[var(--text-primary)]' : 'text-[var(--text-secondary)]'}>{goal.home}</span>
                  </span>
                </li>
              );
            })}
          </ol>
        </section>
      ))}
    </div>
  );
}

// One team's players in the game: the goalie(s) who played, then the skaters, with the stats that score and their
// fantasy points, best first (services/pwhlSchedule.js#teamFantasyRows).
function TeamPlayers({ box, side, scoringSettings }) {
  if (!box) return <p className="py-6 text-center text-sm text-[var(--text-secondary)]">No player stats yet</p>;
  const { goalies, skaters } = teamFantasyRows(box, side, scoringSettings);
  if (goalies.length + skaters.length === 0) {
    return <p className="py-6 text-center text-sm text-[var(--text-secondary)]">No player stats yet</p>;
  }
  const group = (title, rows) => rows.length > 0 && (
    <section aria-label={title} className="flex flex-col">
      <div className="flex items-center justify-between px-3 pb-1">
        <h3 className="text-xs font-semibold text-[var(--text-secondary)]">{title}</h3>
        <span className="text-xs font-semibold text-[var(--text-secondary)]" aria-hidden="true">Pts</span>
      </div>
      <ul className="divide-y divide-[var(--border-subtle)] rounded-lg border border-[var(--border-primary)] overflow-hidden">
        {rows.map(r => (
          <li key={r.id}>
            <PlayerRow pos={r.pos} name={r.name} meta={r.line || '—'} value={formatPoints(r.points)} valueLabel="Fantasy points" />
          </li>
        ))}
      </ul>
    </section>
  );
  return (
    <div className="flex flex-col gap-4">
      {group(goalies.length > 1 ? 'Goalies' : 'Goalie', goalies)}
      {group('Skaters', skaters)}
    </div>
  );
}

function TeamTabLabel({ team }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <TeamLogo team={team} />
      {team.code}
    </span>
  );
}

// Under the score of a started game: Gamecast · <away> · <home>. Keyed by game id, so another game opens on Gamecast.
function StartedTabs({ game, scoringSettings, info }) {
  const [tab, setTab] = useState('gamecast');
  const box = useBoxScore(game.id);
  return (
    <div className="flex flex-col gap-4">
      <SegmentedControl
        label="Game details"
        fullWidth
        value={tab}
        onChange={setTab}
        options={[
          { value: 'gamecast', label: 'Gamecast' },
          { value: 'visitor', label: <TeamTabLabel team={game.away} />, ariaLabel: game.away.name || game.away.code },
          { value: 'home', label: <TeamTabLabel team={game.home} />, ariaLabel: game.home.name || game.home.code },
        ]}
      />
      {tab === 'gamecast' ? (
        <>
          <LiveDetails game={game} box={box} />
          {info}
        </>
      ) : (
        <TeamPlayers box={box} side={tab} scoringSettings={scoringSettings} />
      )}
    </div>
  );
}

function DetailList({ title, children }) {
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-xs font-semibold text-[var(--text-secondary)]">{title}</h3>
      <ul className="flex flex-col gap-2">{children}</ul>
    </div>
  );
}

function LinkOut({ href, icon: Icon, children }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg border border-[var(--border-primary)]
        px-3 text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-surface-alt)]"
    >
      <Icon className="w-4 h-4" aria-hidden="true" />
      {children}
      <ExternalLink className="w-3.5 h-3.5 text-[var(--text-secondary)]" aria-hidden="true" />
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  );
}

export default function GameSheet({ game, nowMs, onClose, scoringSettings }) {
  const g = game;
  return (
    <Sheet open={Boolean(g)} onClose={onClose} title={g ? `${g.away.code} at ${g.home.code}` : ''}>
      {g && (
        <div className="flex flex-col gap-5">
          <div className="flex flex-col items-center gap-1 text-center">
            <GameStatusLine game={g} nowMs={nowMs} />
            {g.started && (
              <span className="text-xs text-[var(--text-secondary)]">{dayLabel(g.startMs, nowMs)} · {timeLabel(g.startMs)}</span>
            )}
            {g.gameType && g.gameType !== 'Regular Season' && (
              <span className="text-xs text-[var(--text-secondary)]">{g.gameType}</span>
            )}
          </div>

          <div className="grid grid-cols-[1fr_auto_1fr] items-start gap-3">
            <Side team={g.away} goals={g.awayGoals} started={g.started} lead={g.awayGoals > g.homeGoals} />
            <span className="pt-5 text-sm font-semibold text-[var(--text-secondary)]">at</span>
            <Side team={g.home} goals={g.homeGoals} started={g.started} lead={g.homeGoals > g.awayGoals} />
          </div>

          {g.started
            ? <StartedTabs key={g.id} game={g} scoringSettings={scoringSettings} info={<GameInfo game={g} />} />
            : <GameInfo game={g} />}
        </div>
      )}
    </Sheet>
  );
}

// Venue, where to watch, tickets, and (before puck drop) the calendar link.
function GameInfo({ game: g }) {
  return (
    <>
      {(g.venue || g.broadcasters.length > 0) && (
        <dl className="flex flex-col gap-3 text-sm">
          {g.venue && (
            <div className="flex items-start gap-3">
              <dt><MapPin className="w-4 h-4 mt-0.5 text-[var(--text-secondary)]" aria-label="Venue" /></dt>
              <dd className="text-[var(--text-primary)]">{g.venue}{g.location && <span className="text-[var(--text-secondary)]"> · {g.location}</span>}</dd>
            </div>
          )}
          {g.broadcasters.length > 0 && (
            <div className="flex items-start gap-3">
              <dt><Tv className="w-4 h-4 mt-0.5 text-[var(--text-secondary)]" aria-label="Watch on" /></dt>
              <dd className="text-[var(--text-primary)]">{g.broadcasters.join(', ')}</dd>
            </div>
          )}
        </dl>
      )}

      {(g.ticketsUrl || (!g.started && g.calendarUrl)) && (
        <div className="flex gap-2">
          {g.ticketsUrl && <LinkOut href={g.ticketsUrl} icon={Ticket}>Tickets</LinkOut>}
          {!g.started && g.calendarUrl && <LinkOut href={g.calendarUrl} icon={CalendarPlus}>Calendar</LinkOut>}
        </div>
      )}
    </>
  );
}
