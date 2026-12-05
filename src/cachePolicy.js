// Which local cache Firestore uses (src/firebase.js), and the mode key src/main.jsx uses to clear an old cache.
// Kept free of Firebase imports: main.jsx reads it before any Firebase module loads.
//
// Safari and every iPhone/iPad browser (all WebKit) use the memory cache (CEO report, 2026-12-04): with the
// IndexedDB cache, Safari on iPhone often stalled after a reload — the header showed, Roster's reads waited, and it
// took several reloads to load. WebKit's IndexedDB has long-known hangs. Other browsers keep the saved cache
// (persistentLocalCache), which makes repeat visits fast there.

/** True for Safari on any device and for every browser on iPhone/iPad (they all run WebKit). */
export function isWebKitBrowser() {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const iOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const safari = /Safari\//.test(ua) && !/Chrome\/|Chromium\/|CriOS\/|FxiOS\/|EdgiOS\/|Edg\/|OPR\/|Android/.test(ua);
  return iOS || safari;
}

/** True when Firestore should keep its cache in IndexedDB between visits. */
export function keepCacheOnDisk() {
  if (typeof window === 'undefined' || !window.indexedDB) return false;
  return !isWebKitBrowser();
}
