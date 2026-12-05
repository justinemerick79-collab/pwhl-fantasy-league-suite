/**
 * Browser error reporting (issue #19). Sends each error to the `reportClientError` callable
 * (functions/clientErrors.js), which groups and stores it in `client_errors`; admins read the list in
 * Admin console → Controls → Browser errors. No outside vendor.
 *
 * Rules:
 *  - `reportError()` never throws and never blocks the UI.
 *  - Ids only: no names, emails or free text typed by a manager. The page is sent as a path (no query string), and
 *    the server scrubs emails and URL query strings from every field again.
 *  - On localhost nothing is sent unless `?errorDebug` is in the URL (or localStorage.errorDebug = 'true'), so
 *    development errors do not fill the list. Every report is still logged to the console there with `[errors]`.
 *  - At most MAX_PER_PAGE reports per page load, and the same error once a minute, so a render loop cannot flood
 *    the callable. The server has its own limit per user.
 *  - Error reports do not follow the "Usage data" switch: they hold no personal data and are how a lost save is
 *    found (G1 gate: no data loss).
 */
import { httpsCallable } from 'firebase/functions';
import { functions } from '../firebase.js';

const MAX_PER_PAGE = 20;
const SAME_ERROR_GAP_MS = 60 * 1000;

const isBrowser = typeof window !== 'undefined';
const isLocal = isBrowser && ['localhost', '127.0.0.1'].includes(window.location.hostname);

function readStorage(key) {
  try { return window.localStorage.getItem(key); } catch { return null; }
}
const debugOn = () => isLocal && (window.location.search.includes('errorDebug') || readStorage('errorDebug') === 'true');

let sentThisPage = 0;
const lastSent = new Map(); // key → ms

/**
 * Callable error codes that mean "the server or the network failed", not "the server refused a wrong request".
 * A refusal (invalid-argument, failed-precondition, permission-denied, not-found, already-exists, resource-exhausted)
 * carries a message the screen shows, and is not a bug.
 */
const REPORTED_CALLABLE_CODES = new Set([
  'functions/internal', 'functions/unknown', 'functions/deadline-exceeded', 'functions/data-loss',
  'functions/unavailable', 'functions/unimplemented',
]);

/** Errors the browser itself causes and that say nothing about our code. */
const IGNORED_MESSAGES = [
  /ResizeObserver loop/i,
  /^Script error\.?$/i, // a cross-origin script: no message, no stack
  /^cancel(l)?ed$/i,
];

function errorParts(error) {
  if (error instanceof Error) return { message: error.message || error.name, stack: error.stack || '' };
  if (error && typeof error === 'object') return { message: String(error.message || error.code || 'Unknown error'), stack: String(error.stack || '') };
  return { message: String(error ?? 'Unknown error'), stack: '' };
}

/**
 * Reports one error.
 * @param {unknown} error
 * @param {{ kind?: 'error'|'rejection'|'react'|'callable', source?: string, componentStack?: string,
 *           callable?: string, code?: string }} [context]
 */
export function reportError(error, context = {}) {
  try {
    const { message, stack } = errorParts(error);
    if (IGNORED_MESSAGES.some(re => re.test(message))) return;
    const kind = context.kind || 'error';
    const key = `${kind}|${message}|${context.callable || ''}`;
    const now = Date.now();
    if (now - (lastSent.get(key) || 0) < SAME_ERROR_GAP_MS) return;
    if (sentThisPage >= MAX_PER_PAGE) return;
    lastSent.set(key, now);
    sentThisPage += 1;

    const report = {
      kind,
      message,
      stack,
      componentStack: context.componentStack || '',
      source: context.source || '',
      callable: context.callable || '',
      code: context.code || '',
      page: isBrowser ? window.location.pathname : '',
      release: import.meta.env.VITE_APP_RELEASE || '',
      userAgent: isBrowser ? navigator.userAgent : '',
      leagueId: isBrowser ? readStorage('pwhl_active_league') || '' : '',
    };
    if (isLocal) console.debug('[errors]', report);
    if (!isBrowser || (isLocal && !debugOn())) return;
    httpsCallable(functions, 'reportClientError')(report).catch(() => {});
  } catch {
    // Reporting must never cause a second error.
  }
}

/**
 * Reports a failed callable when the failure is the server's or the network's, not a refusal.
 * Call it from the catch of a callable and re-throw the error yourself.
 */
export function reportCallableFailure(name, error) {
  const code = error?.code || '';
  if (!REPORTED_CALLABLE_CODES.has(code)) return;
  reportError(error, { kind: 'callable', callable: name, code, source: 'callable' });
}

/** Calls a Cloud Function and reports a server or network failure. Same result and errors as httpsCallable. */
export async function callFunction(name, payload) {
  try {
    return await httpsCallable(functions, name)(payload);
  } catch (err) {
    reportCallableFailure(name, err);
    throw err;
  }
}

let installed = false;

/** Adds the window `error` and `unhandledrejection` handlers. Safe to call more than once. */
export function installGlobalErrorHandlers() {
  if (!isBrowser || installed) return;
  installed = true;
  window.addEventListener('error', (event) => {
    // A failed <img> or <script> load fires `error` with no `error` object: not a code error.
    if (!event.error && !event.message) return;
    reportError(event.error || event.message, { kind: 'error', source: 'window.onerror' });
  });
  window.addEventListener('unhandledrejection', (event) => {
    reportError(event.reason, { kind: 'rejection', source: 'unhandledrejection' });
  });
}
