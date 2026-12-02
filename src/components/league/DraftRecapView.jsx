import { useEffect, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../../firebase.js';
import { loadPlayersById } from '../../services/playerLookup.js';
import { ErrorState, EmptyState, SkeletonRows } from '../ui/States';
import { PositionChip } from '../ui/PositionChip';
import { CARD, SECTION_TITLE, playerInfo } from './leagueFormat';
import { leagueSeasonId } from './leagueData';

// League → Draft recap: every pick, by round, with its pick number, the team and the player.
// Reads draft/state (picks are stored in order); during a live draft it shows the picks made so far.

export default function DraftRecapView({ activeLeagueId, leagueData, teams }) {
  const [reload, setReload] = useState(0);
  const [data, setData] = useState({ key: null, picks: [], playersMap: {}, error: false });
  const key = `${activeLeagueId}:${reload}`;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const snap = await getDoc(doc(db, `fantasy_leagues/${activeLeagueId}/draft/state`));
        const picks = snap.exists() ? (snap.data().picks || []) : [];
        const playersMap = await loadPlayersById(
          await leagueSeasonId(leagueData),
          picks.map(p => p.playerId ?? p.player_id),
        );
        if (!cancelled) setData({ key, picks, playersMap, error: false });
      } catch (err) {
        console.error('Error loading draft recap:', err);
        if (!cancelled) setData({ key, picks: [], playersMap: {}, error: true });
      }
    })();
    return () => { cancelled = true; };
  }, [key, activeLeagueId, leagueData]);

  if (data.key !== key) return <SkeletonRows count={8} />;
  if (data.error) return <ErrorState title="Couldn't load draft" onRetry={() => setReload(n => n + 1)} />;
  if (data.picks.length === 0) return <EmptyState title="No picks yet" className="min-h-[40dvh]" />;

  const teamName = (uid) => teams.find(t => t.ownerId === uid)?.teamName || 'Team';

  // Group by round in pick order; the pick within the round and the overall number come from that order.
  const rounds = [];
  data.picks.forEach((pick, idx) => {
    const r = Number(pick.round) || 1;
    let group = rounds.find(g => g.round === r);
    if (!group) { group = { round: r, rows: [] }; rounds.push(group); }
    group.rows.push({ pick, overall: idx + 1, inRound: group.rows.length + 1 });
  });

  return (
    <div className="flex flex-col gap-4 max-w-2xl w-full mx-auto">
      {rounds.map(group => (
        <section key={group.round} className={CARD} aria-labelledby={`recap-round-${group.round}`}>
          <h2 id={`recap-round-${group.round}`} className={`${SECTION_TITLE} px-4 pt-3 pb-2`}>Round {group.round}</h2>
          <ol>
            {group.rows.map(({ pick, overall, inRound }) => {
              const p = playerInfo(data.playersMap, pick.playerId ?? pick.player_id);
              return (
                <li key={overall} className="flex items-center gap-3 min-h-[56px] px-4 border-t border-[var(--border-subtle)]">
                  <span className="w-12 shrink-0 text-sm font-semibold tabular-nums text-[var(--text-secondary)]" title={`Pick ${overall}`}>
                    {group.round}.{String(inRound).padStart(2, '0')}
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-semibold text-[var(--text-primary)]">{p.name}</span>
                      {(p.pos || pick.position) && <PositionChip pos={p.pos || pick.position} size="sm" />}
                      {p.teamCode && <span className="text-xs text-[var(--text-secondary)]">{p.teamCode}</span>}
                    </div>
                    <div className="truncate text-xs text-[var(--text-secondary)]">{teamName(pick.userId)}</div>
                  </div>
                  <span className="shrink-0 text-xs tabular-nums text-slate-400">#{overall}</span>
                </li>
              );
            })}
          </ol>
        </section>
      ))}
    </div>
  );
}
