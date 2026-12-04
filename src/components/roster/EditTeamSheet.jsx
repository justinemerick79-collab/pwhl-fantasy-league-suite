import { useEffect, useRef, useState } from 'react';
import { Check, ImagePlus } from 'lucide-react';
import { Sheet } from '../ui/Sheet';
import { Button } from '../ui/Button';
import { SegmentedControl, TextField } from '../ui/Form';
import { InlineError } from '../ui/States';
import { TeamAvatar } from '../ui/TeamAvatar';
import { LOGO_COLORS, LOGO_ICONS, DEFAULT_LOGO_COLOR } from '../ui/teamLogoPresets';
import { useToast } from '../../contexts/FeedbackContext';
import {
  LOGO_ACCEPT, LogoError, importTeamLogoFromUrl, prepareLogoImage, saveTeamName, saveTeamProfile, uploadTeamLogo,
} from '../../services/teamLogo';

// Roster → Edit team: the team name and logo (a built-in icon, an uploaded image, or an image from a web link).
// Architecture: functions/teamLogos.js. Mount only while open, so every opening starts from the saved team.

const MODES = [
  { value: 'icons', label: 'Icons' },
  { value: 'upload', label: 'Upload' },
  { value: 'link', label: 'Link' },
];

function errorText(err, fallback) {
  if (err instanceof LogoError) return err.message;
  // Callable errors (setTeamName, uploadTeamLogo, importTeamLogo) carry a message written for the manager.
  if (String(err?.code || '').startsWith('functions/') && err.message && err.code !== 'functions/internal') return err.message;
  if (String(err?.code || '').includes('permission-denied')) return "You can't change this team.";
  return fallback;
}

