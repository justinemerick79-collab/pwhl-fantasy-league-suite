/**
 * test-client-errors.js — app error reports → Cloud Error Reporting (issue #19).
 * Pure logic, no emulator: `npx tsx test-client-errors.js`.
 * With the Functions emulator it also posts one real report to it:
 *   firebase emulators:exec --only functions "npx tsx test-client-errors.js"
 *
 *   1. server: a report is cleaned (sizes, emails, query strings, path) and logged once as a ReportedErrorEvent
 *   2. server: Chrome and Safari stacks give a report location; a stack-less report still has one
 *   3. server: wrong method, bad body, too large, rate limit — nothing logged, nothing told
 *   4. browser: noise is ignored, the same error is sent once, at most 10 a page, context and path travel with it
 *   5. (emulator only) the deployed handler answers 204 to a real POST
 */
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const server = require("./functions/clientErrors.js");

let failed = 0;
const check = (ok, label) => { console.log(`${ok ? "✅" : "❌"} ${label}`); if (!ok) failed++; };

function fakeRes() {
  const res = { statusCode: 0, headers: {}, body: undefined };
  res.set = (k, v) => { res.headers[k] = v; return res; };
  res.status = (c) => { res.statusCode = c; return res; };
  res.send = (b) => { res.body = b; return res; };
  return res;
}
function fakeLogger() {
  const entries = [];
  return { entries, write: (e) => entries.push(e) };
}
const req = (body, { method = "POST", ip = "1.2.3.4", raw = true } = {}) => ({
  method,
  headers: { "x-forwarded-for": `${ip}, 10.0.0.1` },
  rawBody: raw ? Buffer.from(typeof body === "string" ? body : JSON.stringify(body)) : undefined,
  body: raw ? undefined : body,
});

const chromeStack = "TypeError: Cannot read properties of undefined (reading 'teamName')\n" +
  "    at Wd (https://pwhl-fantasy-mobile-26.web.app/assets/Roster-Ab12.js?v=3&token=secret:1:2345)\n" +
  "    at https://pwhl-fantasy-mobile-26.web.app/assets/index-XYZ.js:9:88";
const safariStack = "Wd@https://pwhl-fantasy-mobile-26.web.app/assets/Roster-Ab12.js:1:2345\n" +
  "@https://pwhl-fantasy-mobile-26.web.app/assets/index-XYZ.js:9:88";

// ── 1 ──
{
  const logger = fakeLogger();
  const res = fakeRes();
  const limiter = server.createRateLimiter();
  server.handleClientError(req({
    name: "TypeError", message: "Cannot read properties of undefined (reading 'teamName') for jo@example.com",
    stack: chromeStack, componentStack: "\n    at Roster", source: "render", screen: "roster", leagueId: "L1", uid: "u1",
    path: "/roster?league=L1#x", userAgent: "Mozilla/5.0 (iPhone)", version: "abc1234", extra: "ignored",
  }), res, { logger, limiter });
  const e = logger.entries[0];
  check(res.statusCode === 204 && logger.entries.length === 1, "a report is logged once and the answer is 204");
  check(e?.severity === "ERROR" && e["@type"] === server.ERROR_EVENT_TYPE, "it is an ERROR with the ReportedErrorEvent type");
  check(e?.serviceContext?.service === "web-app" && e.serviceContext.version === "abc1234", "service web-app, version from the build");
  check(e?.message.startsWith("TypeError: Cannot read properties") && e.message.includes("at Wd ("), "the message is the stack, starting with name: message");
  check(!e?.message.includes("jo@example.com") && e.message.includes("[email]"), "an email in the error text is replaced");
  check(!e?.message.includes("token=secret") && e.message.includes("Roster-Ab12.js:1:2345"), "query strings are removed from stack URLs");
  check(e?.context?.httpRequest?.url === "/roster" && e.context.user === "u1", "path without query or hash; uid as the user");
  check(e?.clientError?.screen === "roster" && e.clientError.leagueId === "L1" && e.clientError.source === "render", "screen, league and source travel");
  check(!("extra" in e) && !JSON.stringify(e).includes("ignored"), "unknown fields are dropped");
  const long = server.cleanReport({ message: "x".repeat(5000), stack: "y".repeat(20000), screen: "s".repeat(500) });
  check(long.message.length === server.LIMITS.message && long.stack.length === server.LIMITS.stack && long.screen.length === server.LIMITS.screen, "fields are cut to their limits");
  check(server.cleanPath("https://evil.example/x") === "" && server.cleanPath("/help/a?b") === "/help/a", "only a path is kept as the page");
}

