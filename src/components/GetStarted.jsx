import { useState } from 'react';
import { Trophy, Ticket } from 'lucide-react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../firebase.js';
import { useAuth } from '../contexts/AuthContext';
import { createLeague, joinLeague, normalizeInviteCode, INVITE_CODE_LENGTH } from '../services/leagueService.js';
import { track } from '../services/analytics';

// A new team gets one of these names; the manager can change it later.
const GENERIC_TEAM_NAMES = [
  "Boston Fleet", "Minnesota Frost", "Montreal Victoires", "New York Sirens",
  "Ottawa Charge", "Toronto Sceptres", "Boston Whitecaps", "Minnesota Muskies",
  "Montreal Maroons", "New York Sound", "Ottawa Alerts", "Toronto Aeros",
  "Great Lakes Royals", "East Coast Rush", "North Star Pride", "Wave Athletic Club"
];

const TEAM_COUNT_OPTIONS = [4, 6, 8, 10];

const JOIN_ERROR_TEXT = {
  'League not found.': 'No league uses this code. Check the code and try again.',
  'League full.': 'This league is full. No more teams can join.',
  'Already joined.': 'You are already in this league.',
};

function randomTeamName() {
  return GENERIC_TEAM_NAMES[Math.floor(Math.random() * GENERIC_TEAM_NAMES.length)];
}

// The commissioner changes the name later in League → LM Toolset.
function defaultLeagueName(user) {
  const first = (user?.displayName || '').trim().split(/\s+/)[0];
  return first ? `${first}'s League` : 'My PWHL League';
}

/**
 * The "Get Started" screen: join a league by invite code, or create one by
 * choosing only the number of teams. No popups — both flows are inline.
 *
 * @param {(leagueId: string, leagueName: string) => void} onLeagueReady called after a create or join succeeds
 * @param {(() => void) | undefined} onBack shown as "Back to my league" when the user already has a league open
 */
