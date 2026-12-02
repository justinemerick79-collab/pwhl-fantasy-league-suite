import { Copy, Share2 } from 'lucide-react';
import { Button } from '../ui/Button';
import { formatInviteCode } from '../matchup/matchupFormat';
import { CARD } from './leagueFormat';

// The league's invite code with Copy and (where the device supports it) Share. Every member may see and
// share it (CEO, 2026-12-01). Used by League → Teams and League → Tools.

function canShare() {
  return typeof navigator !== 'undefined' && typeof navigator.share === 'function';
}

export default function InviteCard({ inviteCode, copied, onCopy }) {
  const sharing = canShare();
  const share = async () => {
    try {
      await navigator.share({ title: 'Jailbreak Fantasy Hockey', text: `Join my league. Invite code: ${inviteCode}` });
    } catch (err) {
      if (err?.name !== 'AbortError') console.error(err);
    }
  };
  return (
    <section className={`${CARD} p-4 text-center`}>
      <h2 className="text-sm font-semibold text-slate-500">Invite code</h2>
      <p className="font-sports text-4xl font-bold tabular-nums tracking-wide text-[var(--text-primary)] mt-1 select-all">
        {formatInviteCode(inviteCode)}
      </p>
      <div className="mt-4 flex gap-2 justify-center">
        <Button variant={sharing ? 'secondary' : 'primary'} onClick={onCopy} className="flex-1 md:flex-none">
          <Copy className="w-4 h-4" aria-hidden="true" /> {copied ? 'Copied' : 'Copy'}
        </Button>
        {sharing && (
          <Button variant="primary" onClick={share} className="flex-1 md:flex-none">
            <Share2 className="w-4 h-4" aria-hidden="true" /> Share
          </Button>
        )}
      </div>
    </section>
  );
}
