import { useState, useEffect } from 'react';
import { X, ArrowRightLeft } from 'lucide-react';
import { db } from '../firebase';
import { doc, getDoc, collection, getDocs } from 'firebase/firestore';
import { useTimeTravel } from '../contexts/TimeTravelContext';
import { useAuth } from '../contexts/AuthContext';
import { fetchPlayerGameHistory, normalizePosition } from '../services/pwhlService';
import { fetchAggregatedStats } from '../services/statsEngine';
import { projectedPoints } from '../services/scoring';
import { loadPlayerSeasonGames, totalsFromGames, historyFromGames, pacificDay } from '../services/playerSeasonStats';
import { timeTrace } from '../services/perf';
import { Button, IconButton } from './ui/Button';
import { Sheet } from './ui/Sheet';
import { PositionChip } from './ui/PositionChip';
import { StatusPill } from './ui/StatusPill';
import { ErrorState, Skeleton, SkeletonRows } from './ui/States';
import PwhlTeamLabel from './PwhlTeamLabel';
import StatStrip from './player/StatStrip';
import GameLogRow from './player/GameLogRow';
import { initials } from './ui/format';
import { formatPoints } from './matchup/matchupFormat';
import { bioLine, draftLine, seasonStatItems } from './player/playerFormat';
import { pwhlTeamLogo } from '../services/pwhlTeamLogo';

