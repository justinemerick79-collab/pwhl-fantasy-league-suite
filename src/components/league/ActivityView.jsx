import { useCallback, useEffect, useState } from 'react';
import { collection, getDocs, limit, orderBy, query, startAfter } from 'firebase/firestore';
import { db } from '../../firebase.js';
import { loadPlayersById } from '../../services/playerLookup.js';
import { ErrorState, EmptyState, SkeletonRows } from '../ui/States';
import { Button } from '../ui/Button';
import { StatusPill } from '../ui/StatusPill';
import { PositionChip } from '../ui/PositionChip';
import { CARD, playerInfo, toDate } from './leagueFormat';
import { leagueSeasonId } from './leagueData';

// League → Activity: every completed roster move in the league, newest first — free-agent adds and drops,
// waiver awards and trades. The server writes the log (functions/activityLog.js).
// Reads PAGE_SIZE entries at a time; "Show more" reads the next page after the last one shown (speed plan C2,
// 2026-12-08: the log grows all season, and the page used to read up to 200 entries on every visit).

const PAGE_SIZE = 50;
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
  // entries, the players they name, the last doc read (the next page starts after it) and whether more exist.
  const [data, setData] = useState({ key: null, entries: [], playersMap: {}, cursor: null, hasMore: false, error: false });
  const [more, setMore] = useState({ loading: false, error: false });
  const key = `${activeLeagueId}:${reload}`;

  // One page: PAGE_SIZE entries newest first, after `cursor` when given, plus the names of the players they list.
  const readPage = useCallback(async (cursor) => {
    const ref = collection(db, `fantasy_leagues/${activeLeagueId}/activity`);
    const snap = await getDocs(cursor
      ? query(ref, orderBy('at', 'desc'), startAfter(cursor), limit(PAGE_SIZE))
      : query(ref, orderBy('at', 'desc'), limit(PAGE_SIZE)));
    const entries = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    const ids = entries.flatMap(e => (e.teams || []).flatMap(t => [...(t.added || []), ...(t.dropped || [])]));
    const playersMap = await loadPlayersById(await leagueSeasonId(leagueData), ids);
    return { entries, playersMap, cursor: snap.docs[snap.docs.length - 1] || null, hasMore: snap.size === PAGE_SIZE };
  }, [activeLeagueId, leagueData]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const page = await readPage(null);
        if (!cancelled) setData({ key, ...page, error: false });
      } catch (err) {
        console.error('Error loading activity:', err);
        if (!cancelled) setData({ key, entries: [], playersMap: {}, cursor: null, hasMore: false, error: true });
      }
    })();
    return () => { cancelled = true; };
  }, [key, readPage]);

  const showMore = async () => {
    if (more.loading || !data.cursor) return;
    setMore({ loading: true, error: false });
    try {
      const page = await readPage(data.cursor);
      setData(d => (d.key !== key ? d : {
        ...d,
        entries: [...d.entries, ...page.entries.filter(e => !d.entries.some(x => x.id === e.id))],
        playersMap: { ...d.playersMap, ...page.playersMap },
        cursor: page.cursor || d.cursor,
        hasMore: page.hasMore,
      }));
      setMore({ loading: false, error: false });
    } catch (err) {
      console.error('Error loading more activity:', err);
      setMore({ loading: false, error: true });
    }
  };

  if (data.key !== key) return <SkeletonRows count={8} />;
  if (data.error) return <ErrorState title="Couldn't load activity" onRetry={() => setReload(n => n + 1)} />;
  if (data.entries.length === 0) return <EmptyState title="No moves yet" className="min-h-[40dvh]" />;

  const teamName = (id) => teams.find(t => t.id === id)?.teamName || 'Team';

  return (
    <div className="flex flex-col gap-3 max-w-2xl w-full mx-auto">
      <ol className={`${CARD} divide-y divide-[var(--border-subtle)]`} aria-label="League activity">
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
      {data.hasMore && (
        <div className="flex flex-col items-center gap-1">
          <Button variant="secondary" onClick={showMore} disabled={more.loading}>
            {more.loading ? 'Loading…' : 'Show more'}
          </Button>
          {more.error && <p role="alert" className="text-sm text-red-700">Couldn't load more. Try again.</p>}
        </div>
      )}
    </div>
  );
}