// ── 2 ──
{
  check(JSON.stringify(server.firstFrame(chromeStack)) === JSON.stringify({ functionName: "Wd", filePath: "https://pwhl-fantasy-mobile-26.web.app/assets/Roster-Ab12.js?v=3&token=secret", lineNumber: 1 }), "Chrome frame parsed");
  const s = server.toLogEntry(server.cleanReport({ name: "TypeError", message: "boom", stack: safariStack }));
  check(s.fields.context.reportLocation.functionName === "Wd" && s.fields.context.reportLocation.lineNumber === 1, "Safari frame parsed");
  check(s.message.startsWith("TypeError: boom\nWd@"), "a Safari stack gets name: message on top");
  const n = server.toLogEntry(server.cleanReport({ message: "Unhandled", source: "unhandledrejection", path: "/" }));
  check(n.fields.context.reportLocation.functionName === "unhandledrejection" && n.message === "Error: Unhandled", "a report with no stack still has a location");
}

// ── 3 ──
{
  const logger = fakeLogger();
  const limiter = server.createRateLimiter({ perMinute: 3 });
  let res = fakeRes();
  server.handleClientError(req({ message: "x" }, { method: "GET" }), res, { logger, limiter });
  check(res.statusCode === 405, "GET is refused (405)");
  res = fakeRes();
  server.handleClientError({ method: "OPTIONS", headers: {} }, res, { logger, limiter });
  check(res.statusCode === 204 && res.headers["Access-Control-Allow-Methods"] === "POST", "OPTIONS answers the preflight");
  res = fakeRes();
  server.handleClientError(req("not json"), res, { logger, limiter });
  check(res.statusCode === 204, "a body that is not JSON: 204, nothing logged");
  res = fakeRes();
  server.handleClientError(req({ name: "x" }), res, { logger, limiter });
  check(res.statusCode === 204, "a report with no message or stack: 204, nothing logged");
  res = fakeRes();
  server.handleClientError(req("{" + " ".repeat(server.MAX_BODY_BYTES) + "}"), res, { logger, limiter });
  check(res.statusCode === 413, "a body over 16 KB: 413");
  res = fakeRes();
  server.handleClientError(req({ message: "as json" }, { raw: false }), res, { logger, limiter });
  check(logger.entries.length === 1, "an application/json body (already parsed) is accepted");
  check(logger.entries.length === 1, "nothing else was logged");
  for (let i = 0; i < 5; i++) server.handleClientError(req({ message: `m${i}` }, { ip: "9.9.9.9" }), fakeRes(), { logger, limiter });
  check(logger.entries.length === 1 + 3, "one address: 3 a minute here, the other 2 are stopped");
  server.handleClientError(req({ message: "fourth" }, { ip: "1.2.3.4" }), fakeRes(), { logger, limiter });
  check(logger.entries.length === 4, "the first address had used its 3 (bad bodies count too)");
  server.handleClientError(req({ message: "other" }, { ip: "8.8.8.8" }), fakeRes(), { logger, limiter });
  check(logger.entries.length === 5, "another address is not limited");
}

