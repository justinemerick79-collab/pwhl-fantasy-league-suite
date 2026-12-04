import { useMemo, useState } from 'react';
import { Plus, Settings, Trophy } from 'lucide-react';
import { Button, IconButton } from '../components/ui/Button';
import { TextField, SearchField, Switch, SegmentedControl } from '../components/ui/Form';
import { Sheet } from '../components/ui/Sheet';
import { EmptyState, ErrorState, InlineError, SkeletonRows, UpdatingIndicator } from '../components/ui/States';
import { PositionChip } from '../components/ui/PositionChip';
import { TeamAvatar } from '../components/ui/TeamAvatar';
import { PlayerRow } from '../components/ui/PlayerRow';
import { SlotPill } from '../components/roster/SlotPill';
import { DayPicker } from '../components/ui/DayPicker';
import { Countdown } from '../components/ui/Countdown';
import { StatusPill } from '../components/ui/StatusPill';
import { StatTable } from '../components/ui/StatTable';
import PwhlTeamLabel from '../components/PwhlTeamLabel';
import { useConfirm, useToast } from '../contexts/FeedbackContext';
import { buildWeek } from './galleryData';

// Dev-only page: every kit component on one screen. Open with `?kit` under `npm run dev`.

function Section({ title, children }) {
  return (
    <section className="flex flex-col gap-3 py-6 border-b border-[var(--border-primary)]">
      <h2 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">{title}</h2>
      {children}
    </section>
  );
}

