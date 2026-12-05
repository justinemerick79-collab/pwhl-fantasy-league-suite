import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Shield } from 'lucide-react';
import { db } from '../../firebase.js';
import { doc, getDoc } from 'firebase/firestore';
import { Sheet } from '../ui/Sheet';
import { Button, IconButton } from '../ui/Button';
import { PlayerRow } from '../ui/PlayerRow';
import { TeamAvatar } from '../ui/TeamAvatar';
import { EmptyState, ErrorState, InlineError, SkeletonRows } from '../ui/States';
import { useToast } from '../../contexts/FeedbackContext';
import { userErrorMessage } from '../../services/userErrors';
import { loadPlayersById } from '../../services/playerLookup.js';
import { submitTradeProposal } from '../../services/leagueService';
import { getLeagueStage } from '../../services/leagueStage';
import { formatRecord } from '../matchup/matchupFormat';
import { SECTION_TITLE, maxRosterSize, playerInfo } from '../league/leagueFormat';
import { ownerFullName } from '../../services/ownerName';

// Another team's roster in a tray (CEO, 2026-12-04): nearly the whole screen on a phone. After the draft it offers
// "Propose trade", which runs in the same tray: 1 players you get → 2 players you give (+ drops when the trade
// overfills my roster) → 3 summary → Send. Cancel (and Escape / backdrop) in a trade step goes back to the roster;
// the roster view has Close. The trade goes through leagueService.submitTradeProposal (server callable) like the
// League → Moves trade builder.
//
// Open it by rendering with a `team`; `team = null` renders nothing. Callers pass the team as shown on their
// screen (masked by useMaskedTeams when the member hid it).

const POSITIONS = [
  { key: 'F', label: 'Forwards' },
  { key: 'D', label: 'Defence' },
  { key: 'G', label: 'Goalies' },
];

const STEPS = { receive: 1, give: 2, review: 3 };

// Trades are open once the draft is done and until the season is over.
const TRADE_STAGES = ['preseason', 'in_season'];

const CANT_DROP = (
  <span className="inline-flex items-center gap-1 shrink-0 text-xs font-semibold text-amber-700">
    <Shield className="w-3.5 h-3.5" aria-hidden="true" /> Can't drop
  </span>
);

function byPosition(ids, playersMap) {
  const groups = { F: [], D: [], G: [], other: [] };
  ids.forEach(id => {
    const p = playerInfo(playersMap, id);
    (groups[p.pos] || groups.other).push(p);
  });
  Object.values(groups).forEach(list => list.sort((a, b) => a.name.localeCompare(b.name)));
  return groups;
}

