/**
 * App error reports (issue #19). Server side: functions/clientErrors.js → Cloud Error Reporting.
 *
 * - `installErrorReporting()` (main.jsx, before anything else loads) catches uncaught errors and unhandled promise
 *   rejections. `reportError(error, { source })` is for errors the app catches itself (the error boundary, the
 *   start-up failure card).
 * - `setErrorContext({ uid, screen, leagueId })` (App.jsx) says where the manager is; each report carries it.
 * - Ids only: no names, emails or free text from the manager. The page path is sent without its query.
 * - No Firebase import: this must work when the app's own code failed to load (a stale page after a deploy).
 * - At most MAX_PER_PAGE reports per page load, and the same error only once.
 * - On localhost nothing is sent (the console still shows the error), except in `?emulator` mode, where reports go
 *   to the Functions emulator, or with `?errorDebug`, where the report is only logged as `[error-report]`.
 */

const MAX_PER_PAGE = 10;
const PROJECT = 'pwhl-fantasy-mobile-26';
const ENDPOINT = '/api/client-error';
const EMULATOR_ENDPOINT = `http://127.0.0.1:5001/${PROJECT}/us-central1/reportClientError`;

const isBrowser = typeof window !== 'undefined';

let context = {};
let sent = 0;
const seen = new Set();
let installed = false;

/** Merge where the manager is now (uid, screen, leagueId). `undefined` values leave a field as it was. */
export function setErrorContext(partial) {
  const next = { ...context };
  for (const [key, value] of Object.entries(partial || {})) {
    if (value !== undefined) next[key] = value === null ? '' : String(value);
  }
  context = next;
}

/** Errors that are not ours or say nothing: browser extensions, ResizeObserver notices, cross-origin "Script error.". */
export function shouldIgnore({ message = '', stack = '' }) {
  const text = `${message}\n${stack}`;
  if (/^(Uncaught )?Script error\.?$/i.test(String(message).trim()) && !stack) return true;
  if (/ResizeObserver loop/i.test(text)) return true;
  if (/(chrome|moz|safari(-web)?)-extension:\/\//i.test(text)) return true;
  return false;
}

/** Same error, same key: the message and the first stack line that names a place. */
export function fingerprint({ name = '', message = '', stack = '' }) {
  const frame = String(stack).split('\n').map(s => s.trim()).find(s => /:\d+:\d+/.test(s)) || '';
  return `${name}|${message}|${frame}`.slice(0, 600);
}

/** Any thrown value → { name, message, stack }. */
export function describe(error) {
  if (error instanceof Error) {
    return { name: error.name || 'Error', message: String(error.message || ''), stack: String(error.stack || '') };
  }
  if (error && typeof error === 'object') {
    // Firebase errors and similar: { code, message }.
    const message = error.message || error.code || safeJson(error);
    return { name: error.name || 'NonError', message: String(message), stack: String(error.stack || '') };
  }
  return { name: 'NonError', message: String(error), stack: '' };
}

function safeJson(value) {
  try { return JSON.stringify(value).slice(0, 300); } catch { return Object.prototype.toString.call(value); }
}

/** The report the server accepts (functions/clientErrors.js#cleanReport cuts each field again). */
export function buildReport(error, { source = 'caught', componentStack = '' } = {}, ctx = context, page = pageInfo()) {
  const d = describe(error);
  return {
    name: d.name.slice(0, 80),
    message: d.message.slice(0, 500),
    stack: d.stack.slice(0, 6000),
    componentStack: String(componentStack || '').slice(0, 3000),
    source,
    screen: ctx.screen || '',
    leagueId: ctx.leagueId || '',
    uid: ctx.uid || '',
    path: page.path,
    userAgent: page.userAgent,
    version: import.meta.env?.VITE_APP_VERSION || 'dev',
  };
}

function pageInfo() {
  if (!isBrowser) return { path: '', userAgent: '' };
  return { path: window.location.pathname, userAgent: (typeof navigator !== 'undefined' && navigator.userAgent) || '' };
}

function where() {
  if (!isBrowser) return 'off';
  const host = window.location.hostname;
  const local = host === 'localhost' || host === '127.0.0.1';
  if (!local) return 'production';
  if (window.location.search.includes('errorDebug')) return 'debug';
  try { if (localStorage.getItem('devEmulator') === 'true') return 'emulator'; } catch { /* storage off */ }
  return 'off';
}

function send(report) {
  const mode = where();
  if (mode === 'off') return;
  if (mode === 'debug') { console.info('[error-report]', report); return; }
  const url = mode === 'emulator' ? EMULATOR_ENDPOINT : ENDPOINT;
  try {
    // text/plain with no-cors: no preflight, and keepalive lets it finish while the page unloads.
    fetch(url, {
      method: 'POST', mode: 'no-cors', keepalive: true,
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify(report),
    }).catch(() => {});
  } catch { /* never throw from the reporter */ }
}

/** Report one error. Never throws. Returns true when a report was sent (or logged in debug mode). */
export function reportError(error, options = {}) {
  try {
    const report = buildReport(error, options);
    if (shouldIgnore(report)) return false;
    const key = fingerprint(report);
    if (seen.has(key) || sent >= MAX_PER_PAGE) return false;
    seen.add(key);
    sent += 1;
    send(report);
    return true;
  } catch {
    return false;
  }
}

/** Catch uncaught errors and unhandled rejections for the whole page. Safe to call twice. */
export function installErrorReporting() {
  if (!isBrowser || installed) return;
  installed = true;
  window.addEventListener('error', (event) => {
    // A failed <img>/<script> load also fires 'error' (capture phase only); we listen in the bubble phase, so
    // only script errors arrive here.
    reportError(event.error || { name: 'Error', message: event.message || 'Script error.' }, { source: 'window.onerror' });
  });
  window.addEventListener('unhandledrejection', (event) => {
    reportError(event.reason ?? 'Unhandled rejection', { source: 'unhandledrejection' });
  });
}

/** Tests only. */
export function _resetForTests() {
  context = {};
  sent = 0;
  seen.clear();
}

export const MAX_REPORTS_PER_PAGE = MAX_PER_PAGE;
