import { useState } from 'react';
import { Sheet } from '../ui/Sheet';
import { Button } from '../ui/Button';
import { TextField } from '../ui/Form';
import { InlineError } from '../ui/States';
import { setTeamOwnerName } from '../../services/leagueService';
import { userErrorMessage } from '../../services/userErrors';
import { useToast } from '../../contexts/FeedbackContext';

// LM Tools → Teams → pencil: the commissioner enters a team owner's first and last name (CEO, 2026-12-04). Teams made
// before names were required have none; there is no backfill. Saved by setTeamOwnerName (functions/teamNames.js),
// which runs the personal-name check. Mount only while open.
export default function OwnerNameSheet({ leagueId, team, onClose, onSaved }) {
  const toast = useToast();
  const [first, setFirst] = useState(team.ownerFirstName || '');
  const [last, setLast] = useState(team.ownerLastName || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const canSave = Boolean(first.trim() && last.trim()) && !saving;

  const save = async (e) => {
    e?.preventDefault();
    if (!canSave) return;
    setSaving(true);
    setError('');
    try {
      await setTeamOwnerName(leagueId, team.id, first.trim(), last.trim());
      toast('Owner name saved');
      onSaved?.();
      onClose();
    } catch (err) {
      console.error(err);
      setError(userErrorMessage(err, "Couldn't save. Try again."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet
      open
      onClose={saving ? () => {} : onClose}
      title="Owner name"
      footer={(
        <Button variant="primary" size="lg" fullWidth loading={saving} disabled={!canSave} onClick={save}>Save</Button>
      )}
    >
      <form onSubmit={save} className="flex flex-col gap-4">
        <p className="text-sm text-[var(--text-secondary)] truncate">{team.teamName || 'Team'}</p>
        <div className="grid grid-cols-2 gap-3">
          <TextField label="First name" value={first} onChange={e => { setFirst(e.target.value); setError(''); }} maxLength={30} autoFocus />
          <TextField label="Last name" value={last} onChange={e => { setLast(e.target.value); setError(''); }} maxLength={30} />
        </div>
        <InlineError>{error}</InlineError>
        <button type="submit" className="hidden" aria-hidden="true" tabIndex={-1} />
      </form>
    </Sheet>
  );
}
