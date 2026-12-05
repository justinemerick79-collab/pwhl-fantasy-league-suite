// Customer support and suggestions: thin wrappers over the callables in functions/support.js (every write is on the
// server; the browser only reads). Labels for categories and statuses live here so every screen words them the same.
import { httpsCallable } from 'firebase/functions';
import { functions } from '../firebase';
import { track } from './analytics';

/** Same keys as functions/support.js#SUPPORT_CATEGORIES — keep in step. */
export const SUPPORT_CATEGORIES = [
  { value: 'account', label: 'Account and sign-in' },
  { value: 'league', label: 'League and invites' },
  { value: 'draft', label: 'Draft' },
  { value: 'lineup', label: 'Roster and lineups' },
  { value: 'scoring', label: 'Scoring and stats' },
  { value: 'moves', label: 'Waivers and trades' },
  { value: 'bug', label: 'Something is broken' },
  { value: 'other', label: 'Something else' },
];
export const categoryLabel = (value) => SUPPORT_CATEGORIES.find(c => c.value === value)?.label || 'Other';

export const MESSAGE_MIN = 10;
export const MESSAGE_MAX = 2000;
export const TITLE_MIN = 8;
export const TITLE_MAX = 90;
export const DETAILS_MAX = 1000;

/** Suggestion statuses as managers see them. 'merged' and 'removed' never show on the board. */
export const SUGGESTION_STATUS = {
  open: { label: 'Open', tone: 'neutral' },
  under_review: { label: 'Under review', tone: 'info' },
  planned: { label: 'Planned', tone: 'brand' },
  in_progress: { label: 'In progress', tone: 'warning' },
  done: { label: 'Done', tone: 'success' },
  declined: { label: 'Not planned', tone: 'neutral' },
  merged: { label: 'Merged', tone: 'neutral' },
  removed: { label: 'Removed', tone: 'danger' },
};
export const BOARD_STATUSES = ['open', 'under_review', 'planned', 'in_progress', 'done', 'declined'];

const call = async (name, data) => (await httpsCallable(functions, name)(data)).data;

/** Sends a support request. `context` adds the page and league, so staff can find the problem. */
export async function submitSupportRequest({ category, message, page, leagueId }) {
  const res = await call('submitSupportRequest', {
    category, message, page, leagueId: leagueId || null,
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
  });
  track('support_request', { category });
  return res;
}

export const resolveSupportRequest = (requestId, action, reply = '') => call('resolveSupportRequest', { requestId, action, reply });

/** Posts an idea. Returns { id } or, unless `force`, { duplicates } when it looks like ideas that exist. */
export async function submitSuggestion({ title, details, force = false }) {
  const res = await call('submitSuggestion', { title, details, force });
  if (res.id) track('suggestion_post', { suggestion_id: res.id, forced: force });
  return res;
}

export async function voteSuggestion(suggestionId, vote) {
  const res = await call('voteSuggestion', { suggestionId, vote });
  track(vote ? 'suggestion_vote' : 'suggestion_unvote', { suggestion_id: suggestionId });
  return res;
}

export const updateSuggestion = (suggestionId, changes) => call('updateSuggestion', { suggestionId, ...changes });
export const mergeSuggestion = (sourceId, targetId) => call('mergeSuggestion', { sourceId, targetId });

/** Firestore Timestamp (or nothing) → "Dec 4, 3:05 PM". */
export function formatWhen(ts) {
  const d = ts?.toDate ? ts.toDate() : null;
  return d ? d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
}