// A roster as F / D / G sections. With `selected` + `onToggle` each row is a choice; otherwise display only.
function RosterList({ ids, playersMap, selected, onToggle, disabledIds = [], idPrefix }) {
  const groups = byPosition(ids, playersMap);
  const sections = [...POSITIONS, { key: 'other', label: 'Other' }].filter(s => groups[s.key].length > 0);
  return (
    <div className="flex flex-col gap-4">
      {sections.map(s => (
        <section key={s.key} className="flex flex-col gap-1">
          <h3 id={`${idPrefix}-${s.key}`} className="text-sm font-semibold text-slate-500">
            {s.label} <span className="tabular-nums">({groups[s.key].length})</span>
          </h3>
          <ul aria-labelledby={`${idPrefix}-${s.key}`} className="flex flex-col gap-1">
            {groups[s.key].map(p => {
              const disabled = disabledIds.includes(p.id);
              const isSelected = Boolean(selected?.includes(p.id));
              return (
                <li key={p.id}>
                  <PlayerRow
                    density="compact"
                    pos={p.pos}
                    name={p.name}
                    team={p.teamCode}
                    image={p.image}
                    hidePos
                    selectable={Boolean(onToggle)}
                    selected={isSelected}
                    onOpen={onToggle && !disabled ? () => onToggle(p.id) : undefined}
                    badges={disabled ? CANT_DROP : undefined}
                    className={`rounded-lg ${disabled ? 'opacity-70' : ''}`}
                  />
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

function SummaryList({ title, ids, playersMap }) {
  return (
    <section className="flex flex-col gap-1">
      <h3 className="text-sm font-semibold text-slate-500">{title}</h3>
      <ul className="flex flex-col gap-1">
        {ids.map(id => {
          const p = playerInfo(playersMap, id);
          return (
            <li key={id}>
              <PlayerRow density="compact" pos={p.pos} name={p.name} team={p.teamCode} image={p.image} hidePos className="rounded-lg" />
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function toggle(list, id) {
  return list.includes(id) ? list.filter(x => x !== id) : [...list, id];
}

function TeamRosterTray({ leagueId, league, team, myTeam, onClose, onTradeSent }) {
  const toast = useToast();
  const [step, setStep] = useState('roster'); // roster | receive | give | review
  const [receives, setReceives] = useState([]);
  const [sends, setSends] = useState([]);
  const [drops, setDrops] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [reloadCount, setReloadCount] = useState(0);
  // { key, playersMap, error }: stamped with the rosters it was loaded for, so a stale load never shows.
  const [loaded, setLoaded] = useState({ key: null, playersMap: {}, error: false });

  const theirIds = useMemo(() => (team.players || []).map(String), [team.players]);
  const myIds = useMemo(() => (myTeam?.players || []).map(String), [myTeam?.players]);
  const loadKey = `${team.id}|${theirIds.join(',')}|${myIds.join(',')}|${reloadCount}`;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        let seasonId = league?.season_id;
        if (seasonId === undefined || seasonId === null || seasonId === '') {
          const activeSnap = await getDoc(doc(db, 'app_settings', 'active_season'));
          seasonId = activeSnap.exists() ? activeSnap.data().active_season_id : null;
        }
        const playersMap = await loadPlayersById(seasonId != null ? String(seasonId) : null, [...theirIds, ...myIds]);
        if (!cancelled) setLoaded({ key: loadKey, playersMap, error: false });
      } catch (err) {
        console.error('Error loading team roster:', err);
        if (!cancelled) setLoaded({ key: loadKey, playersMap: {}, error: true });
      }
    })();
    return () => { cancelled = true; };
  }, [loadKey, league?.season_id, theirIds, myIds]);

  const loading = loaded.key !== loadKey;
  const playersMap = loaded.playersMap;

  const stage = getLeagueStage(league);
  const isMine = Boolean(myTeam && team.id === myTeam.id);
  const canTrade = Boolean(myTeam) && !isMine && TRADE_STAGES.includes(stage) && theirIds.length > 0;
  const preDraft = !stage || ['filling', 'unscheduled', 'scheduled', 'lobby', 'drafting'].includes(stage);

  // Drops: an uneven trade that overfills my roster (same rule as the League → Moves trade builder).
  const dropsNeeded = Math.max(0, myIds.length + receives.length - sends.length - maxRosterSize(league));
  const undroppable = (league?.undroppable_players || []).map(String);
  const validDrops = drops.filter(id => !sends.includes(id));

  const backToRoster = () => {
    setStep('roster');
    setReceives([]);
    setSends([]);
    setDrops([]);
    setSubmitError('');
  };

  // Escape / backdrop: inside the trade steps it cancels the trade; on the roster it closes the tray.
  const handleDismiss = () => {
    if (submitting) return;
    if (step === 'roster') onClose();
    else backToRoster();
  };

  const goBack = () => {
    setSubmitError('');
    if (step === 'review') setStep('give');
    else if (step === 'give') setStep('receive');
    else backToRoster();
  };

  const send = async () => {
    if (!myTeam || submitting) return;
    setSubmitting(true);
    setSubmitError('');
    try {
      await submitTradeProposal(leagueId, myTeam.id, team.id, sends, receives, validDrops.slice(0, dropsNeeded));
      toast(`Trade sent to ${team.teamName || 'team'}`);
      onTradeSent?.();
      onClose();
    } catch (err) {
      console.error(err);
      setSubmitError(userErrorMessage(err, "Couldn't send trade. Try again."));
    } finally {
      setSubmitting(false);
    }
  };

  const teamHeader = (
    <div className="flex items-center gap-3 min-w-0">
      <TeamAvatar name={team.teamName} logo={team.logo} size="md" mine={isMine} />
      <div className="min-w-0">
        <h2 className="text-lg font-semibold text-[var(--text-primary)] truncate">{team.teamName || 'Team'}</h2>
        {ownerFullName(team) && <p className="text-sm text-[var(--text-secondary)] truncate">{ownerFullName(team)}</p>}
        {!preDraft && <p className="text-sm text-[var(--text-secondary)] tabular-nums">{formatRecord(team)}</p>}
      </div>
    </div>
  );

  let body;
  let footer = null;

  if (loading) {
    body = <SkeletonRows count={8} />;
  } else if (loaded.error) {
    body = <ErrorState title="Couldn't load roster" onRetry={() => setReloadCount(n => n + 1)} />;
  } else if (step === 'roster') {
    body = theirIds.length === 0
      ? <EmptyState title={preDraft ? 'Roster opens after the draft' : 'No players'} />
      : <RosterList ids={theirIds} playersMap={playersMap} idPrefix="tray-roster" />;
    if (canTrade) {
      footer = <Button variant="primary" fullWidth onClick={() => setStep('receive')}>Propose trade</Button>;
    }
  } else if (step === 'receive') {
    body = (
      <RosterList ids={theirIds} playersMap={playersMap} selected={receives} onToggle={id => setReceives(r => toggle(r, id))} idPrefix="tray-get" />
    );
    footer = (
      <Button variant="primary" fullWidth disabled={receives.length === 0} onClick={() => setStep('give')}>
        {receives.length ? `Next · ${receives.length} selected` : 'Next'}
      </Button>
    );
  } else if (step === 'give') {
    body = (
      <div className="flex flex-col gap-6">
        {myIds.length === 0
          ? <EmptyState title="No players to offer" />
          : <RosterList ids={myIds} playersMap={playersMap} selected={sends} onToggle={id => setSends(s => toggle(s, id))} idPrefix="tray-give" />}
        {dropsNeeded > 0 && (
          <section className="flex flex-col gap-2 border-t border-[var(--border-subtle)] pt-4">
            <h3 className={SECTION_TITLE}>Drop {dropsNeeded} to make room</h3>
            <RosterList
              ids={myIds.filter(id => !sends.includes(id))}
              playersMap={playersMap}
              selected={validDrops}
              onToggle={id => setDrops(d => toggle(d, id))}
              disabledIds={undroppable}
              idPrefix="tray-drop"
            />
          </section>
        )}
      </div>
    );
    const dropsOk = validDrops.length >= dropsNeeded;
    footer = (
      <Button variant="primary" fullWidth disabled={sends.length === 0 || !dropsOk} onClick={() => setStep('review')}>
        {sends.length === 0 ? 'Next' : !dropsOk ? `Drop ${dropsNeeded - validDrops.length} more` : `Next · ${sends.length} selected`}
      </Button>
    );
  } else {
    const dropList = validDrops.slice(0, dropsNeeded);
    body = (
      <div className="flex flex-col gap-5">
        <SummaryList title={`You get from ${team.teamName || 'them'}`} ids={receives} playersMap={playersMap} />
        <SummaryList title="You give" ids={sends} playersMap={playersMap} />
        {dropList.length > 0 && <SummaryList title="You drop" ids={dropList} playersMap={playersMap} />}
        <InlineError>{submitError}</InlineError>
      </div>
    );
    footer = <Button variant="primary" fullWidth loading={submitting} onClick={send}>Send trade</Button>;
  }

  const stepTitle = { receive: 'Players you get', give: 'Players you give', review: 'Trade summary' }[step];

  return (
    <Sheet open onClose={handleDismiss} ariaLabel={step === 'roster' ? `${team.teamName || 'Team'} roster` : `Trade with ${team.teamName || 'team'}: ${stepTitle}`} size="full" hideClose>
      <div className="shrink-0 flex items-start justify-between gap-2 mb-4">
        {step === 'roster' ? (
          <>
            {teamHeader}
            <Button variant="ghost" onClick={onClose} className="-mr-2 shrink-0">Close</Button>
          </>
        ) : (
          <>
            <div className="flex items-center gap-1 min-w-0">
              <IconButton label="Back" onClick={goBack} disabled={submitting} className="-ml-2 shrink-0">
                <ArrowLeft className="w-5 h-5" aria-hidden="true" />
              </IconButton>
              <div className="min-w-0">
                <p className="text-xs font-medium text-[var(--text-secondary)] tabular-nums">Step {STEPS[step]} of 3</p>
                <h2 className="text-lg font-semibold text-[var(--text-primary)] truncate">{stepTitle}</h2>
              </div>
            </div>
            <Button variant="ghost" onClick={backToRoster} disabled={submitting} className="-mr-2 shrink-0">Cancel</Button>
          </>
        )}
      </div>

      {/* Only the list scrolls; the header and the action stay in place. */}
      <div className="flex-1 min-h-0 overflow-y-auto -mx-4 px-4 md:-mx-6 md:px-6 pb-2">{body}</div>

      {footer && (
        <div className="shrink-0 -mx-4 md:-mx-6 px-4 md:px-6 pt-3 bg-white border-t border-[var(--border-subtle)]">
          {footer}
        </div>
      )}
    </Sheet>
  );
}

/**
 * @param {string}      leagueId
 * @param {object}      league     fantasy_leagues doc data (stage, season_id, rosterSettings, undroppable_players)
 * @param {object|null} team       the team to show; null = closed
 * @param {object|null} myTeam     the signed-in manager's team in this league (trade offers come from it)
 * @param {Function}    onClose
 * @param {Function}    [onTradeSent]  after a trade is sent (callers reload their trade list)
 */
export default function TeamRosterSheet({ team, ...rest }) {
  if (!team) return null;
  // Keyed by team: a new team starts on its roster with an empty trade.
  return <TeamRosterTray key={team.id} team={team} {...rest} />;
}
