// One device per manager in the draft room (CEO, 2026-12-03). Pure rules plus the tab's session id;
// the Firestore side is src/hooks/useDraftPresence.js. Doc: fantasy_leagues/{id}/draft_presence/{uid}
//   { sessionId, active, heartbeatAt (server time), claimedAt }
//
// - A tab keeps its session id in sessionStorage: a reload keeps it (no prompt), a new tab gets a new one.
// - "Duplicate tab" copies sessionStorage, so a new tab asks the others on a BroadcastChannel whether its id is
//   taken and takes a fresh one if so.
// - Another session blocks entry only while it is `active` and its heartbeat is newer than PRESENCE_STALE_MS,
//   so a closed tab (no more heartbeats) never blocks entry or causes a false prompt.

export const PRESENCE_HEARTBEAT_MS = 15 * 1000;
// Longer than a minute: browsers slow timers in background tabs to about one a minute.
export const PRESENCE_STALE_MS = 75 * 1000;

const KEY = 'jb_draft_tab_session';
const CHANNEL = 'jb-draft-tab-session';

const toMs = (v) => {
  if (!v) return NaN;
  if (typeof v === 'number') return v;
  if (typeof v.toMillis === 'function') return v.toMillis();
  if (v instanceof Date) return v.getTime();
  return Date.parse(v);
};

/** True when `data` (the presence doc) shows another live session: the "Switch devices?" case. */
export function presenceConflict(data, mySessionId, nowMs = Date.now()) {
  if (!data || !data.sessionId || data.sessionId === mySessionId) return false;
  if (data.active === false) return false;
  const beat = toMs(data.heartbeatAt);
  if (Number.isNaN(beat)) return false;
  return nowMs - beat < PRESENCE_STALE_MS;
}

const newId = () => (globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);

function readStored() {
  try { return sessionStorage.getItem(KEY); } catch { return null; }
}
function store(id) {
  try { sessionStorage.setItem(KEY, id); } catch { /* private mode: the id lives for this page only */ }
}

let current = null;
let ready = null;

function answerOthers(channel) {
  channel.onmessage = (e) => {
    if (e.data?.type === 'hello' && e.data.id === current && e.data.nonce !== channel.nonce) {
      channel.postMessage({ type: 'taken', id: current, to: e.data.nonce });
    }
  };
}

/** This tab's session id. Resolves after other tabs had a moment to say "that id is mine". */
export function tabSessionId() {
  if (ready) return ready;
  current = readStored() || newId();
  store(current);
  if (typeof BroadcastChannel === 'undefined') {
    ready = Promise.resolve(current);
    return ready;
  }
  const channel = new BroadcastChannel(CHANNEL);
  channel.nonce = newId();
  ready = new Promise((resolve) => {
    const asked = current;
    const onTaken = (e) => {
      if (e.data?.type === 'taken' && e.data.to === channel.nonce && e.data.id === asked) {
        current = newId();
        store(current);
      }
    };
    channel.addEventListener('message', onTaken);
    channel.postMessage({ type: 'hello', id: asked, nonce: channel.nonce });
    setTimeout(() => {
      channel.removeEventListener('message', onTaken);
      answerOthers(channel);
      resolve(current);
    }, 200);
  });
  return ready;
}
