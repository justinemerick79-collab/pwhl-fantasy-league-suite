// Retry for reads that a screen cannot show without (Phase 1 speed plan, 2026-12-04).
// Before, a slow or dropped first read (league list, seasons, season data) failed once and was never tried again,
// so the page stayed empty until a reload.

const TIMEOUT_MESSAGE = 'Firebase connection timed out.';

/**
 * Runs `fn` (a function that returns a promise) up to `waits.length + 1` times.
 * Each try stops after `timeoutMs`. A refused read (`permission-denied`) is not retried: it will not succeed.
 */
export async function withRetry(fn, { label = 'Read', waits = [1000, 3000], timeoutMs = 12000 } = {}) {
  for (let attempt = 0; ; attempt++) {
    let timer;
    try {
      return await Promise.race([
        fn(),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(TIMEOUT_MESSAGE)), timeoutMs); }),
      ]);
    } catch (err) {
      if (err?.code === 'permission-denied' || attempt >= waits.length) throw err;
      console.warn(`${label}: try ${attempt + 1} failed, trying again.`, err);
      await new Promise(r => setTimeout(r, waits[attempt]));
    } finally {
      clearTimeout(timer);
    }
  }
}