export default function KitGallery() {
  const toast = useToast();
  const confirm = useConfirm();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [notify, setNotify] = useState(true);
  const [posFilter, setPosFilter] = useState('all');
  const [weekOffset, setWeekOffset] = useState(0);
  const [countdownTarget] = useState(() => Date.now() + (2 * 86400 + 4 * 3600 + 12 * 60 + 9) * 1000);
  const [shortTarget] = useState(() => Date.now() + 42 * 1000);
  const week = useMemo(() => buildWeek(weekOffset), [weekOffset]);
  const [day, setDay] = useState(() => buildWeek(0).today);

  const onDrop = async () => {
    const ok = await confirm({
      title: 'Drop Marie-Philip Poulin?',
      body: 'She goes to waivers for 2 days.',
      confirmLabel: 'Drop Marie-Philip Poulin',
      tone: 'danger',
    });
    toast(ok ? 'Player dropped' : 'Drop cancelled', { tone: ok ? 'success' : 'info', action: ok ? { label: 'Undo', onClick: () => toast('Drop undone') } : undefined });
  };

  return (
    <main className="min-h-dvh bg-[var(--bg-app)] text-[var(--text-primary)]">
      <div className="max-w-md mx-auto px-4 pb-16">
        <header className="pt-6 pb-2">
          <h1 className="font-sports text-2xl font-bold">UI kit</h1>
          <p className="text-sm text-[var(--text-secondary)]">Dev only. Every component, phone width first.</p>
        </header>

        <Section title="Buttons">
          <div className="flex flex-wrap gap-2">
            <Button variant="primary">Draft</Button>
            <Button>Cancel</Button>
            <Button variant="ghost">View all</Button>
            <Button variant="danger">Drop</Button>
            <Button variant="primary" loading>Saving</Button>
            <Button disabled>Disabled</Button>
          </div>
          <Button variant="primary" size="lg" fullWidth>Join league</Button>
          <div className="flex gap-2">
            <IconButton label="Settings"><Settings className="w-5 h-5" /></IconButton>
            <IconButton label="Add player"><Plus className="w-5 h-5" /></IconButton>
          </div>
        </Section>

        <Section title="Form">
          <TextField label="League name" placeholder="Ice Queens" hint="Up to 30 characters" />
          <TextField label="Invite code" inputMode="numeric" defaultValue="12345" error="Enter all 6 digits." />
          <SearchField value={search} onChange={setSearch} label="Search players" placeholder="Search players" />
          <Switch checked={notify} onChange={setNotify} label="Game-day reminders" />
          <SegmentedControl
            label="Position"
            fullWidth
            value={posFilter}
            onChange={setPosFilter}
            options={[{ value: 'all', label: 'All' }, { value: 'F', label: 'F' }, { value: 'D', label: 'D' }, { value: 'G', label: 'G' }]}
          />
        </Section>

        <Section title="Chips, labels, avatars, pills">
          <div className="flex items-center gap-2">
            <PositionChip pos="F" /><PositionChip pos="D" /><PositionChip pos="G" /><PositionChip pos="X" />
            <PositionChip pos="F" size="sm" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <PwhlTeamLabel code="MTL" />
            <PwhlTeamLabel code="TOR" logo="/brand/favicon-32.png" />
            <PwhlTeamLabel code="FA" />
            <span className="inline-flex gap-2 rounded-lg bg-[var(--brand-ink)] p-2">
              <PwhlTeamLabel code="BOS" dark />
              <PwhlTeamLabel dark />
            </span>
          </div>
          <div className="flex items-center gap-2">
            <TeamAvatar name="Ice Queens" mine />
            <TeamAvatar name="Slap Shot Society" />
            <TeamAvatar name="Ice Queens" size="sm" mine />
            <TeamAvatar name="Bench" size="sm" />
          </div>
          <div className="flex flex-wrap gap-2">
            <StatusPill tone="live">LIVE · updated 8:42 PM</StatusPill>
            <StatusPill tone="warning">Final (unofficial)</StatusPill>
            <StatusPill tone="neutral">Final</StatusPill>
            <StatusPill tone="danger">IR</StatusPill>
            <StatusPill tone="brand">Your team</StatusPill>
          </div>
        </Section>

        <Section title="Player rows">
          <div className="rounded-xl border border-[var(--border-primary)] bg-white divide-y divide-[var(--border-subtle)] overflow-hidden">
            <PlayerRow pos="F" name="Sarah Fillier" team="NY" meta="vs BOS 7:00 PM" value="12.5" valueLabel="Points today" onOpen={() => toast('Open Sarah Fillier')} />
            <PlayerRow pos="F" name="Marie-Philip Poulin" team="MTL" meta="@ TOR 4:00 PM" value="8.0" valueLabel="Points today" mine
              badges={<StatusPill tone="warning">DTD</StatusPill>}
              onOpen={() => toast('Open Marie-Philip Poulin')}
              action={<Button variant="danger" onClick={onDrop}>Drop</Button>} />
            <PlayerRow pos="D" name="Renata Fast" team="TOR" meta="Game started" value="3.5" locked lockReason="Her game started at 7:00 PM" onOpen={() => {}} />
            <PlayerRow pos="G" name="Ann-Renée Desbiens" team="FA" meta="No game today" value="0.0" selected onOpen={() => {}} />
            <PlayerRow pos="D" name="Claire Thompson" team="VAN" meta="vs SEA Sat" value="—"
              action={<Button variant="primary">Add</Button>} />
          </div>
          <p className="text-xs text-[var(--text-secondary)]">With headshot and a lead action (Players)</p>
          <div className="rounded-xl border border-[var(--border-primary)] bg-white divide-y divide-[var(--border-subtle)] overflow-hidden">
            <PlayerRow pos="F" name="Sarah Fillier" image="" team="NY" meta="Free agent" value="12.5" onOpen={() => {}}
              lead={<IconButton label="Add Sarah Fillier" onClick={() => toast('Add')}><Plus className="w-5 h-5" aria-hidden="true" /></IconButton>} />
            <PlayerRow pos="D" name="Renata Fast" image="https://invalid.example/none.jpg" team="TOR" meta="Rivals" value="3.5" onOpen={() => {}}
              lead={<span className="block w-11 h-11" aria-hidden="true" />} />
          </div>
          <p className="text-xs text-[var(--text-secondary)]">Roster slot pills: action · locked · past day · move-tray target · current</p>
          <div className="flex items-center gap-1 rounded-xl border border-[var(--border-primary)] bg-white px-1">
            <SlotPill label="F" ariaLabel="Move" onClick={() => toast('Move')} />
            <SlotPill label="BE" ariaLabel="Move" onClick={() => toast('Move')} />
            <SlotPill mode="locked" label="D" ariaLabel="Locked — game started 7:00 PM" onLockedTap={() => toast('Locked — game started 7:00 PM')} />
            <SlotPill mode="text" label="G" />
            <SlotPill mode="target" label="F" ariaLabel="Move here" onClick={() => toast('Moved')} />
            <SlotPill mode="current" label="BE" />
          </div>
          <p className="text-xs text-[var(--text-secondary)]">Compact</p>
          <div className="rounded-xl border border-[var(--border-primary)] bg-white divide-y divide-[var(--border-subtle)] overflow-hidden">
            <PlayerRow density="compact" pos="F" name="Hilary Knight" team="SEA" value="42.5" onOpen={() => {}} />
            <PlayerRow density="compact" pos="F" name="Marie-Philip Poulin" team="MTL" value="38.0" mine locked lockReason="Game started" onOpen={() => {}} />
            <PlayerRow density="compact" pos="G" name="Emerance Maschmeyer" team="OTT" value="21.0" onOpen={() => {}} />
          </div>
          <p className="text-xs text-[var(--text-secondary)]">Card (best available)</p>
          <div className="flex flex-col gap-2">
            <PlayerRow density="card" pos="F" name="Taylor Heise" team="MIN" teamLogo="/brand/favicon-32.png" meta="Proj 48.2 · ADP 3" value="48.2" valueLabel="Projected points"
              onOpen={() => {}} action={<Button variant="primary">Draft</Button>} />
            <PlayerRow density="card" pos="D" name="Ella Shelton" team="NY" meta="Proj 30.1 · ADP 22" value="30.1" valueLabel="Projected points"
              onOpen={() => {}} action={<Button variant="primary">Draft</Button>} />
          </div>
        </Section>

        <Section title="Stat table (≥ 768 px screens)">
          <GalleryStatTable />
        </Section>

        <Section title="Day picker">
          <DayPicker
            days={week.days}
            value={day}
            onChange={setDay}
            onPrevWeek={() => setWeekOffset(w => w - 1)}
            onNextWeek={() => setWeekOffset(w => w + 1)}
            canNext={weekOffset < 2}
            weekLabel={`Week ${7 + weekOffset} · ${week.label}`}
          />
          <p className="text-xs text-[var(--text-secondary)]">Selected: {day}</p>
        </Section>

        <Section title="Countdown">
          <Countdown target={countdownTarget} size="lg" />
          <Countdown target={shortTarget} onDone={() => toast('Countdown done', { tone: 'info' })} />
        </Section>

        <Section title="States">
          <div className="rounded-xl border border-[var(--border-primary)] bg-white">
            <EmptyState icon={<Trophy className="w-8 h-8" />} title="Join or start a league" action={<Button variant="primary">Get started</Button>} />
          </div>
          <div className="rounded-xl border border-[var(--border-primary)] bg-white">
            <ErrorState title="Couldn't load roster" onRetry={() => toast('Retrying', { tone: 'info' })} />
          </div>
          <InlineError>Trade not sent. Try again.</InlineError>
          <UpdatingIndicator />
          <SkeletonRows count={3} />
        </Section>

        <Section title="Feedback">
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => setSheetOpen(true)}>Open sheet</Button>
            <Button onClick={onDrop}>Confirm</Button>
            <Button onClick={() => toast('Lineup saved')}>Toast</Button>
            <Button onClick={() => toast("Couldn't save. Try again.", { tone: 'error' })}>Error toast</Button>
          </div>
        </Section>
      </div>

      <Sheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title="Move Sarah Fillier"
        footer={<Button variant="primary" fullWidth onClick={() => setSheetOpen(false)}>Move</Button>}
      >
        <div className="divide-y divide-[var(--border-subtle)]">
          <PlayerRow pos="F" name="F slot 1" meta="Empty" onOpen={() => {}} />
          <PlayerRow pos="F" name="Bench" meta="Empty" onOpen={() => {}} />
        </div>
      </Sheet>
    </main>
  );
}

