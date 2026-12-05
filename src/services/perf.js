// Screen and save timings in Firebase Performance Monitoring (Phase 2 speed plan, 2026-12-04).
// The SDK loads only after the first timing ends, so it never slows the first screen. Nothing on localhost, nothing
// when the manager turned off "Usage data" (analytics opt-out). Attributes carry ids and states only, never names.
//
// Traces: roster_ready (Roster opened → rows on screen), matchup_ready (Matchup opened → scores on screen),
// lineup_save (tap → server saved), league_list (Home's list).
import { isOptedOut } from './analytics';

let perfPromise = null;

function getPerf() {
  if (typeof window === 'undefined') return null;
  const host = window.location.hostname;
  if (host === 'localhost' || host === '127.0.0.1' || isOptedOut()) return null;
  if (!perfPromise) {
    perfPromise = Promise.all([import('firebase/performance'), import('../firebase.js')])
      .then(([perfModule, fb]) => ({ perfModule, perf: perfModule.getPerformance(fb.app) }))
      .catch((err) => { console.warn('Performance Monitoring not available:', err); return null; });
  }
  return perfPromise;
}

/**
 * Starts a timing now. `stop(attributes)` records it once (later calls do nothing). Never throws.
 * @param {string} name  trace name (letters, digits, underscores)
 */
export function timeTrace(name) {
  const startMs = Date.now();
  const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
  let done = false;
  return {
    stop(attributes = {}) {
      if (done) return;
      done = true;
      const durationMs = Math.max(1, Math.round((typeof performance !== 'undefined' ? performance.now() : 0) - t0));
      const p = getPerf();
      if (!p) return;
      p.then((x) => {
        if (!x) return;
        const attrs = {};
        Object.entries(attributes).forEach(([k, v]) => { if (v !== undefined && v !== null) attrs[k] = String(v).slice(0, 100); });
        x.perfModule.trace(x.perf, name).record(startMs, durationMs, { attributes: attrs });
      }).catch(() => {});
    },
  };
}
