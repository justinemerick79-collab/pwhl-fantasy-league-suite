/**
 * Browser error reports → Google Cloud Error Reporting (issue #19).
 *
 * The app (src/services/errorReporting.js) POSTs one small JSON report per error to /api/client-error (a Hosting
 * rewrite to `reportClientError`). This module cleans the report and writes ONE structured log entry with the
 * ReportedErrorEvent type, so Error Reporting groups it with the Cloud Functions' own errors, counts the users it
 * affects, and sends the project's error notifications. Nothing is stored in Firestore.
 *
 * What a report may hold: the error text and stack, the screen, the league id, the uid, the page path (no query),
 * the browser's user agent and the app version. Ids only, never names or emails: an email inside an error text is
 * replaced by "[email]". The uid is what the browser says; it is not checked, it is only a pointer for debugging.
 *
 * Signed-out visitors can report too (a crash before sign-in matters), so the endpoint is open. Limits: fields are
 * cut to fixed sizes, the body to 16 KB, and each server instance accepts 20 reports a minute from one address.
 * The answer is always 204 (or 405 / 413), so a caller learns nothing.
 */

const ERROR_EVENT_TYPE = 'type.googleapis.com/google.devtools.clouderrorreporting.v1beta1.ReportedErrorEvent';
const SERVICE = 'web-app';

const LIMITS = {
  name: 80, message: 500, stack: 6000, componentStack: 3000, source: 40, screen: 60, leagueId: 128, uid: 128,
  path: 200, userAgent: 300, version: 60,
};
const MAX_BODY_BYTES = 16 * 1024;
const RATE_PER_MINUTE = 20;

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;

function text(value, max) {
  if (value === undefined || value === null) return '';
  const s = typeof value === 'string' ? value : String(value);
  return s.replace(EMAIL_RE, '[email]').slice(0, max);
}

