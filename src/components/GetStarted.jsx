import { useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { createLeague, joinLeague, INVITE_CODE_LENGTH } from '../services/leagueService.js';
import { track } from '../services/analytics';
import { Button, IconButton } from './ui/Button';
import { SegmentedControl, TextField } from './ui/Form';
import { InlineError } from './ui/States';
import InviteCodeInput from './ui/InviteCodeInput';
import { rememberOwnerName, rememberedOwnerName } from '../services/ownerName';
import { userErrorMessage } from '../services/userErrors';

// A new team gets one of these names; the manager can change it later.
const GENERIC_TEAM_NAMES = [
  "Boston Fleet", "Minnesota Frost", "Montreal Victoires", "New York Sirens",
  "Ottawa Charge", "Toronto Sceptres", "Boston Whitecaps", "Minnesota Muskies",
  "Montreal Maroons", "New York Sound", "Ottawa Alerts", "Toronto Aeros",
  "Great Lakes Royals", "East Coast Rush", "North Star Pride", "Wave Athletic Club"
];

const TEAM_COUNT_OPTIONS = [4, 6, 8, 10, 12]; // the commissioner can set any count from 4 to 12 later in LM Tools

const JOIN_ERROR_TEXT = {
  'League not found.': 'No league has this code.',
  'League full.': 'This league is full.',
  'Already joined.': 'You are already in this league.',
};

function randomTeamName() {
  return GENERIC_TEAM_NAMES[Math.floor(Math.random() * GENERIC_TEAM_NAMES.length)];
}

// The commissioner changes the name later in League → LM Toolset.
function defaultLeagueName(firstName) {
  const first = String(firstName || '').trim().split(/\s+/)[0];
  return first ? `${first}'s League` : 'My PWHL League';
}

const MAX_OWNER_NAME = 30; // functions/teamNames.js

/**
 * The "Get Started" screen: join a league by invite code (primary), or create one by
 * choosing only the number of teams. No popups — both flows are inline. Both need the manager's
 * first and last name, which every league member sees with the team name (CEO, 2026-12-04).
 *
 * @param {(leagueId: string, leagueName: string) => void} onLeagueReady called after a create or join succeeds
 * @param {(() => void) | undefined} onBack shown as a Back arrow when the user already has a league open
 */
export default function GetStarted({ onLeagueReady, onBack }) {
  const { currentUser } = useAuth();

  const [joinCode, setJoinCode] = useState('');
  const [joinError, setJoinError] = useState('');
  const [teamCount, setTeamCount] = useState(6);
  const [createError, setCreateError] = useState('');
  const [busy, setBusy] = useState(null); // null | 'join' | 'create'
  const [owner, setOwner] = useState(() => rememberedOwnerName(currentUser));
  const [nameError, setNameError] = useState('');

  const ownerName = { firstName: owner.firstName.trim(), lastName: owner.lastName.trim() };
  const hasName = Boolean(ownerName.firstName && ownerName.lastName);
  const canJoin = joinCode.length === INVITE_CODE_LENGTH && hasName && !busy;
  const setOwnerField = (field) => (e) => { setOwner(o => ({ ...o, [field]: e.target.value })); setNameError(''); };
  // A refused or missing name shows under the name fields; anything else under the button that was used.
  const nameErrorOf = (err) => {
    const text = userErrorMessage(err, '');
    return /name/i.test(text) ? text : '';
  };

  const handleJoin = async (e) => {
    e.preventDefault();
    if (!canJoin) return;
    setJoinError('');
    setBusy('join');
    try {
      const { leagueId, leagueName } = await joinLeague(joinCode, currentUser.uid, randomTeamName(), ownerName);
      rememberOwnerName(currentUser.uid, ownerName);
      track('league_join', { league_id: leagueId });
      setJoinCode('');
      onLeagueReady(leagueId, leagueName);
    } catch (err) {
      console.error(err);
      const nameText = nameErrorOf(err);
      if (nameText) setNameError(nameText);
      else setJoinError(JOIN_ERROR_TEXT[err.message] || "Couldn't join. Try again.");
    } finally {
      setBusy(null);
    }
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    if (busy) return;
    if (!hasName) { setNameError('Enter your first and last name.'); return; }
    setCreateError('');
    setBusy('create');
    try {
      // No season passed: the server uses app_settings/active_season (functions/leagueMembership.js).
      const name = defaultLeagueName(ownerName.firstName);
      const { leagueId } = await createLeague(name, teamCount, currentUser.uid, randomTeamName(), undefined, ownerName);
      rememberOwnerName(currentUser.uid, ownerName);
      track('league_create', { league_id: leagueId, max_teams: teamCount });
      onLeagueReady(leagueId, name, 'manager'); // LM Tools: the commissioner sets the league up next
    } catch (err) {
      console.error(err);
      const nameText = nameErrorOf(err);
      if (nameText) setNameError(nameText);
      else setCreateError("Couldn't create. Try again.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="max-w-md mx-auto px-4 py-6">
      <header className="flex items-center gap-1 mb-6">
        {onBack && (
          <IconButton label="Back" onClick={onBack} className="-ml-3">
            <ArrowLeft className="w-5 h-5" aria-hidden="true" />
          </IconButton>
        )}
        <h2 className="font-sports text-2xl font-bold text-[var(--text-primary)]">Join or start a league</h2>
      </header>

      {/* The manager's name: needed to join or create, shown to the league with the team name */}
      <fieldset className="flex flex-col gap-2 mb-6">
        <legend className="text-sm font-medium text-[var(--text-primary)] mb-1.5">Your name</legend>
        <div className="grid grid-cols-2 gap-3">
          <TextField
            label="First name"
            value={owner.firstName}
            onChange={setOwnerField('firstName')}
            autoComplete="given-name"
            maxLength={MAX_OWNER_NAME}
          />
          <TextField
            label="Last name"
            value={owner.lastName}
            onChange={setOwnerField('lastName')}
            autoComplete="family-name"
            maxLength={MAX_OWNER_NAME}
          />
        </div>
        {nameError
          ? <InlineError>{nameError}</InlineError>
          : <p className="text-xs text-[var(--text-secondary)]">Your league sees it with your team name.</p>}
      </fieldset>

      {/* Join an existing league — the primary action */}
      <form onSubmit={handleJoin} className="flex flex-col gap-3" noValidate>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="invite-code" className="text-sm font-medium text-[var(--text-primary)]">Invite code</label>
          <InviteCodeInput
            id="invite-code"
            value={joinCode}
            onChange={code => { setJoinCode(code); setJoinError(''); }}
            invalid={Boolean(joinError)}
            aria-describedby={joinError ? 'join-error' : undefined}
          />
        </div>
        {joinError && <InlineError><span id="join-error">{joinError}</span></InlineError>}
        <Button type="submit" variant="primary" size="lg" fullWidth loading={busy === 'join'} disabled={!canJoin}>
          Join
        </Button>
      </form>

      <hr className="my-8 border-[var(--border-primary)]" />

      {/* Create a new league */}
      <form onSubmit={handleCreate} className="flex flex-col gap-3" aria-labelledby="create-heading">
        <h3 id="create-heading" className="text-lg font-semibold text-[var(--text-primary)]">Start a league</h3>
        <div className="flex flex-col gap-1.5">
          <span aria-hidden="true" className="text-sm font-medium text-[var(--text-primary)]">Teams</span>
          <SegmentedControl
            label="Teams"
            fullWidth
            options={TEAM_COUNT_OPTIONS.map(n => ({ value: n, label: String(n) }))}
            value={teamCount}
            onChange={setTeamCount}
          />
        </div>
        {createError && <InlineError>{createError}</InlineError>}
        <Button type="submit" variant="secondary" size="lg" fullWidth loading={busy === 'create'} disabled={Boolean(busy) || !hasName}>
          Create
        </Button>
      </form>
    </div>
  );
}
