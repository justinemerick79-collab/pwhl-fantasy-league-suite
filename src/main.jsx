import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './tailwind.css' // after index.css, as the old CDN styles were (CLAUDE.md, "Tailwind build")
import { keepCacheOnDisk } from './cachePolicy'
import { installErrorReporting, reportError } from './services/errorReporting'
import { ErrorBoundary } from './components/ErrorBoundary'

// First, before any other app code runs: report uncaught errors (issue #19).
installErrorReporting();

const dbNames = [
  "firestore/[DEFAULT]/pwhl-fantasy-mobile-26/main",
  "firestore/[DEFAULT]/pwhl-fantasy-mobile-26/offline",
  "firestore/[DEFAULT]/pwhl-fantasy-mobile-26/(default)"
];

// Which Firestore the local cache was filled from. The emulator now uses a memory cache (src/firebase.js), so this is
// a safety net for the first load after a switch, and for caches left by builds before 2026-12-04.
const CACHE_MODE_KEY = 'jb_firestore_cache_mode';
const CACHE_MODE_VERSION = 'v1';

function currentCacheMode() {
  const host = window.location.hostname;
  const local = host === 'localhost' || host === '127.0.0.1';
  const params = new URLSearchParams(window.location.search);
  let emulator = local && localStorage.getItem('devEmulator') === 'true';
  if (local && params.get('emulator') === 'off') emulator = false;
  else if (local && params.has('emulator')) emulator = true;
  // The memory cache (Safari / iPhone, src/cachePolicy.js) leaves no use for an IndexedDB cache from earlier builds.
  return `${CACHE_MODE_VERSION}:${emulator ? 'emulator' : 'production'}${keepCacheOnDisk() ? '' : ':memory'}`;
}

// A deletion can wait for ever on a stuck IndexedDB (Safari): never let it stop the app from starting.
const DELETE_WAIT_MS = 1500;

async function init() {
  // Keep the Firestore cache between visits (Phase 1 speed plan, 2026-12-04). Before, it was deleted on every load,
  // so each visit downloaded everything again. Now it is deleted only when the mode changes (production ↔ emulator).
  if (typeof window !== 'undefined' && window.indexedDB) {
    const mode = currentCacheMode();
    if (localStorage.getItem(CACHE_MODE_KEY) !== mode) {
      try {
        await Promise.all(dbNames.map(name => new Promise((resolve) => {
          setTimeout(resolve, DELETE_WAIT_MS);
          const req = window.indexedDB.deleteDatabase(name);
          req.onsuccess = () => resolve();
          req.onerror = () => resolve();
          req.onblocked = () => {
            console.warn(`Deletion of local database ${name} was blocked by an open connection.`);
            resolve();
          };
        })));
        localStorage.setItem(CACHE_MODE_KEY, mode);
      } catch (e) {
        console.warn("Failed to delete local IndexedDB:", e);
      }
    }
  }

  // Dev-only UI kit gallery: open with ?kit under `npm run dev`. No Firebase; the DEV check
  // lets production builds drop this branch and the gallery module.
  if (import.meta.env.DEV && new URLSearchParams(window.location.search).has('kit')) {
    const { FeedbackProvider } = await import('./contexts/FeedbackContext.jsx');
    const { default: KitGallery } = await import('./dev/KitGallery.jsx');
    createRoot(document.getElementById('root')).render(
      <StrictMode>
        <FeedbackProvider>
          <KitGallery />
        </FeedbackProvider>
      </StrictMode>,
    );
    return;
  }

  try {
    // All five at the same time (mobile speed plan A2, 2026-12-05). Awaited one by one they were five round trips
    // in a row before the first screen: about 1 s on a fast link, more on a phone.
    const [{ AuthProvider }, { TimeTravelProvider }, { DataProvider }, { FeedbackProvider }, { default: App }] = await Promise.all([
      import('./contexts/AuthContext.jsx'),
      import('./contexts/TimeTravelContext.jsx'),
      import('./contexts/DataContext.jsx'),
      import('./contexts/FeedbackContext.jsx'),
      import('./App.jsx'),
    ]);

    createRoot(document.getElementById('root')).render(
      <StrictMode>
        {/* Last line of defence: a provider's render error. Screens have their own boundaries (App.jsx). */}
        <ErrorBoundary source="root" fullScreen>
          <AuthProvider>
            <TimeTravelProvider>
              <DataProvider>
                <FeedbackProvider>
                  <App />
                </FeedbackProvider>
              </DataProvider>
            </TimeTravelProvider>
          </AuthProvider>
        </ErrorBoundary>
      </StrictMode>,
    );
  } catch (err) {
    console.error("❌ App Initialization Failed:", err);
    reportError(err, { source: 'init' });
    if (typeof document !== 'undefined') {
      const rootEl = document.getElementById('root');
      if (rootEl) {
        rootEl.innerHTML = `
          <div style="padding: 24px; color: #DC2626; font-family: system-ui, -apple-system, sans-serif; background: #FEF2F2; border: 1px solid #FCA5A5; border-radius: 16px; margin: 20px; max-width: 600px; box-shadow: 0 4px 12px rgba(220, 38, 38, 0.05);">
            <h3 style="margin-top: 0; font-size: 1.1rem; font-weight: 700;">App Initialization Failed</h3>
            <p style="font-size: 0.9rem; font-weight: 500; margin: 8px 0;"><strong>Error:</strong> ${err.message || err}</p>
            <pre style="white-space: pre-wrap; font-size: 0.75rem; background: #FFF; border: 1px solid #F3F4F6; padding: 12px; border-radius: 8px; color: #4B5563; font-family: monospace; overflow-x: auto; margin-top: 12px; max-height: 300px;">${err.stack || ''}</pre>
          </div>
        `;
      }
    }
  }
}

init();