// The player card, on the kit Sheet (bottom sheet on phones, centred from 768 px).
// Props (unchanged): `player` (initial data; the card reloads the rest) or `playerId`, `onClose`,
// `onProposeTrade` (shows "Trade" when another team owns the player), and
// `primaryAction` (optional): { label, onClick, disabled, disabledReason, loading } — one full-width
// primary button at the bottom of the card (the draft room passes "Draft {name}").
// When disabled, `disabledReason` (e.g. "F full") is shown as the button text.
export default function PlayerCardModal({ player: initialPlayer, playerId, onClose, onProposeTrade, primaryAction }) {
  const pId = playerId || initialPlayer?.id || initialPlayer?.player_id;

  const { activeSeasonId, activeLeagueId, getSimulatedDate } = useTimeTravel();
  const { currentUser } = useAuth();

  const [player, setPlayer] = useState(initialPlayer || null);
  const [gameHistory, setGameHistory] = useState([]);
  const [loading, setLoading] = useState(!initialPlayer);
  const [statsLoading, setStatsLoading] = useState(true);
  const [error, setError] = useState(null);
  // Bumped by Retry to run the load again.
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    // Nothing to load without a player id. The null render is handled
    // after the hooks, so this effect must still be registered.
    if (!pId) return;

    let active = true;

    // Reset or initialize state when playerId/initialPlayer changes
    if (initialPlayer) {
      setPlayer(initialPlayer);
      setLoading(false);
    } else {
      setPlayer(null);
      setLoading(true);
    }
    setGameHistory([]);
    setStatsLoading(true);
    setError(null);
    // Card opened → stats on screen (services/perf.js). Ids and states only.
    const trace = timeTrace('player_card_ready');

    async function loadData() {
      try {
        const seasonId = initialPlayer?.season_id || activeSeasonId || '5';
        const simDate = getSimulatedDate();

        // Mobile speed plan A1 (2026-12-05): independent reads run at the same time. Before, the card waited on
        // 8 reads one after another, and downloaded the season's games and box scores twice.
        // The player's server-made season record (plan B1): one small read. null = season not built yet → the old
        // path below (the whole season's box scores, services/seasonBoxScores.js).
        const serverGames = loadPlayerSeasonGames(seasonId, pId).catch((err) => {
          console.warn('Player season record not used; adding up box scores instead.', err);
          return null;
        });
        const leagueReads = activeLeagueId
          ? Promise.all([
            getDoc(doc(db, 'fantasy_leagues', activeLeagueId)),
            getDocs(collection(db, `fantasy_leagues/${activeLeagueId}/teams`)),
          ])
          : Promise.resolve(null);

        // 1. Player bio, if the caller did not pass it all
        let playerData = {};
        if (initialPlayer && initialPlayer.name && initialPlayer.shoots) {
          playerData = { ...initialPlayer };
        } else {
          const [snap, snap2] = await Promise.all([
            getDoc(doc(db, 'pwhl_players', `${seasonId}_${pId}`)),
            getDoc(doc(db, 'pwhl_players', String(pId))).catch(() => null),
          ]);
          if (snap.exists()) playerData = snap.data();
          else if (snap2?.exists()) playerData = snap2.data();
          else throw new Error("Player not found.");
        }

        const normPos = normalizePosition(playerData.position || playerData.pos);
        const name = playerData.name || `${playerData.first_name || ''} ${playerData.last_name || ''}`.trim() || 'Unknown Player';
        const jersey_number = playerData.tp_jersey_number || playerData.jersey_number || '';
        const teamId = String(playerData.current_team_id || playerData.team_id || playerData.teamId || '');

        // 2. PWHL team and the league (owner, scoring), at the same time
        const [tDoc, leagueRes] = await Promise.all([
          teamId && teamId !== 'FA' ? getDoc(doc(db, 'pwhl_teams', `${seasonId}_${teamId}`)) : Promise.resolve(null),
          leagueReads,
        ]);
        let teamCode = playerData.teamCode || playerData.team || 'FA';
        let teamLogo = playerData.teamLogo || '';
        if (tDoc?.exists()) {
          const tData = tDoc.data();
          teamCode = tData.code || tData.name || teamId;
          teamLogo = pwhlTeamLogo(tData);
        }

        // Keep what the caller passed (Players sends `status`: mine / rostered / available),
        // so the Trade button still knows the owner after the reload.
        let owner = initialPlayer?.owner || null;
        let scoringSettings = null;
        let leagueUndroppable = false;
        if (leagueRes) {
          const [leagueSnap, teamsSnap] = leagueRes;
          if (leagueSnap.exists()) {
            const leagueData = leagueSnap.data();
            scoringSettings = leagueData.scoringSettings;
            leagueUndroppable = (leagueData.undroppable_players || []).includes(String(pId));
          }
          const owningTeam = teamsSnap.docs.map(d => ({ id: d.id, ...d.data() }))
            .find(t => (t.players || []).includes(String(pId)));
          if (owningTeam) {
            owner = owningTeam.ownerId === currentUser?.uid
              ? { ...initialPlayer?.owner, status: 'mine', label: "Your team" }
              : { ...initialPlayer?.owner, status: 'rostered', label: owningTeam.teamName };
          } else {
            // Not on any team in this league: Free Agent (the Status pill shows it when owner is null).
            owner = null;
          }
        }

        const identity = {
          ...playerData,
          id: String(pId),
          name,
          pos: normPos,
          jersey_number,
          teamCode,
          teamLogo,
          owner,
          isUndroppable: !!(initialPlayer?.isUndroppable || leagueUndroppable),
        };
        // Show the header now; the season line and last games keep their placeholders until the stats arrive.
        if (active) {
          setPlayer(prev => ({ ...prev, ...identity }));
          setLoading(false);
        }

        // 3. Season totals and last 5 games: from the server record up to the league's day, else the old path
        const games = await serverGames;
        let activeStats;
        let history;
        if (games) {
          const day = pacificDay(simDate);
          activeStats = totalsFromGames(games, day, normPos === 'G');
          history = historyFromGames(games, day, normPos, scoringSettings);
        } else {
          const [aggStats, oldHistory] = await Promise.all([
            fetchAggregatedStats(seasonId, simDate),
            fetchPlayerGameHistory(pId, normPos, teamCode, seasonId, simDate, scoringSettings),
          ]);
          activeStats = (normPos === 'G' ? aggStats.goalies[pId] : aggStats.skaters[pId]) || {};
          history = oldHistory;
        }
        let gp = 0, g_w = 0, a_otl = 0, pm_ga = 0, sog_sv = 0, blk_so = 0, hits = 0;
        let points = 0.0;

        if (normPos === 'G') {
          gp = activeStats.gamesPlayed || 0;
          g_w = activeStats.wins || 0;
          a_otl = activeStats.overtimeLosses || activeStats.otl || 0;
          pm_ga = activeStats.goalsAgainst || activeStats.ga || 0;
          sog_sv = activeStats.shotsSaved || activeStats.saves || 0;
          blk_so = activeStats.shutouts || 0;
          hits = '-';
        } else {
          gp = activeStats.gamesPlayed || 0;
          g_w = activeStats.goals || 0;
          a_otl = activeStats.assists || 0;
          pm_ga = activeStats.plusMinus || 0;
          sog_sv = activeStats.shotsOnGoal || activeStats.shots || 0;
          blk_so = activeStats.blockedShots || activeStats.blocks || 0;
          hits = activeStats.hits || 0;
        }

        // Season fantasy points under the league's scoring: the shared client formula
        // (services/scoring.js — same defaults, same terms, same order as the code it replaces).
        const line = normPos === 'G'
          ? { wins: g_w, otl: a_otl, ga: pm_ga, saves: sog_sv, shutouts: blk_so }
          : {
            goals: g_w, assists: a_otl, plusMinus: pm_ga,
            ppp: (activeStats.powerPlayGoals || 0) + (activeStats.powerPlayAssists || 0),
            shp: (activeStats.shortHandedGoals || 0) + (activeStats.shortHandedAssists || 0),
            sog: sog_sv, hits, blocks: blk_so,
          };
        points += projectedPoints(line, scoringSettings, normPos);
        points = Math.round(points * 100) / 100;

        if (active) {
          setPlayer({
            ...identity,
            gp, g_w, a_otl, pm_ga, sog_sv, blk_so, hits,
            toi: activeStats.timeOnIce || 0,
            points
          });
          setGameHistory(history);
          setStatsLoading(false);
          trace.stop({ result: 'ok' });
        }
      } catch (err) {
        console.error("Error loading player modal details:", err);
        if (active) {
          setError(err.message || "Couldn't load player");
          setLoading(false);
          setStatsLoading(false);
          trace.stop({ result: 'error' });
        }
      }
    }

    loadData();

    return () => {
      active = false;
    };
  // initialPlayer is safe to track: every call site passes a state value
  // (selectedCardPlayer), not an inline object, so its identity is stable
  // between renders.
  }, [pId, activeSeasonId, activeLeagueId, currentUser?.uid, getSimulatedDate, initialPlayer, reloadToken]);

  // Must stay below every hook: returning above them would change hook
  // order between renders (react-hooks/rules-of-hooks).
  if (!pId) return null;

  const retry = () => setReloadToken(n => n + 1);

  if (loading || error || !player) {
    return (
      <Sheet open onClose={onClose} ariaLabel="Player" hideClose>
        <div className="flex justify-end -mr-2 -mt-1">
          <IconButton label="Close" onClick={onClose}><X className="w-5 h-5" aria-hidden="true" /></IconButton>
        </div>
        {error ? (
          <ErrorState title="Couldn't load player" onRetry={retry} className="py-10" />
        ) : (
          <div className="flex flex-col gap-4 pb-2">
            <div className="flex items-center gap-4">
              <Skeleton className="w-16 h-16 rounded-full" />
              <div className="flex-1 flex flex-col gap-2">
                <Skeleton className="h-5 w-3/5" />
                <Skeleton className="h-4 w-2/5" />
              </div>
            </div>
            <Skeleton className="h-12" />
            <SkeletonRows count={3} />
          </div>
        )}
      </Sheet>
    );
  }

  const owner = player.owner;
  let availability = null;
  if (owner?.status === 'mine') availability = <StatusPill tone="brand">Your team</StatusPill>;
  else if (owner?.status === 'rostered') availability = <StatusPill tone="neutral">{owner.label || 'Rostered'}</StatusPill>;
  else if (activeLeagueId || owner) availability = <StatusPill tone="neutral">Free agent</StatusPill>;

  const canTrade = owner?.status === 'rostered' && !!onProposeTrade;
  const bio = bioLine(player);
  const draft = draftLine(player.draftInfo);

  return (
    <Sheet open onClose={onClose} ariaLabel={player.name || 'Player'} hideClose>
      {/* Header on Ink: photo, name, team, position, availability, season points */}
      <div className="-mx-4 -mt-2 md:-mx-6 md:-mt-6 mb-4 bg-[var(--brand-ink)] text-white px-4 pt-3 pb-4 md:px-6 md:pt-5">
        <div className="flex justify-end -mr-2">
          <IconButton label="Close" onClick={onClose} className="text-white/80 hover:text-white hover:bg-white/10">
            <X className="w-5 h-5" aria-hidden="true" />
          </IconButton>
        </div>
        <div className="flex items-start gap-4 -mt-4">
          {player.player_image ? (
            <img src={player.player_image} alt="" className="w-16 h-16 rounded-full object-cover bg-white/10 shrink-0" />
          ) : (
            <span aria-hidden="true" className="w-16 h-16 rounded-full bg-white/10 flex items-center justify-center text-lg font-semibold shrink-0">
              {initials(player.name)}
            </span>
          )}
          <div className="flex-1 min-w-0">
            <h2 className="font-sports text-xl font-bold leading-tight break-words">{player.name}</h2>
            <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
              <PositionChip pos={player.pos || 'F'} />
              <PwhlTeamLabel dark code={player.teamCode || 'FA'} logo={player.teamLogo || undefined} />
              {availability}
              {player.isUndroppable && <StatusPill tone="warning">Can't drop</StatusPill>}
            </div>
          </div>
          <div className="shrink-0 text-right">
            {statsLoading ? (
              <Skeleton className="w-16 h-10 bg-white/20" />
            ) : (
              <div className="font-sports text-4xl font-black tabular-nums leading-none text-[var(--brand-highlight)]">
                {formatPoints(player.points)}
              </div>
            )}
            <div className="mt-1 text-xs font-medium text-white/70">PTS</div>
          </div>
        </div>
      </div>

      {(bio || draft) && (
        <div className="mb-4 flex flex-col gap-1 text-sm text-[var(--text-secondary)]">
          {bio && <p>{bio}</p>}
          {draft && <p><span className="font-semibold text-[var(--text-primary)]">Draft</span> · {draft}</p>}
        </div>
      )}

      <section aria-labelledby="player-season" className="mb-5">
        <h3 id="player-season" className="mb-2 text-sm font-semibold text-[var(--text-primary)]">Season</h3>
        {statsLoading ? <Skeleton className="h-12" /> : <StatStrip items={seasonStatItems(player)} />}
      </section>

      <section aria-labelledby="player-games">
        <h3 id="player-games" className="mb-1 text-sm font-semibold text-[var(--text-primary)]">Last 5 games</h3>
        {statsLoading ? (
          <SkeletonRows count={3} />
        ) : (!gameHistory || gameHistory.length === 0) ? (
          <p className="py-4 text-sm text-slate-500">No games yet</p>
        ) : (
          <ul className="divide-y divide-[var(--border-subtle)]">
            {gameHistory.map((game, idx) => (
              <GameLogRow key={game.gameId || idx} game={game} isGoalie={player.pos === 'G'} />
            ))}
          </ul>
        )}
      </section>

      {(primaryAction || canTrade) && (
        <div className="sticky bottom-0 -mx-4 md:-mx-6 mt-4 px-4 md:px-6 pt-3 bg-white border-t border-[var(--border-subtle)] flex gap-2">
          {canTrade && (
            <Button
              variant="secondary"
              size="lg"
              fullWidth={!primaryAction}
              onClick={() => {
                onClose();
                onProposeTrade(player);
              }}
            >
              <ArrowRightLeft className="w-4 h-4" aria-hidden="true" /> Trade
            </Button>
          )}
          {primaryAction && (
            <Button
              variant="primary"
              size="lg"
              fullWidth
              onClick={primaryAction.onClick}
              disabled={primaryAction.disabled}
              loading={primaryAction.loading}
            >
              {primaryAction.disabled && primaryAction.disabledReason ? primaryAction.disabledReason : primaryAction.label}
            </Button>
          )}
        </div>
      )}
    </Sheet>
  );
}
