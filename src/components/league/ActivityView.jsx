import { useEffect, useState } from 'react';
import { collection, getDocs, limit, orderBy, query } from 'firebase/firestore';
import { db } from '../../firebase.js';
import { loadPlayersById } from '../../services/playerLookup.js';
import { ErrorState, EmptyState, SkeletonRows } from '../ui/States';
import { StatusPill } from '../ui/StatusPill';
import { PositionChip } from '../ui/PositionChip';
import { CARD, playerInfo, toDate } from './leagueFormat';
import { leagueSeasonId } from './leagueData';

// League → Activity: every completed roster move in the league, newest first — free-agent adds and drops,
// waiver awards and trades. The server writes the log (functions/activityLog.js).

const MAX_ENTRIES = 200;
const TYPE_LABEL = { add: 'Add', drop: 'Drop', add_drop: 'Add/Drop', waiver: 'Waiver', trade: 'Trade' };
const TYPE_TONE = { add: 'live', drop: 'danger', add_drop: 'neutral', waiver: 'warning', trade: 'brand' };

function PlayerLine({ sign, id, playersMap }) {
  const p = playerInfo(playersMap, id);
  return (
    <li className="flex items-center gap-2 min-h-[28px] text-sm">
      <span
        className={`w-4 text-center font-bold ${sign === '+' ? 'text-emerald-700' : 'text-red-700'}`}
        aria-label={sign === '+' ? 'Added' : 'Removed'}
      >
        {sign === '+' ? '+' : '−'}
      </span>
      <span className="truncate font-medium text-[var(--text-primary)]">{p.name}</span>
      {p.pos && <PositionChip pos={p.pos} size="sm" />}
      {p.teamCode && <span className="text-xs text-[var(--text-secondary)]">{p.teamCode}</span>}
    </li>
  );
}

function formatWhen(value) {
  const d = toDate(value);
  if (!d) return '';
  return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

export default function ActivityView({ activeLeagueId, leagueData, teams }) {
  const [reload, setReload] = useState(0);
  const [data, setData] = useState({ key: null, entries: [], playersMap: {}, error: false });
  const key = `${activeLeagueId}:${reload}`;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const snap = await getDocs(query(
          collection(db, `fantasy_leagues/${activeLeagueId}/activity`),
          orderBy('at', 'desc'),
          limit(MAX_ENTRIES),
        ));
        const entries = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        const ids = entries.flatMap(e => (e.teams || []).flatMap(t => [...(t.added || []), ...(t.dropped || [])]));
        const playersMap = await loadPlayersById(await leagueSeasonId(leagueData), ids);
        if (!cancelled) setData({ key, entries, playersMap, error: false });
      } catch (err) {
        console.error('Error loading activity:', err);
        if (!cancelled) setData({ key, entries: [], playersMap: {}, error: true });
      }
    })();
    return () => { cancelled = true; };
  }, [key, activeLeagueId, leagueData]);

  if (data.key !== key) return <SkeletonRows count={8} />;
  if (data.error) return <ErrorState title="Couldn't load activity" onRetry={() => setReload(n => n + 1)} />;
  if (data.entries.length === 0) return <EmptyState title="No moves yet" className="min-h-[40dvh]" />;

  const teamName = (id) => teams.find(t => t.id === id)?.teamName || 'Team';

  return (
    <ol className={`${CARD} divide-y divide-[var(--border-subtle)] max-w-2xl w-full mx-auto`} aria-label="League activity">
      {data.entries.map(entry => (
        <li key={entry.id} className="px-4 py-3 flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <StatusPill tone={TYPE_TONE[entry.type] || 'neutral'}>{TYPE_LABEL[entry.type] || 'Move'}</StatusPill>
            <time className="ml-auto text-xs text-[var(--text-secondary)] tabular-nums">{formatWhen(entry.at)}</time>
          </div>
          {(entry.teams || []).map(t => (
            <div key={t.teamId}>
              <div className="text-sm font-semibold text-[var(--text-primary)]">{teamName(t.teamId)}</div>
              <ul>
                {(t.added || []).map(id => <PlayerLine key={`a${id}`} sign="+" id={id} playersMap={data.playersMap} />)}
                {(t.dropped || []).map(id => <PlayerLine key={`d${id}`} sign="-" id={id} playersMap={data.playersMap} />)}
              </ul>
            </div>
          ))}
        </li>
      ))}
    </ol>
  );
}
