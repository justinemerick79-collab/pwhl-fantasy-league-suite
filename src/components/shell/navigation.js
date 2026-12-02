// Tabs that render the League screen; the "League" tab is active for any of them.
// Home views (in the League segmented control): 'teams' (pre-draft: who has joined), 'standings' and
// 'transactions' (in season), 'league_menu' (links to the pages below).
// Pages (opened from the menu, with a back link): League info, Schedule, Activity, Draft recap, LM Tools.
export const LEAGUE_HOME_TABS = ['teams', 'standings', 'transactions', 'league_menu'];
export const LEAGUE_PAGE_TABS = ['league_info', 'schedule', 'activity', 'draft_recap', 'manager'];
export const LEAGUE_TABS = [...LEAGUE_HOME_TABS, ...LEAGUE_PAGE_TABS];

// Where the "League" tab lands for the league's stage.
export const leagueLandingTab = (preDraft) => (preDraft ? 'teams' : 'standings');

/**
 * The League menu's links for a stage. Pre-draft there is no schedule or activity yet; the draft recap appears
 * once the draft has started. LM Tools only for the commissioner.
 */
export function leagueMenuLinks({ preDraft, drafting, isCommissioner }) {
  return [
    { tab: 'league_info', label: 'League info' },
    ...(!preDraft ? [{ tab: 'schedule', label: 'Schedule' }, { tab: 'activity', label: 'Activity' }] : []),
    ...(!preDraft || drafting ? [{ tab: 'draft_recap', label: 'Draft recap' }] : []),
    ...(isCommissioner ? [{ tab: 'manager', label: 'LM Tools' }] : []),
  ];
}

// Pre-draft, the in-season League tabs show Teams instead (derived during render, never stored).
// 'settings' is the old name of League info (kept so saved URLs still open it).
export function resolveDisplayTab(tab, preDraft, stageKnown, { drafting = false } = {}) {
  if (tab === 'settings') return 'league_info';
  if (preDraft && (tab === 'standings' || tab === 'transactions' || tab === 'schedule' || tab === 'activity')) return 'teams';
  if (preDraft && !drafting && tab === 'draft_recap') return 'teams';
  if (stageKnown && !preDraft && tab === 'teams') return 'standings';
  return tab;
}