/** "/roster?x=1#y" → "/roster". Anything that is not a path is dropped. */
function cleanPath(value) {
  const s = text(value, 1000).split(/[?#]/)[0];
  return s.startsWith('/') ? s.slice(0, LIMITS.path) : '';
}

/** Strip query strings from the URLs inside a stack (a script URL can carry a token). */
function cleanStack(value) {
  return text(value, LIMITS.stack * 2).replace(/(https?:\/\/[^\s?#)]+)[?#][^\s:)]*/g, '$1').slice(0, LIMITS.stack);
}

/**
 * First frame of a stack, for Error Reporting's reportLocation (needed when the stack is not in Node's format,
 * e.g. Safari's "fn@https://…/index.js:1:2345").
 */
function firstFrame(stack) {
  const lines = String(stack || '').split('\n');
  for (const line of lines) {
    // V8 (Chrome, Edge, Android): "    at fn (url:line:col)" or "    at url:line:col"
    let m = line.match(/^\s*at (?:(.+?) \()?(.+?):(\d+):(\d+)\)?\s*$/);
    if (m) return { functionName: m[1] || '(anonymous)', filePath: m[2], lineNumber: Number(m[3]) };
    // WebKit / Gecko (Safari, iPhone, Firefox): "fn@url:line:col"
    m = line.match(/^\s*(.*?)@(.+?):(\d+):(\d+)\s*$/);
    if (m) return { functionName: m[1] || '(anonymous)', filePath: m[2], lineNumber: Number(m[3]) };
  }
  return null;
}

/** The request body as an object: JSON body, or text/plain JSON (fetch with no-cors sends text/plain). */
function readBody(req) {
  const raw = req.rawBody ? req.rawBody.toString('utf8') : (typeof req.body === 'string' ? req.body : null);
  if (raw !== null && raw !== undefined) {
    if (Buffer.byteLength(raw, 'utf8') > MAX_BODY_BYTES) return { tooLarge: true };
    try { return { body: JSON.parse(raw) }; } catch { return { body: null }; }
  }
  return { body: req.body && typeof req.body === 'object' ? req.body : null };
}

/** A clean report, or null when the body is not a report. */
function cleanReport(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const message = text(body.message, LIMITS.message);
  const stack = cleanStack(body.stack);
  if (!message && !stack) return null;
  return {
    name: text(body.name, LIMITS.name) || 'Error',
    message,
    stack,
    componentStack: text(body.componentStack, LIMITS.componentStack),
    source: text(body.source, LIMITS.source) || 'unknown',
    screen: text(body.screen, LIMITS.screen),
    leagueId: text(body.leagueId, LIMITS.leagueId),
    uid: text(body.uid, LIMITS.uid),
    path: cleanPath(body.path),
    userAgent: text(body.userAgent, LIMITS.userAgent),
    version: text(body.version, LIMITS.version) || 'unknown',
  };
}

/**
 * The log entry Error Reporting reads: `message` holds "Name: message" and the stack (that is the text it groups
 * on), the rest is context.
 */
function toLogEntry(report) {
  const head = `${report.name}: ${report.message}`.trim();
  // A V8 stack already starts with "Name: message"; a Safari stack has only frames.
  const body = report.stack && report.stack.startsWith(head) ? report.stack : [head, report.stack].filter(Boolean).join('\n');
  const frame = firstFrame(report.stack);
  return {
    message: body,
    fields: {
      '@type': ERROR_EVENT_TYPE,
      serviceContext: { service: SERVICE, version: report.version },
      context: {
        httpRequest: { url: report.path || undefined, userAgent: report.userAgent || undefined },
        user: report.uid || undefined,
        reportLocation: frame || { filePath: report.path || 'unknown', lineNumber: 0, functionName: report.source },
      },
      clientError: {
        source: report.source,
        screen: report.screen || undefined,
        leagueId: report.leagueId || undefined,
        componentStack: report.componentStack || undefined,
      },
    },
  };
}

/** In-memory limit per caller address, per server instance. */
function createRateLimiter({ perMinute = RATE_PER_MINUTE, now = () => Date.now() } = {}) {
  const hits = new Map();
  return function allow(key) {
    const t = now();
    const windowStart = t - 60 * 1000;
    const list = (hits.get(key) || []).filter((x) => x > windowStart);
    if (list.length >= perMinute) { hits.set(key, list); return false; }
    list.push(t);
    hits.set(key, list);
    if (hits.size > 5000) hits.clear(); // never grows without end
    return true;
  };
}

const defaultLimiter = createRateLimiter();

/**
 * HTTP handler. `logger` is firebase-functions' logger (only its `write` is used; tests pass a stand-in).
 * Returns what it logged (or null), for tests.
 */
function handleClientError(req, res, { logger, limiter = defaultLimiter } = {}) {
  // The emulator and any non-Hosting caller: plain text body, no preflight needed; answer CORS anyway.
  res.set('Access-Control-Allow-Origin', '*');
  if (req.method === 'OPTIONS') {
    res.set('Access-Control-Allow-Methods', 'POST');
    res.set('Access-Control-Allow-Headers', 'Content-Type');
    res.status(204).send('');
    return null;
  }
  if (req.method !== 'POST') { res.status(405).send(''); return null; }

  const { body, tooLarge } = readBody(req);
  if (tooLarge) { res.status(413).send(''); return null; }

  const ip = (req.headers && (req.headers['x-forwarded-for'] || '')).split(',')[0].trim() || req.ip || 'unknown';
  if (!limiter(ip)) { res.status(204).send(''); return null; }

  const report = cleanReport(body);
  if (!report) { res.status(204).send(''); return null; }

  const entry = toLogEntry(report);
  // write(), not error(): error() appends this server's own stack to the message, which would spoil the grouping.
  logger.write({ severity: 'ERROR', message: entry.message, ...entry.fields });
  res.status(204).send('');
  return entry;
}

module.exports = {
  handleClientError, cleanReport, toLogEntry, firstFrame, createRateLimiter, cleanPath,
  LIMITS, MAX_BODY_BYTES, RATE_PER_MINUTE, ERROR_EVENT_TYPE, SERVICE,
};
