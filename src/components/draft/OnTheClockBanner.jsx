import { Switch } from '../ui/Form';
import { formatCountdown } from '../ui/format';

// Who is picking, which pick, and the pick clock. Ink band, sticky under the app header.
// Display only: the clock value and the auto-pick handler come from DraftRoom, which owns the timer.

function timerTone(secondsLeft, isMyTurn) {
  if (secondsLeft <= 5) return 'text-red-400';
  if (secondsLeft <= 15) return 'text-amber-300';
  return isMyTurn ? 'text-[var(--brand-highlight)]' : 'text-white';
}

export default function OnTheClockBanner({
  started,
  isMyTurn,
  teamName,
  round,
  pickNumber,
  secondsLeft,
  autoPickOn,
  onToggleAutoPick,
  lobbyClock = null, // before pick 1: a Countdown to the draft time (lobby)
  lobbyTime = null,  // and the time it starts, "Sat, Dec 6 · 7:00 PM"
}) {
  const warn = started && isMyTurn && secondsLeft <= 10;
  const clock = formatCountdown(secondsLeft * 1000);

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
        {!started && lobbyClock && <div className="shrink-0">{lobbyClock}</div>}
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
          label="Auto-pick"
          className="!text-white"
        />
      </div>}
      {!started && <div className="pb-2" />}
    </section>
  );
}
