import { memo, useEffect, useState } from 'react';
import { Switch } from '../ui/Form';
import { Countdown } from '../ui/Countdown';
import { formatCountdown } from '../ui/format';

// Who is picking, which pick, and the pick clock. Ink band, sticky under the app header.
//
// The banner owns the once-a-second clock (2026-12-04): only this band redraws each second, not the whole draft
// room (on the CEO's phone the room's per-second redraw queued taps during a live draft). Memoised, so a room
// render with the same props does not redraw it either. DraftRoom still owns the run-out-clock auto-pick; it
// checks the deadline on its own timer without re-rendering.

const timestampMs = (t) => (t ? t.seconds * 1000 + Math.floor((t.nanoseconds || 0) / 1e6) : null);

// Ticks once a second while `active`; returns the real clock (ms) at the last tick.
function useTick(active) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0); // start from the current second, not the mount time
    const id = setInterval(tick, 1000);
    return () => { clearTimeout(first); clearInterval(id); };
  }, [active]);
  return now;
}

function timerTone(secondsLeft, isMyTurn) {
  if (secondsLeft <= 5) return 'text-red-400';
  if (secondsLeft <= 15) return 'text-amber-300';
  return isMyTurn ? 'text-[var(--brand-highlight)]' : 'text-white';
}

function OnTheClockBanner({
  started,
  isMyTurn,
  teamName,
  round,
  pickNumber,
  deadline = null,      // draft/state pickDeadline (Firestore Timestamp); real-clock basis, set by the server
  autoPickOn,
  autoPickSaving = false, // an auto-pick change is being saved: the switch ignores taps
  onToggleAutoPick,
  lobbyTarget = null,   // before pick 1: the draft time (ISO string) for the lobby countdown
  getNow = null,        // and the league clock (simulated date) it counts on
  lobbyTime = null,     // and the time it starts, "Sat, Dec 6 · 7:00 PM"
}) {
  const showLobbyClock = !started && !!lobbyTarget && !!getNow;
  const now = useTick(started || showLobbyClock);

  const deadlineMs = timestampMs(deadline);
  const secondsLeft = deadlineMs == null ? 60 : Math.max(0, Math.floor((deadlineMs - now) / 1000));
  const warn = started && isMyTurn && secondsLeft <= 10;
  const clock = formatCountdown(secondsLeft * 1000);

  // Keyed on the league clock's second, so a paused simulation clock also pauses the display.
  let lobbyClock = null;
  if (showLobbyClock) {
    const lobbyNow = getNow();
    lobbyClock = (
      <Countdown
        key={Math.floor(lobbyNow.getTime() / 1000)}
        target={new Date(lobbyTarget)}
        now={lobbyNow}
        size="lg"
        className="text-[var(--brand-highlight)]"
      />
    );
  }

  return (
    <section
      aria-label="On the clock"
      className="sticky top-14 md:top-[104px] z-20 -mx-4 md:mx-0 px-4 pt-3 pb-1 md:rounded-xl
        bg-[var(--brand-ink)] text-white shadow-sm"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-sports text-xl font-bold leading-tight truncate">
            {!started ? (lobbyClock ? 'Draft starts in' : 'Draft starting') : isMyTurn ? "You're up" : `${teamName} is picking`}
          </h1>
          {started && (
            <p className="text-sm text-white/70 tabular-nums">Rd {round} · Pick {pickNumber}</p>
          )}
          {!started && lobbyTime && <p className="text-sm text-white/70">{lobbyTime}</p>}
        </div>
        {lobbyClock && <div className="shrink-0">{lobbyClock}</div>}
        {started && (
          <span
            className={`shrink-0 font-sports font-black text-4xl leading-none tabular-nums transition-colors ${timerTone(secondsLeft, isMyTurn)}`}
            aria-label={`${secondsLeft} seconds left`}
            role="timer"
          >
            {clock}
          </span>
        )}
      </div>

      {warn && (
        <p className="mt-1 text-sm font-semibold text-amber-300 tabular-nums" aria-hidden="true">
          Auto-pick in {clock}
        </p>
      )}

      {/* Announces once, when the 10-second warning appears; the text does not change while it shows. */}
      <div aria-live="polite" className="sr-only">
        {warn ? 'Auto-pick in 10 seconds' : ''}
      </div>

      {/* The auto-draft flag lives on the draft document, which exists from pick 1. */}
      {started && <div className="mt-1 border-t border-white/10">
        <Switch
          checked={autoPickOn}
          onChange={onToggleAutoPick}
          disabled={autoPickSaving}
          label="Auto-pick"
          className="!text-white"
        />
      </div>}
      {!started && <div className="pb-2" />}
    </section>
  );
}

export default memo(OnTheClockBanner);
