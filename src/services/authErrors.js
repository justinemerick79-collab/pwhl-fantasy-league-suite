// Firebase Auth error codes → short copy for the sign-in sheet (pwhl-ui-design: no raw Firebase codes).
// Returns null when the user cancelled on purpose and nothing should be shown.

const MESSAGES = {
  'auth/invalid-credential': 'Wrong email or password.',
  'auth/wrong-password': 'Wrong email or password.',
  'auth/user-not-found': 'Wrong email or password.',
  'auth/email-already-in-use': 'That email has an account. Sign in.',
  'auth/weak-password': 'Use 6 or more characters.',
  'auth/invalid-email': 'Check the email address.',
  'auth/too-many-requests': 'Too many tries. Wait a minute.',
  'auth/network-request-failed': 'No connection. Try again.',
};

const SILENT = new Set(['auth/popup-closed-by-user', 'auth/cancelled-popup-request']);

export const DEFAULT_AUTH_ERROR = "Couldn't sign in. Try again.";

export function authErrorMessage(err) {
  const code = err?.code;
  if (SILENT.has(code)) return null;
  return MESSAGES[code] || DEFAULT_AUTH_ERROR;
}