// Stat table demo: sticky name column, sortable heads, action cell.
const TABLE_ROWS = [
  { id: '1', pos: 'F', name: 'Sarah Fillier', team: 'NY', gp: 12, g: 7, a: 9, sog: 41, pts: 31.5 },
  { id: '2', pos: 'F', name: 'Marie-Philip Poulin', team: 'MTL', gp: 11, g: 6, a: 10, sog: 38, pts: 30.2 },
  { id: '3', pos: 'D', name: 'Renata Fast', team: 'TOR', gp: 12, g: 2, a: 8, sog: 29, pts: 19.4 },
];
function GalleryStatTable() {
  const [sort, setSort] = useState({ key: 'pts', dir: 'desc' });
  const rows = [...TABLE_ROWS].sort((a, b) => (sort.dir === 'desc' ? b[sort.key] - a[sort.key] : a[sort.key] - b[sort.key]));
  return (
    <StatTable
      columns={[
        { key: 'gp', label: 'GP', align: 'right', sortable: true },
        { key: 'g', label: 'G', align: 'right', sortable: true },
        { key: 'a', label: 'A', align: 'right', sortable: true },
        { key: 'sog', label: 'SOG', align: 'right', sortable: true },
        { key: 'pts', label: 'PTS', align: 'right', sortable: true, format: (v) => v.toFixed(1) },
      ]}
      rows={rows}
      rowKey={(r) => r.id}
      sortKey={sort.key}
      sortDir={sort.dir}
      onSort={(key) => setSort(s => ({ key, dir: s.key === key && s.dir === 'desc' ? 'asc' : 'desc' }))}
      renderName={(r) => <span className="flex items-center gap-2"><PositionChip pos={r.pos} />{r.name}</span>}
      onRowClick={() => {}}
      renderAction={() => <Button>Add</Button>}
    />
  );
}
