import { initializeApp } from "firebase/app";
import {
  initializeFirestore, connectFirestoreEmulator, persistentLocalCache, persistentMultipleTabManager, memoryLocalCache,
} from "firebase/firestore";
import { keepCacheOnDisk } from "./cachePolicy";
import { getAuth, connectAuthEmulator } from "firebase/auth";
import { getStorage, connectStorageEmulator } from "firebase/storage";
import { getFunctions, connectFunctionsEmulator } from "firebase/functions";

const firebaseConfig = {
  projectId: "pwhl-fantasy-mobile-26",
  appId: "1:502197146749:web:48318c0fda30defd4dcd14",
  storageBucket: "pwhl-fantasy-mobile-26.firebasestorage.app",
  apiKey: "AIzaSyBUpX8nhgUOoBJABs9UNsv0j2GAVL57ZDU",
  authDomain: "pwhl-fantasy-mobile-26.firebaseapp.com",
  messagingSenderId: "502197146749"
};

export const app = initializeApp(firebaseConfig);

const IS_LOCALHOST = typeof window !== 'undefined'
  && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

// Full local emulator mode (dev only): `?emulator` connects Auth, Firestore, Functions and Storage to the local
// emulators, so screens can be checked signed in against seeded data (scripts/seedDevLeague.js) without
// touching production. It persists in localStorage until `?emulator=off`. Decided before Firestore starts,
// because the cache type depends on it.
let fullEmulator = false;
if (IS_LOCALHOST) {
  const params = new URLSearchParams(window.location.search);
  if (params.get('emulator') === 'off') localStorage.removeItem('devEmulator');
  else if (params.has('emulator')) localStorage.setItem('devEmulator', 'true');
  fullEmulator = localStorage.getItem('devEmulator') === 'true';
}
export const usingFullEmulator = fullEmulator;

export const auth = getAuth(app);

// Local cache (Phase 1 speed plan, 2026-12-04). Production keeps Firestore data in IndexedDB across visits and
// tabs, so listeners show cached data at once and reconnects are not billed as new queries. Before, main.jsx
// deleted this cache on every load, so every visit started from zero. The emulator uses the same project id
// (the same IndexedDB name), so it gets a memory cache: emulator data must never mix with production data.
// If IndexedDB is not available (some private windows), the SDK falls back to a memory cache by itself.
export const db = initializeFirestore(app, {
  // Node (the test scripts import this file) has no IndexedDB: memory cache there too.
  // Memory cache for the emulator, Node, and Safari / iPhone (src/cachePolicy.js).
  localCache: fullEmulator || !keepCacheOnDisk()
    ? memoryLocalCache()
    : persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
});
export const storage = getStorage(app);
export const functions = getFunctions(app);

// Connect to the local emulators (see `fullEmulator` above). The older `useEmulator` flag connects only Functions
// (production data) and is kept for back-compat.
if (IS_LOCALHOST) {
  if (fullEmulator) {
    console.log("🔌 Using the local Auth, Firestore, Functions and Storage emulators (?emulator=off to leave).");
    connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
    // VITE_FIRESTORE_EMULATOR_PORT (dev only): use another port when 8080 is taken, e.g. by another session's emulator.
    connectFirestoreEmulator(db, "127.0.0.1", Number(import.meta.env?.VITE_FIRESTORE_EMULATOR_PORT) || 8080);
    connectFunctionsEmulator(functions, "127.0.0.1", 5001);
    connectStorageEmulator(storage, "127.0.0.1", 9199);
  }

  const useEmulator = !fullEmulator && (window.location.search.includes('useEmulator') || localStorage.getItem('useEmulator') === 'true');
  if (useEmulator) {
    console.log("🔌 Connecting to Local Functions Emulator...");
    connectFunctionsEmulator(functions, "127.0.0.1", 5001);
  }
}
