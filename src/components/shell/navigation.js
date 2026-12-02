// League pages, in icon-bar order (CEO, 2026-12-01). The League tab opens on League info; the icon bar
// (shell/LeagueNav.jsx) switches between the pages. 'transactions' is Moves, 'manager' is LM Tools.
export const LEAGUE_TABS = ['league_info', 'schedule', 'standings', 'transactions', 'activity', 'draft_recap', 'manager'];

// Where the "League" tab lands, at every stage.
export const LEAGUE_LANDING_TAB = 'league_info';

// Pages with nothing to show before the draft.
const IN_SEASON_ONLY = ['schedule', 'standings', 'transactions', 'activity'];

/**
 * The icon bar's pages for a stage. Before the draft: League info, Draft recap once the draft starts, and LM Tools.
 * LM Tools only for the commissioner.
 */
export function leaguePages({ preDraft, drafting, isCommissioner }) {
  return LEAGUE_TABS.filter(tab => {
    if (tab === 'manager') return isCommissioner;
    if (preDraft && IN_SEASON_ONLY.includes(tab)) return false;
    if (preDraft && tab === 'draft_recap') return drafting;
    return true;
  });
}

// The page to show for a stored tab (derived during render, never stored). Old names ('settings', 'teams',
// 'league_menu') and pages not available at this stage open League info.
export function resolveDisplayTab(tab, preDraft, stageKnown, { drafting = false } = {}) {
  if (tab === 'settings' || tab === 'teams' || tab === 'league_menu') return LEAGUE_LANDING_TAB;
  if (stageKnown && preDraft && IN_SEASON_ONLY.includes(tab)) return LEAGUE_LANDING_TAB;
  if (stageKnown && preDraft && !drafting && tab === 'draft_recap') return LEAGUE_LANDING_TAB;
  return tab;
}
