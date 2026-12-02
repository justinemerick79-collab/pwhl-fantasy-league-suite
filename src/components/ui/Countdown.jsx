import { useEffect, useRef, useState } from 'react';
import { formatCountdown } from './format';

const toMs = (v) => (v instanceof Date ? v.getTime() : Number(v));

// Live countdown to `target` ("2d 04:12:09" / "04:12:09" / "0:42"). Ticks once a second; calls `onDone`
// once at zero. `now` sets the starting clock (tests, simulated dates); the tick then adds real time.
export function Countdown({ target, now, size = 'md', onDone, className = '' }) {
  const targetMs = toMs(target);
  // Fixed at mount: the gap between the given `now` and the real clock.
  const [offset] = useState(() => (now !== undefined ? toMs(now) - Date.now() : 0));
  const [clock, setClock] = useState(() => Date.now() + offset);
  const onDoneRef = useRef(onDone);
  const doneRef = useRef(false);

  useEffect(() => {
    onDoneRef.current = onDone;
  }, [onDone]);

  useEffect(() => {
    doneRef.current = false;
    const tick = () => {
      const t = Date.now() + offset;
      setClock(t);
      if (!doneRef.current && t >= targetMs) {
        doneRef.current = true;
        onDoneRef.current?.();
      }
    };
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [targetMs, offset]);

  const text = formatCountdown(targetMs - clock);
  const targetText = Number.isFinite(targetMs)
    ? new Date(targetMs).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
    : '';
  const sizeClass = size === 'lg' ? 'text-4xl' : 'text-2xl';

  return (
    <span className={`inline-flex ${className}`}>
      <span aria-hidden="true" aria-live="off" className={`font-sports tabular-nums font-black ${sizeClass}`}>{text}</span>
      {targetText && <span className="sr-only">Until {targetText}</span>}
    </span>
  );
}
