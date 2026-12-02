import { StatTable } from '../ui/StatTable';
import { EmptyState } from '../ui/States';
import { PositionChip } from '../ui/PositionChip';
import { signedInt } from './format';

const SKATER_COLUMNS = [
  { key: 'goals', label: 'G', title: 'Goals', sortable: false },
  { key: 'assists', label: 'A', title: 'Assists', sortable: false },
  { key: 'plusminus', label: '+/-', title: 'Plus/minus', sortable: false, format: signedInt },
  { key: 'pim', label: 'PIM', title: 'Penalty minutes', sortable: false },
  { key: 'shots_on', label: 'SOG', title: 'Shots on goal', sortable: false },
  { key: 'hits', label: 'Hits', sortable: false },
  { key: 'shots_blocked_by_player', label: 'Blk', title: 'Blocked shots', sortable: false },
  { key: 'power_play_goals', label: 'PPG', title: 'Power-play goals', sortable: false },
  { key: 'ppa', label: 'PPA', title: 'Power-play assists', sortable: false },
  { key: 'short_handed_goals', label: 'SHG', title: 'Short-handed goals', sortable: false },
  { key: 'faceoff_wins', label: 'FOW', title: 'Faceoffs won', sortable: false },
  { key: 'faceoff_attempts', label: 'FOA', title: 'Faceoffs taken', sortable: false },
];

const GOALIE_COLUMNS = [
  { key: 'toi_formatted', label: 'TOI', title: 'Time on ice', sortable: false },
  { key: 'shots_against', label: 'SA', title: 'Shots against', sortable: false },
  { key: 'saves', label: 'SV', title: 'Saves', sortable: false },
  { key: 'goals_against', label: 'GA', title: 'Goals against', sortable: false },
  { key: 'loss', label: 'L', title: 'Losses', sortable: false },
  { key: 'ot_loss', label: 'OTL', title: 'Overtime losses', sortable: false },
  { key: 'shootout_loss', label: 'SOL', title: 'Shootout losses', sortable: false },
  { key: 'shutout', label: 'SO', title: 'Shutouts', sortable: false },
];

function BoxName({ row, goalie }) {
  return (
    <span className="flex items-center gap-2 whitespace-nowrap">
      <span className="w-6 shrink-0 text-right text-xs font-semibold text-slate-500 tabular-nums">{row.jersey_number}</span>
      <PositionChip pos={goalie ? 'G' : row.position_str} size="sm" />
      <span className="text-sm font-semibold text-[var(--text-primary)]">{row.first_name} {row.last_name}</span>
    </span>
  );
}

/** One team's box score: skaters, then goalies (when any). Rows come from GameSummaryDetail. */
export function BoxScoreTable({ title, side, skaters, goalies }) {
  return (
    <section className="flex flex-col gap-2">
      <h4 className="text-sm font-semibold text-[var(--text-primary)]">
        {title} <span className="font-medium text-slate-500">{side}</span>
      </h4>
      <StatTable
        caption={`${title} skaters`}
        columns={SKATER_COLUMNS}
        rows={skaters}
        rowKey={(row) => row._key}
        renderName={(row) => <BoxName row={row} />}
      />
      {goalies.length > 0 && (
        <StatTable
          caption={`${title} goalies`}
          nameLabel="Goalie"
          columns={GOALIE_COLUMNS}
          rows={goalies}
          rowKey={(row) => row._key}
          renderName={(row) => <BoxName row={row} goalie />}
        />
      )}
    </section>
  );
}