export default function EditTeamSheet({ leagueId, team, onClose, onSaved }) {
  const toast = useToast();
  const current = team.logo || null;
  const [name, setName] = useState(team.teamName || '');
  const [mode, setMode] = useState(current?.type === 'image' ? (current.source === 'link' ? 'link' : 'upload') : 'icons');
  // The logo being chosen: undefined = unchanged; null = remove; else the new value (upload/link resolved on save).
  const [draft, setDraft] = useState(undefined);
  const [upload, setUpload] = useState(null); // { blob, url } of a prepared image
  const [link, setLink] = useState('');
  const [preparing, setPreparing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const fileRef = useRef(null);

  // Free the preview's object URL when it is replaced or the sheet closes.
  useEffect(() => () => { if (upload?.url) URL.revokeObjectURL(upload.url); }, [upload]);

  const preset = draft?.type === 'preset' ? draft : (draft === undefined && current?.type === 'preset' ? current : null);
  const previewLogo = draft === undefined ? current : draft;
  const trimmed = name.trim();
  const nameChanged = trimmed !== (team.teamName || '');
  const logoChanged = draft !== undefined;
  const checkingImage = draft?.type === 'upload-pending' || draft?.type === 'link-pending';
  const canSave = trimmed.length > 0 && (nameChanged || logoChanged) && !preparing && !saving;

  const pickPreset = (id, color) => {
    setError('');
    setDraft({ type: 'preset', id, color: color || preset?.color || DEFAULT_LOGO_COLOR });
  };

  const onFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    setPreparing(true);
    try {
      const blob = await prepareLogoImage(file);
      setUpload({ blob, url: URL.createObjectURL(blob) });
      setDraft({ type: 'upload-pending' });
    } catch (err) {
      setError(errorText(err, "That image can't be used. Try another."));
    } finally {
      setPreparing(false);
    }
  };

  const onLinkChange = (value) => {
    setLink(value);
    setError('');
    setDraft(value.trim() ? { type: 'link-pending', url: value.trim() } : undefined);
  };

  // What the preview shows for a pending upload or link (the link is fetched by the server on save).
  const shownLogo = previewLogo?.type === 'upload-pending' ? { type: 'image', url: upload?.url }
    : previewLogo?.type === 'link-pending' ? { type: 'image', url: previewLogo.url }
      : previewLogo;

  const save = async (e) => {
    e?.preventDefault();
    if (!canSave) return;
    setSaving(true);
    setError('');
    try {
      const changes = {};
      // The name goes through the server's name filter first (setTeamName), so a refused name changes nothing.
      const savedName = nameChanged ? await saveTeamName(leagueId, team.id, trimmed) : team.teamName;
      let logo = current;
      if (logoChanged) {
        if (draft?.type === 'upload-pending') {
          logo = await uploadTeamLogo({ leagueId, teamId: team.id, blob: upload.blob }); // the server checks and saves it
        } else if (draft?.type === 'link-pending') {
          logo = await importTeamLogoFromUrl(leagueId, team.id, draft.url); // the server saves it
        } else {
          logo = draft; // a preset, or null to remove
          changes.logo = logo;
        }
      }
      if (Object.keys(changes).length > 0) await saveTeamProfile(leagueId, team.id, changes);
      onSaved?.({ teamName: savedName, logo });
      toast('Team saved');
      onClose();
    } catch (err) {
      console.error('Error saving team:', err);
      setError(errorText(err, "Couldn't save. Try again."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet
      open
      onClose={saving ? () => {} : onClose}
      title="Edit team"
      footer={(
        <Button variant="primary" size="lg" fullWidth loading={saving} disabled={!canSave} onClick={save}>
          {saving && checkingImage ? 'Checking image…' : 'Save'}
        </Button>
      )}
    >
      <form onSubmit={save} className="flex flex-col gap-5">
        <div className="flex flex-col items-center gap-2 pt-1">
          <TeamAvatar name={trimmed || team.teamName} logo={shownLogo} size="xl" />
          {(previewLogo || current) && (
            <button
              type="button"
              onClick={() => { setDraft(current ? null : undefined); setUpload(null); setLink(''); setError(''); }}
              disabled={!previewLogo}
              className="min-h-[44px] px-3 text-sm font-semibold text-slate-600 hover:text-[var(--text-primary)]
                disabled:opacity-40 cursor-pointer disabled:cursor-default"
            >
              Remove logo
            </button>
          )}
        </div>

        <TextField
          label="Team name"
          value={name}
          onChange={e => setName(e.target.value)}
          maxLength={30}
          autoComplete="off"
          required
        />

        <fieldset className="flex flex-col gap-3">
          <legend className="text-sm font-medium text-[var(--text-primary)] mb-1.5">Logo</legend>
          <SegmentedControl label="Logo source" options={MODES} value={mode} onChange={(m) => { setMode(m); setError(''); }} fullWidth />

          {mode === 'icons' && (
            <>
              <div role="group" aria-label="Icon" className="grid grid-cols-6 gap-2">
                {Object.entries(LOGO_ICONS).map(([id, Icon]) => {
                  const selected = preset?.id === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-label={id}
                      aria-pressed={selected}
                      onClick={() => pickPreset(id)}
                      className={`aspect-square min-h-[44px] rounded-xl border flex items-center justify-center cursor-pointer
                        transition-colors ${selected
                          ? 'border-[var(--brand-primary)] bg-[var(--brand-primary-tint)] text-[var(--brand-primary-hover)]'
                          : 'border-[var(--border-primary)] bg-white text-slate-600 hover:bg-slate-50'}`}
                    >
                      <Icon className="w-5 h-5" aria-hidden="true" />
                    </button>
                  );
                })}
              </div>
              <div role="group" aria-label="Colour" className="flex gap-2 justify-between">
                {Object.entries(LOGO_COLORS).map(([key, c]) => {
                  const selected = (preset?.color || DEFAULT_LOGO_COLOR) === key && Boolean(preset);
                  return (
                    <button
                      key={key}
                      type="button"
                      aria-label={c.label}
                      aria-pressed={selected}
                      onClick={() => pickPreset(preset?.id || 'shield', key)}
                      className={`w-11 h-11 rounded-full flex items-center justify-center cursor-pointer ${c.className}
                        ${selected ? 'ring-2 ring-offset-2 ring-[var(--brand-primary)]' : ''}`}
                    >
                      {selected && <Check className="w-5 h-5" aria-hidden="true" />}
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {mode === 'upload' && (
            <>
              <input ref={fileRef} type="file" accept={LOGO_ACCEPT} onChange={onFile} className="sr-only" tabIndex={-1} aria-hidden="true" />
              <Button variant="secondary" fullWidth loading={preparing} onClick={() => fileRef.current?.click()}>
                {!preparing && <ImagePlus className="w-4 h-4" aria-hidden="true" />} Choose image
              </Button>
              <p className="text-xs text-[var(--text-secondary)] text-center">PNG, JPEG, WebP or GIF · up to 10 MB · cropped square</p>
            </>
          )}

          {mode === 'link' && (
            <TextField
              label="Image link"
              type="url"
              inputMode="url"
              placeholder="https://…"
              value={link}
              onChange={e => onLinkChange(e.target.value)}
              autoComplete="off"
              hint="Up to 5 MB · we keep our own copy"
            />
          )}
        </fieldset>

        <InlineError>{error}</InlineError>
      </form>
    </Sheet>
  );
}
