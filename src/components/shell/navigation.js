// Tabs that render the League screen; the "League" tab is active for any of them.
// 'teams' is the pre-draft view (who has joined); 'standings' / 'transactions' are in season.
export const LEAGUE_TABS = ['teams', 'standings', 'transactions', 'settings', 'manager'];

// Where the "League" tab lands for the league's stage.
export const leagueLandingTab = (preDraft) => (preDraft ? 'teams' : 'standings');

// Pre-draft, the in-season League tabs show Teams instead (derived during render, never stored).
export function resolveDisplayTab(tab, preDraft, stageKnown) {
  if (preDraft && (tab === 'standings' || tab === 'transactions')) return 'teams';
  if (stageKnown && !preDraft && tab === 'teams') return 'standings';
  return tab;
}
