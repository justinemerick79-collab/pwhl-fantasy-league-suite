import { useEffect, useState } from 'react';
import { collection, query, where, orderBy, limit, getDocs, Timestamp } from 'firebase/firestore';
import { db } from '../firebase.js';
import { PositionChip } from './ui/PositionChip';
import { SkeletonRows } from './ui/States';
import { pointsDelta, STAT_LABELS } from '../services/scoring';
import { normalizePosition } from '../services/pwhlService';

const DAYS = 14;

/**
 * League-wide feed of stat corrections (functions/liveStats.js writes them):
 * changes LeagueStat made to a player's stats after a game was final, for players
 * rostered in this league, with the fantasy-point effect under this league's scoring.
 * Also shows a notice when a week was settled on unconfirmed data.
 */
export default function StatCorrectionsFeed({ leagueId, leagueData, teams, playersMap }) {
  const [loaded, setLoaded] = useState({ leagueId: null, rows: [] });

  useEffect(() => {
    if (!leagueId) return undefined;
    let cancelled = false;
    const since = Timestamp.fromMillis(Date.now() - DAYS * 86400000);
    getDocs(query(collection(db, 'stat_corrections'), where('detectedAt', '>=', since), orderBy('detectedAt', 'desc'), limit(200)))
      .then(snap => { if (!cancelled) setLoaded({ leagueId, rows: snap.docs.map(d => ({ id: d.id, ...d.data() })) }); })
      .catch(err => { console.warn('Stat corrections unavailable:', err); if (!cancelled) setLoaded({ leagueId, rows: [] }); });
    return () => { cancelled = true; };
  }, [leagueId]);

  const loading = loaded.leagueId !== leagueId;
  const rows = loaded.leagueId === leagueId ? loaded.rows : [];
  const ownerOf = {};
  for (const t of teams) for (const pid of t.players || []) ownerOf[String(pid)] = t.teamName;

  const items = rows.filter(r =>
    (r.type === 'stat' && ownerOf[String(r.playerId)]) ||
    (r.type === 'unconfirmed_settlement' && String(r.seasonId) === String(leagueData?.season_id))
  );

  if (!leagueId || (!loading && items.length === 0)) return null;

  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-base font-semibold text-[var(--text-primary)]">Stat corrections</h2>
      {loading ? (
        <SkeletonRows count={2} />
      ) : (
        <ul className="rounded-xl border border-[var(--border-primary)] bg-white divide-y divide-[var(--border-subtle)]">
          {items.map(r => {
            if (r.type === 'unconfirmed_settlement') {
              return <li key={r.id} className="px-4 py-3 text-sm text-amber-800 bg-amber-50">{r.note}</li>;
            }
            const rawPos = playersMap?.[String(r.playerId)]?.pos;
            const pos = rawPos ? normalizePosition(rawPos) : undefined;
            const delta = pointsDelta(r.changes || [], r.kind, leagueData?.scoringSettings, pos);
            const date = r.date ? new Date(`${r.date}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '';
            const sign = delta > 0 ? '+' : delta < 0 ? '\u2212' : '';
            return (
              <li key={r.id} className="px-4 py-2.5 flex items-center gap-3">
                <PositionChip pos={pos} />
                <div className="flex-1 min-w-0">
                  <div className="text-sm truncate">
                    <span className="font-semibold text-[var(--text-primary)]">
                      {r.playerName || playersMap?.[String(r.playerId)]?.name || `Player ${r.playerId}`}
                    </span>
                    <span className="text-slate-500"> · {ownerOf[String(r.playerId)]}</span>
                  </div>
                  <div className="text-xs text-slate-600 truncate">
                    {date && <span>{date} · </span>}
                    {(r.changes || []).map(c => `${STAT_LABELS[c.stat] || c.stat} ${c.from}\u2192${c.to}`).join(', ')}
                  </div>
                </div>
                <span className={`shrink-0 text-sm font-semibold tabular-nums ${delta < 0 ? 'text-red-700' : delta > 0 ? 'text-emerald-700' : 'text-slate-500'}`}>
                  <span className="sr-only">Points change: </span>{sign}{Math.abs(delta).toFixed(1)}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