export default function GetStarted({ onLeagueReady, onBack }) {
  const { currentUser } = useAuth();

  const [joinCode, setJoinCode] = useState('');
  const [joinError, setJoinError] = useState('');
  const [teamCount, setTeamCount] = useState(6);
  const [createError, setCreateError] = useState('');
  const [busy, setBusy] = useState(null); // null | 'join' | 'create'

  const canJoin = joinCode.length === INVITE_CODE_LENGTH && !busy;

  const handleJoin = async (e) => {
    e.preventDefault();
    if (!canJoin) return;
    setJoinError('');
    setBusy('join');
    try {
      const { leagueId, leagueName } = await joinLeague(joinCode, currentUser.uid, randomTeamName());
      track('league_join', { league_id: leagueId });
      setJoinCode('');
      onLeagueReady(leagueId, leagueName);
    } catch (err) {
      console.error(err);
      setJoinError(JOIN_ERROR_TEXT[err.message] || err.message || 'Could not join the league. Try again.');
    } finally {
      setBusy(null);
    }
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    if (busy) return;
    setCreateError('');
    setBusy('create');
    try {
      // Read the active season now, not from context: the context starts with a
      // placeholder season until its listener loads, and a league must store the
      // real one (every server job keys off season_id).
      const seasonSnap = await getDoc(doc(db, 'app_settings', 'active_season'));
      const seasonId = seasonSnap.exists() ? seasonSnap.data().active_season_id : null;
      const name = defaultLeagueName(currentUser);
      const { leagueId } = await createLeague(name, teamCount, currentUser.uid, randomTeamName(), seasonId);
      track('league_create', { league_id: leagueId, max_teams: teamCount });
      onLeagueReady(leagueId, name);
    } catch (err) {
      console.error(err);
      setCreateError(err.message || 'Could not create the league. Try again.');
    } finally {
      setBusy(null);
    }
  };

  const cardClass = 'bg-white border p-8 rounded-xl flex flex-col';
  const labelClass = 'block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2';
  const fieldClass = 'w-full bg-white border rounded-lg px-4 py-3 text-sm text-slate-800 focus:outline-none focus:border-slate-500 transition-colors';
  const errorClass = 'mt-3 text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 px-3 py-2 rounded-lg';

  return (
    <div className="space-y-10">
      <header className="text-center mb-4 max-w-md mx-auto">
        <h2 className="font-sports text-3xl font-extrabold text-slate-800 leading-tight">Get Started</h2>
        <p className="text-sm text-slate-500 font-medium mt-2">Join a league with an invite code, or create a new league.</p>
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="mt-3 text-xs font-semibold text-slate-500 hover:text-slate-800 underline underline-offset-2 cursor-pointer"
          >
            Back to my league
          </button>
        )}
      </header>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Join an existing league */}
        <form onSubmit={handleJoin} className={cardClass} style={{ borderColor: '#E5E5E3' }} aria-labelledby="join-heading">
          <div className="text-center mb-6">
            <Ticket className="w-7 h-7 text-slate-400 mx-auto mb-4" />
            <h3 id="join-heading" className="text-base font-bold text-slate-800">Join a League</h3>
            <p className="text-xs text-slate-500 mt-2">Type the invite code from your commissioner.</p>
          </div>
          <label htmlFor="invite-code" className={labelClass}>Invite code</label>
          <input
            id="invite-code"
            type="text"
            inputMode="numeric"
            autoComplete="off"
            value={joinCode}
            onChange={e => { setJoinCode(normalizeInviteCode(e.target.value).slice(0, INVITE_CODE_LENGTH)); setJoinError(''); }}
            placeholder={'0'.repeat(INVITE_CODE_LENGTH)}
            maxLength={INVITE_CODE_LENGTH + 2}
            className={`${fieldClass} text-center font-bold tracking-[0.4em] placeholder-slate-300`}
            style={{ borderColor: '#E5E5E3' }}
            aria-invalid={Boolean(joinError)}
            aria-describedby={joinError ? 'join-error' : undefined}
          />
          {joinError && <div id="join-error" role="alert" className={errorClass}>{joinError}</div>}
          <div className="h-6 shrink-0" />
          <button
            type="submit"
            disabled={!canJoin}
            className="w-full py-3 rounded-lg text-xs font-semibold text-white active:scale-95 transition-transform mt-auto cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed disabled:active:scale-100"
            style={{ backgroundColor: '#4A5568' }}
          >
            {busy === 'join' ? 'Joining…' : 'Join League'}
          </button>
        </form>

        {/* Create a new league */}
        <form onSubmit={handleCreate} className={cardClass} style={{ borderColor: '#E5E5E3' }} aria-labelledby="create-heading">
          <div className="text-center mb-6">
            <Trophy className="w-7 h-7 text-slate-400 mx-auto mb-4" />
            <h3 id="create-heading" className="text-base font-bold text-slate-800">Create a League</h3>
            <p className="text-xs text-slate-500 mt-2">You are the commissioner. Change the name and rules later in LM Toolset.</p>
          </div>
          <label htmlFor="team-count" className={labelClass}>Number of teams</label>
          <select
            id="team-count"
            value={teamCount}
            onChange={e => setTeamCount(parseInt(e.target.value, 10))}
            className={`${fieldClass} cursor-pointer`}
            style={{ borderColor: '#E5E5E3' }}
          >
            {TEAM_COUNT_OPTIONS.map(n => <option key={n} value={n}>{n} teams</option>)}
          </select>
          {createError && <div role="alert" className={errorClass}>{createError}</div>}
          <div className="h-6 shrink-0" />
          <button
            type="submit"
            disabled={Boolean(busy)}
            className="w-full py-3 rounded-lg text-xs font-semibold text-white active:scale-95 transition-transform mt-auto cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            style={{ backgroundColor: '#4A5568' }}
          >
            {busy === 'create' ? 'Creating…' : 'Create League'}
          </button>
        </form>
      </div>
    </div>
  );
}
