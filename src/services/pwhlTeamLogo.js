// A PWHL team's logo URL for the screens: the server's 160×160 WebP copy (functions/pwhlTeamLogos.js, made by the
// data sync) when there is one, else the feed's full-size file. Use this instead of reading team_logo_url.
export function pwhlTeamLogo(team) {
  return team?.logo_small_url || team?.team_logo_url || '';
}