/** Box score of one game (pwhl_game_summaries doc or the feed's gamesummary). */
export function GameSummaryDetail({ summary, getTeamName, isFutureGame }) {
  if (!summary) return null;

  if (isFutureGame) {
    return <EmptyState title="Not started" />;
  }

  // Calculate power play assists for skaters dynamically from goals array
  const ppAssistsMap = {};
  const scoringPlays = Array.isArray(summary.goals) ? summary.goals : [];
  scoringPlays.forEach(goal => {
    const isPP = goal.power_play === '1' || goal.power_play === 1;
    if (isPP) {
      if (goal.assist1_player?.player_id) {
        ppAssistsMap[String(goal.assist1_player.player_id)] = (ppAssistsMap[String(goal.assist1_player.player_id)] || 0) + 1;
      }
      if (goal.assist2_player?.player_id) {
        ppAssistsMap[String(goal.assist2_player.player_id)] = (ppAssistsMap[String(goal.assist2_player.player_id)] || 0) + 1;
      }
    }
  });

  const buildTeamStats = (teamLineup, teamObj, isHome) => {
    // 1. Aggregate skaters by player_id
    const skaterMap = {};
    (teamLineup?.players || []).forEach(p => {
      const id = String(p.player_id);
      if (!skaterMap[id]) {
        skaterMap[id] = {
          ...p,
          goals: parseInt(p.goals || 0),
          assists: parseInt(p.assists || 0),
          pim: parseInt(p.pim || 0),
          shots_on: parseInt(p.shots_on || p.shots || 0),
          hits: parseInt(p.hits || 0),
          shots_blocked_by_player: parseInt(p.shots_blocked_by_player || p.shots_blocked || 0),
          power_play_goals: parseInt(p.power_play_goals || 0),
          short_handed_goals: parseInt(p.short_handed_goals || 0),
          faceoff_wins: parseInt(p.faceoff_wins || 0),
          faceoff_attempts: parseInt(p.faceoff_attempts || 0),
          plusminus: parseInt(p.plusminus || 0),
        };
      } else {
        const existing = skaterMap[id];
        existing.goals += parseInt(p.goals || 0);
        existing.assists += parseInt(p.assists || 0);
        existing.pim += parseInt(p.pim || 0);
        existing.shots_on += parseInt(p.shots_on || p.shots || 0);
        existing.hits += parseInt(p.hits || 0);
        existing.shots_blocked_by_player += parseInt(p.shots_blocked_by_player || p.shots_blocked || 0);
        existing.power_play_goals += parseInt(p.power_play_goals || 0);
        existing.short_handed_goals += parseInt(p.short_handed_goals || 0);
        existing.faceoff_wins += parseInt(p.faceoff_wins || 0);
        existing.faceoff_attempts += parseInt(p.faceoff_attempts || 0);
        existing.plusminus += parseInt(p.plusminus || 0);
      }
    });
    const skaters = Object.values(skaterMap);

    // 2. Aggregate goalies
    const rawGoalies = isHome ? (summary.goalies?.home || []) : (summary.goalies?.visitor || []);
    const goalieMap = {};
    rawGoalies.forEach(g => {
      const id = String(g.player_id);
      let secs = parseInt(g.seconds || g.secs || 0);
      if (!secs && g.secs_mmss && g.secs_mmss.includes(':')) {
        const [m, s] = g.secs_mmss.split(':').map(Number);
        secs = m * 60 + s;
      }

      if (!goalieMap[id]) {
        goalieMap[id] = {
          ...g,
          shots_against: parseInt(g.shots_against || 0),
          saves: parseInt(g.saves || 0),
          goals_against: parseInt(g.goals_against || 0),
          loss: parseInt(g.loss || 0),
          ot_loss: parseInt(g.ot_loss || 0),
          shootout_loss: parseInt(g.shootout_loss || 0),
          shutout: parseInt(g.shutout || 0),
          totalSeconds: secs,
        };
      } else {
        const existing = goalieMap[id];
        existing.shots_against += parseInt(g.shots_against || 0);
        existing.saves += parseInt(g.saves || 0);
        existing.goals_against += parseInt(g.goals_against || 0);
        existing.loss = Math.max(existing.loss, parseInt(g.loss || 0));
        existing.ot_loss = Math.max(existing.ot_loss, parseInt(g.ot_loss || 0));
        existing.shootout_loss = Math.max(existing.shootout_loss, parseInt(g.shootout_loss || 0));
        existing.shutout = Math.max(existing.shutout, parseInt(g.shutout || 0));
        existing.totalSeconds += secs;
      }
    });

    const goalies = Object.values(goalieMap).map(g => {
      const lineupGoalie = (teamLineup?.goalies || []).find(lg => String(lg.player_id) === String(g.player_id));
      const m = Math.floor(g.totalSeconds / 60);
      const s = g.totalSeconds % 60;
      return {
        ...g,
        jersey_number: lineupGoalie?.jersey_number || g.jersey_number || '-',
        toi_formatted: `${m}:${s.toString().padStart(2, '0')}`,
      };
    });

    return {
      title: getTeamName(teamObj?.id || teamObj),
      side: isHome ? 'Home' : 'Away',
      skaters: skaters.map((p, idx) => ({
        ...p,
        _key: `${p.player_id || p.id}_${idx}`,
        ppa: ppAssistsMap[String(p.player_id)] || 0,
        shots_on: p.shots_on || 0,
        hits: p.hits || 0,
        shots_blocked_by_player: p.shots_blocked_by_player || 0,
        power_play_goals: p.power_play_goals || 0,
        short_handed_goals: p.short_handed_goals || 0,
        faceoff_wins: p.faceoff_wins || 0,
        faceoff_attempts: p.faceoff_attempts || 0,
      })),
      goalies: goalies.map((g, idx) => ({
        ...g,
        _key: `${g.player_id || g.id}_${idx}`,
        loss: g.loss || 0,
        ot_loss: g.ot_loss || 0,
        shootout_loss: g.shootout_loss || 0,
        shutout: g.shutout || 0,
      })),
    };
  };

  const away = buildTeamStats(summary.visitor_team_lineup, summary.visitor, false);
  const home = buildTeamStats(summary.home_team_lineup, summary.home, true);

  const hasStats = [away, home].some(t => t.skaters.length > 0 || t.goalies.length > 0);
  if (!hasStats) return <EmptyState title="Not started" />;

  return (
    <div className="flex flex-col gap-4">
      <BoxScoreTable {...away} />
      <BoxScoreTable {...home} />
    </div>
  );
}
