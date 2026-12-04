import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, GripVertical, X } from 'lucide-react';
import { IconButton } from '../ui/Button';
import { PlayerRow } from '../ui/PlayerRow';
import { PositionChip } from '../ui/PositionChip';

// The manager's draft queue, best first. Reorder three ways (pwhl-ui-design rule 8: drag is never the only way):
//   - drag the handle (pointer events, so it works with a finger on iPhone; HTML drag-and-drop does not),
//   - arrow keys on the handle,
//   - the up / down buttons.
// Every control is 44 px and labelled. Display only: moves and removals are handlers from DraftRoom.
//
// items: [{ id, name, pos, note }] — `note` is a short reason the player can't be
// drafted now ("D full"), shown on the row.

export default function QueueList({ items, onMove, onRemove, onOpen }) {
  const listRef = useRef(null);
  const handleRefs = useRef(new Map());
  const [drag, setDrag] = useState(null); // { from, over, dy, height, tops }
  const [announce, setAnnounce] = useState('');
  const [focusId, setFocusId] = useState(null);

  // Keep focus on the handle of the player just moved with the keyboard.
  useEffect(() => {
    if (!focusId) return;
    handleRefs.current.get(focusId)?.focus();
  }, [items, focusId]);

  const moveTo = (from, to, viaKeyboard = false) => {
    if (to < 0 || to >= items.length || to === from) return;
    const item = items[from];
    onMove(from, to);
    setAnnounce(`${item.name} moved to ${to + 1} of ${items.length}`);
    if (viaKeyboard) setFocusId(item.id);
  };

  const rowsOf = () => Array.from(listRef.current?.querySelectorAll(':scope > li') || []);

  const onPointerDown = (e, index) => {
    if (e.button !== undefined && e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const rects = rowsOf().map(r => r.getBoundingClientRect());
    setDrag({ from: index, over: index, dy: 0, startY: e.clientY, height: rects[index]?.height || 56, mids: rects.map(r => r.top + r.height / 2) });
  };

  const onPointerMove = (e) => {
    if (!drag) return;
    const dy = e.clientY - drag.startY;
    const center = drag.mids[drag.from] + dy;
    let over = drag.from;
    drag.mids.forEach((mid, i) => {
      if (i < drag.from && center < mid) over = Math.min(over, i);
      if (i > drag.from && center > mid) over = Math.max(over, i);
    });
    setDrag({ ...drag, dy, over });
  };

  const endDrag = () => {
    if (!drag) return;
    const { from, over } = drag;
    setDrag(null);
    if (over !== from) moveTo(from, over);
  };

  const shiftFor = (i) => {
    if (!drag || i === drag.from) return 0;
    if (drag.from < drag.over && i > drag.from && i <= drag.over) return -drag.height;
    if (drag.from > drag.over && i < drag.from && i >= drag.over) return drag.height;
    return 0;
  };

  return (
    <>
      <ol ref={listRef} className="flex flex-col divide-y divide-[var(--border-subtle)]" aria-label="Queue, first pick first">
        {items.map((item, i) => {
          const dragging = drag?.from === i;
          const style = dragging
            ? { transform: `translateY(${drag.dy}px)`, position: 'relative', zIndex: 10 }
            : { transform: `translateY(${shiftFor(i)}px)`, transition: drag ? 'transform 150ms ease' : undefined };
          return (
            <li
              key={item.id}
              style={style}
              className={`flex items-center bg-white ${dragging ? 'shadow-md rounded-lg ring-1 ring-[var(--border-primary)]' : ''}`}
            >
              <button
                type="button"
                ref={(el) => { if (el) handleRefs.current.set(item.id, el); else handleRefs.current.delete(item.id); }}
                aria-label={`Reorder ${item.name}, ${i + 1} of ${items.length}. Drag, or use the arrow keys.`}
                title="Drag to reorder"
                onPointerDown={(e) => onPointerDown(e, i)}
                onPointerMove={onPointerMove}
                onPointerUp={endDrag}
                onPointerCancel={() => setDrag(null)}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowUp') { e.preventDefault(); moveTo(i, i - 1, true); }
                  if (e.key === 'ArrowDown') { e.preventDefault(); moveTo(i, i + 1, true); }
                }}
                className={`shrink-0 w-11 min-h-[44px] self-stretch flex items-center justify-center gap-0.5 rounded-lg
                  text-slate-500 hover:bg-slate-100 touch-none select-none ${dragging ? 'cursor-grabbing' : 'cursor-grab'}`}
              >
                <GripVertical className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="text-xs font-semibold tabular-nums text-[var(--text-primary)]" aria-hidden="true">{i + 1}</span>
              </button>
              <div className="flex-1 min-w-0">
                {/* Two lines: at 375 px the name needs the whole width beside four 44 px controls. */}
                <PlayerRow
                  pos={item.pos}
                  hidePos
                  name={item.name}
                  meta={(
                    <span className="inline-flex items-center gap-1.5">
                      {item.pos && <PositionChip pos={item.pos} size="sm" />}
                      {item.note && <span className="font-semibold text-amber-700">{item.note}</span>}
                    </span>
                  )}
                  onOpen={() => onOpen(item)}
                  className="!bg-transparent"
                />
              </div>
              <IconButton label={`Move ${item.name} up`} onClick={() => moveTo(i, i - 1, true)} disabled={i === 0}
                className="shrink-0 disabled:opacity-30 disabled:cursor-default">
                <ChevronUp className="w-5 h-5" aria-hidden="true" />
              </IconButton>
              <IconButton label={`Move ${item.name} down`} onClick={() => moveTo(i, i + 1, true)} disabled={i === items.length - 1}
                className="shrink-0 disabled:opacity-30 disabled:cursor-default">
                <ChevronDown className="w-5 h-5" aria-hidden="true" />
              </IconButton>
              <IconButton label={`Remove ${item.name} from queue`} onClick={() => onRemove(item)} className="shrink-0 hover:!text-red-700">
                <X className="w-5 h-5" aria-hidden="true" />
              </IconButton>
            </li>
          );
        })}
      </ol>
      <div aria-live="polite" className="sr-only">{announce}</div>
    </>
  );
}