// ── 4 ── browser side, on a production-like page
{
  const posts = [];
  globalThis.window = {
    location: { hostname: "pwhl-fantasy-mobile-26.web.app", pathname: "/roster", search: "" },
    addEventListener: () => {},
  };
  globalThis.fetch = async (url, init) => { posts.push({ url, init, body: JSON.parse(init.body) }); return {}; };
  const app = await import("./src/services/errorReporting.js");
  app._resetForTests();
  app.setErrorContext({ uid: "u1", screen: "roster", leagueId: "L1" });

  check(app.shouldIgnore({ message: "Script error.", stack: "" }), "cross-origin 'Script error.' is ignored");
  check(app.shouldIgnore({ message: "ResizeObserver loop completed with undelivered notifications." }), "ResizeObserver notice is ignored");
  check(app.shouldIgnore({ message: "x", stack: "at f (chrome-extension://abc/x.js:1:2)" }), "browser-extension errors are ignored");

  const err = new TypeError("boom");
  check(app.reportError(err, { source: "render", componentStack: "\n at Roster" }) === true, "an error is sent");
  check(app.reportError(err, { source: "render" }) === false, "the same error is not sent twice");
  const p = posts[0];
  check(p?.url === "/api/client-error" && p.init.method === "POST" && p.init.mode === "no-cors" && p.init.keepalive === true, "sent to /api/client-error, no-cors, keepalive");
  check(p?.body.name === "TypeError" && p.body.message === "boom" && p.body.stack.includes("TypeError: boom"), "name, message and stack");
  check(p?.body.uid === "u1" && p.body.screen === "roster" && p.body.leagueId === "L1" && p.body.path === "/roster", "uid, screen, league and path travel");
  check(p?.body.componentStack.includes("Roster") && p.body.source === "render", "component stack and source travel");
  const server2 = server.cleanReport(p.body);
  check(server2 && server2.message === "boom", "the server accepts what the browser sends");

  check(app.reportError({ code: "permission-denied", message: "Missing or insufficient permissions." }) === true && posts[1].body.message === "Missing or insufficient permissions.", "a Firebase-style error object is described");
  check(app.reportError("plain text") === true && posts[2].body.name === "NonError", "a thrown string is described");
  app.setErrorContext({ screen: "matchup", uid: undefined });
  app.reportError(new Error("later"));
  check(posts[3].body.screen === "matchup" && posts[3].body.uid === "u1", "context updates; undefined keeps a field");
  for (let i = 0; i < 20; i++) app.reportError(new Error(`n${i}`));
  check(posts.length === app.MAX_REPORTS_PER_PAGE, `at most ${app.MAX_REPORTS_PER_PAGE} reports a page`);

  // localhost without the emulator sends nothing
  app._resetForTests();
  globalThis.window.location = { hostname: "localhost", pathname: "/", search: "" };
  globalThis.localStorage = { getItem: () => null };
  const before = posts.length;
  app.reportError(new Error("dev"));
  check(posts.length === before, "localhost (no emulator): nothing sent");
  globalThis.localStorage = { getItem: (k) => (k === "devEmulator" ? "true" : null) };
  app._resetForTests();
  app.reportError(new Error("emu"));
  check(posts.at(-1)?.url === "http://127.0.0.1:5001/pwhl-fantasy-mobile-26/us-central1/reportClientError", "?emulator mode: sent to the Functions emulator");
}

// ── 5 ──
if (process.env.FIREBASE_EMULATOR_HUB) {
  const realFetch = (await import("node:http")).default;
  const status = await new Promise((resolve, reject) => {
    const body = JSON.stringify({ name: "Error", message: "test-client-errors emulator check", stack: "Error: test-client-errors emulator check\n    at x (https://a/b.js:1:2)", source: "test" });
    const r = realFetch.request({ host: "127.0.0.1", port: 5001, path: "/pwhl-fantasy-mobile-26/us-central1/reportClientError", method: "POST", headers: { "Content-Type": "text/plain", "Content-Length": Buffer.byteLength(body) } }, (res) => { res.resume(); resolve(res.statusCode); });
    r.on("error", reject);
    r.end(body);
  });
  check(status === 204, "the Functions emulator's reportClientError answers 204 (its log shows the entry)");
} else {
  console.log("ℹ️  Functions emulator not running: step 5 skipped");
}

console.log(failed ? `\n${failed} check(s) failed` : "\nAll checks passed");
process.exit(failed ? 1 : 0);
