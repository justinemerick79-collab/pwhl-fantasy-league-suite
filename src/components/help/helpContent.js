// Fantasy Hockey 101: the help centre's content (CEO, 2026-12-04). Structure from the help centres of ESPN, Yahoo,
// Sleeper, Fleaflicker and CBS (research, 2026-12-04): start → leagues → draft → team → scoring → moves → playoffs →
// commissioner → account, plus a glossary. Every rule here is how Jailbreak works, not how other sites work — when a
// rule in the app changes, change the article. Players are "she/her"; positions are forward, defender, goalie.
//
// Blocks: a string is a paragraph; { list: [] } bullets; { steps: [] } numbered steps; { tip: '' } a call-out;
// { h: '' } a sub-heading; { terms: [[term, meaning]] } a glossary list; { see: [[sectionId, articleId]] } links.

export const HELP_SECTIONS = [
  {
    id: 'getting-started',
    title: 'Getting started',
    icon: 'Rocket',
    summary: 'What fantasy hockey is and how a Jailbreak season runs.',
    articles: [
      {
        id: 'what-is-fantasy-hockey',
        title: 'What is fantasy hockey?',
        popular: true,
        body: [
          'In fantasy hockey you are the general manager of a made-up team. You pick real PWHL players in a draft. When they play real games, their stats give your team points.',
          'Each week your team plays one other team in your league. The team with more points at the end of the week wins the matchup. Win enough matchups and you make the playoffs.',
          { h: 'What you do as a manager' },
          { list: [
            'Draft a roster of forwards, defenders and goalies.',
            'Set a lineup each day: who starts and who sits on the bench.',
            'Add free agents and drop players who are not helping.',
            'Make trades with other managers in your league.',
          ] },
          { tip: 'Jailbreak is free. It is for fun with friends — there is no money and no betting.' },
          { see: [['getting-started', 'how-a-season-works'], ['scoring', 'how-points-work']] },
        ],
      },
      {
        id: 'how-a-season-works',
        title: 'How a Jailbreak season works',
        popular: true,
        body: [
          'A season has four parts:',
          { steps: [
            'Fill the league. The commissioner creates a league and shares a 6-digit invite code. Leagues have 4 to 12 teams.',
            'Draft. Everyone picks players in turn, in a snake order, at a time the commissioner sets.',
            'Regular season. One head-to-head matchup each week, Monday to Sunday (Pacific time). A week with very little PWHL hockey joins the week next to it, so some matchups last longer. Your record goes into the standings.',
            'Playoffs. The top teams play off for the championship. The commissioner picks 0 or 2 to 8 playoff teams.',
          ] },
          'The PWHL season is short — about 30 games per team — so every game counts. Some weeks a PWHL team plays once, some weeks three times, and some weeks the league is off. A week when the PWHL is off is not a matchup week: your league skips it. Check the schedule when you set your lineup.',
          { see: [['leagues', 'create-a-league'], ['draft', 'how-the-draft-works']] },
        ],
      },
      {
        id: 'app-tour',
        title: 'A quick tour of the app',
        body: [
          'Tap the Jailbreak logo at the top to go Home from anywhere. Home shows a card for each of your leagues, the PWHL schedule and the latest news.',
          'Open a league and use the bar at the bottom:',
          { list: [
            'Matchup — before the draft this is the Draft home; after it, this week’s score against your opponent.',
            'Roster — your lineup for each day. Move players between starter slots and the bench.',
            'Players — every player in the season, with stats and projections. Add free agents from here.',
            'League — league info, schedule, standings, moves (trades and waiver claims), activity, draft recap and, for the commissioner, LM Tools.',
          ] },
          'The circle with your initial (top right) opens your account: help, contact support, suggestions and sign out.',
        ],
      },
      {
        id: 'is-it-free',
        title: 'Does Jailbreak cost money?',
        body: [
          'No. Jailbreak is free to play. There are no prizes, entry fees or bets.',
        ],
      },
    ],
  },
  {
    id: 'leagues',
    title: 'Leagues and invites',
    icon: 'Users',
    summary: 'Create a league, invite friends, join with a code.',
    articles: [
      {
        id: 'create-a-league',
        title: 'Create a league',
        popular: true,
        body: [
          { steps: [
            'Go Home and swipe to the last card, “Join or start a league”.',
            'Choose Start a league and pick the number of teams (4 to 12).',
            'Tap Create. The app opens LM Tools, where you name the league and set it up.',
            'Share the 6-digit invite code with your friends.',
          ] },
          'You are the league’s commissioner (league manager). You set the draft time and the rules.',
          { see: [['commissioner', 'lm-tools'], ['leagues', 'join-a-league']] },
        ],
      },
      {
        id: 'join-a-league',
        title: 'Join a league with an invite code',
        popular: true,
        body: [
          'All Jailbreak leagues are private. To join one, you need its invite code from the commissioner.',
          { steps: [
            'Sign in, go Home and open “Join or start a league”.',
            'Choose Join a league and type the 6-digit code.',
            'Tap Join. The league opens on its first tab.',
          ] },
          { h: 'If the join fails' },
          { list: [
            '“League not found”: check the code with the commissioner. Spaces and dashes do not matter.',
            '“League full”: every team slot is taken. The commissioner can add slots in LM Tools before the draft is scheduled.',
            '“Already joined”: you are in this league. Find it on Home.',
          ] },
          'Leagues made before November 30, 2026 have a 6-character code with letters. Those codes still work.',
        ],
      },
      {
        id: 'invite-friends',
        title: 'Invite friends',
        body: [
          'The invite code is on the league’s Draft home and on League info. Every member can see it, so anyone in the league can invite people.',
          'A league must fill every team slot before the draft. The commissioner can lower the number of slots (never below the teams that joined) in LM Tools → Teams.',
        ],
      },
      {
        id: 'team-name-and-logo',
        title: 'Change your team name and logo',
        body: [
          'Open Roster and tap the pencil next to your team name.',
          { list: [
            'Name: 1 to 30 characters. Names with offensive words or contact details are refused.',
            'Logo: pick an icon and colour, upload a picture, or paste a link to a picture. Every picture is checked for safety before other members see it.',
          ] },
          'You can upload or link 10 logos an hour.',
        ],
      },
      {
        id: 'leave-a-league',
        title: 'Can I leave a league?',
        body: [
          'Not yet. Before the draft is scheduled, the commissioner can remove a team in LM Tools → Teams. That person can rejoin later with the invite code.',
          'After the draft, teams stay for the season. If you cannot keep playing, tell your commissioner.',
        ],
      },
      {
        id: 'report-or-hide',
        title: 'Report or hide a team',
        body: [
          'If a team name, logo or league name is offensive, open League info and tap “Report or hide”. Our team reviews every report.',
          'You can also hide a team for yourself. A hidden team shows as “Team N” with initials on your screens. Other members still see it as normal.',
        ],
      },
    ],
  },
  {
    id: 'draft',
    title: 'The draft',
    icon: 'ListOrdered',
    summary: 'Snake drafts, the queue, auto-draft and the pick clock.',
    articles: [
      {
        id: 'how-the-draft-works',
        title: 'How the draft works',
        popular: true,
        body: [
          'Jailbreak uses a snake draft. The order reverses each round: the team that picks last in round 1 picks first in round 2.',
          'You draft a full roster: forwards (F), defenders (D), goalies (G) and bench players. The draft room shows what your roster still needs.',
          { h: 'Before the draft' },
          { list: [
            'The commissioner sets the draft time on the Draft home.',
            'An hour before, the draft lobby opens. Go in and build your queue.',
            'At the draft time the draft starts by itself, even if the commissioner is away.',
          ] },
          { see: [['draft', 'queue'], ['draft', 'auto-draft']] },
        ],
      },
      {
        id: 'queue',
        title: 'Use your draft queue',
        body: [
          'Your queue is a private list of players you want, in order. Nobody else can see it.',
          { list: [
            'Tap the star on a player to add her to your queue.',
            'Open the Queue view and drag the handle to change the order, or use the up and down buttons.',
            'On your turn, tap the Draft button with her name to take the first player in your queue who is still available.',
          ] },
          'Drafted players leave every queue at once.',
        ],
      },
      {
        id: 'auto-draft',
        title: 'Auto-draft and the pick clock',
        popular: true,
        body: [
          'Each pick has a clock. If it runs out, the app picks for you.',
          'Turn on auto-draft and the app picks for you on every turn — even with the app closed.',
          { h: 'How an automatic pick is chosen' },
          { steps: [
            'It only takes players who keep your roster legal (position limits) and still let you fill every starter slot.',
            'Late in the draft, if you have no spare picks, it takes a position you still need.',
            'From those players, it takes the first one in your queue. With no queued player, it takes the best projected player.',
          ] },
          'The draft room shows “Next auto-pick” so you always know what it would take.',
        ],
      },
      {
        id: 'switch-devices',
        title: 'Why did I see “Switch devices?”',
        body: [
          'You can be in the draft room on one device at a time. If the room is open on another phone, tablet or browser tab, the app asks if you want to switch here.',
          'Tap Switch here to move the draft to this device. The other device goes back to Home. A closed tab stops holding the room after about a minute.',
        ],
      },
      {
        id: 'draft-values',
        title: 'Projections and VORP in the draft',
        body: [
          'The Players screen and the draft room rank players by value over replacement (VORP) for your league: its scoring, roster slots and number of teams.',
          'VORP compares a player with the best player you could still get late in the draft at her position. A high VORP means she is much better than what is left.',
          'Projections are our estimate of each player’s fantasy points this season, from her past PWHL seasons, college, SDHL and Olympic stats, and her expected games.',
        ],
      },
    ],
  },
  {
    id: 'roster',
    title: 'Roster and daily lineups',
    icon: 'ClipboardList',
    summary: 'Starter slots, the bench and lineup locks.',
    articles: [
      {
        id: 'set-your-lineup',
        title: 'Set your lineup',
        popular: true,
        body: [
          'Lineups are daily. Only players in starter slots score points that day. Bench players score nothing.',
          { steps: [
            'Open Roster and pick the day.',
            'Tap the pill at the start of a row (F, D, G or BE).',
            'Pick where the player goes: a starter slot or the bench. Tap that row’s pill to move her.',
          ] },
          'Your lineup carries forward. If you do not change it, the last lineup you saved is used.',
          { tip: 'Start players whose PWHL team plays that day. A starter with no game scores 0.' },
        ],
      },
      {
        id: 'positions',
        title: 'F, D and G slots',
        body: [
          'The default roster has 6 forward (F), 4 defender (D) and 1 goalie (G) starter slots, plus 4 bench spots. Your commissioner can change these.',
          'A player scores only in a slot of her own position. A forward in a defender slot scores nothing. The lineup screen only offers moves that fit.',
          'Jailbreak uses F, D and G only — there are no centre or wing slots and no utility slot.',
        ],
      },
      {
        id: 'lineup-locks',
        title: 'When do players lock?',
        popular: true,
        body: [
          'Each player locks when her own game starts. After that you cannot move her for that day. Her pill turns grey with a lock.',
          'Players whose games start later stay open, so you can still change them.',
          'You can set lineups for future days at any time. You cannot change past days.',
        ],
      },
      {
        id: 'add-drop',
        title: 'Add and drop players',
        body: [
          'Open Players, find a free agent and tap +. If your roster is full, pick a player to drop.',
          'A dropped player goes on waivers for 48 hours before anyone can add her straight away.',
          { see: [['moves', 'waivers']] },
        ],
      },
    ],
  },
  {
    id: 'scoring',
    title: 'Scoring and matchups',
    icon: 'Trophy',
    summary: 'How points are counted and when they become final.',
    articles: [
      {
        id: 'how-points-work',
        title: 'How points work',
        popular: true,
        body: [
          'Jailbreak leagues are head-to-head points leagues. Every stat is worth points; your team’s weekly total is the sum of your starters’ points each day.',
          { h: 'Default scoring — skaters' },
          { terms: [
            ['Goal', '2 points'], ['Assist', '1 point'], ['Plus/minus', '0.5 per +1 (−0.5 per −1)'],
            ['Power-play point', '0.5'], ['Short-handed point', '0.5'], ['Shot on goal', '0.1'],
            ['Hit', '0.1'], ['Blocked shot', '0.5'], ['Point by a defender', '0.5 extra'],
          ] },
          { h: 'Default scoring — goalies' },
          { terms: [
            ['Win', '4 points'], ['Overtime loss', '1 point'], ['Goal against', '−2'], ['Save', '0.2'], ['Shutout', '3'],
          ] },
          'Your commissioner can change these. League info shows your league’s scoring.',
          'There are no category or rotisserie leagues in Jailbreak — points only.',
        ],
      },
      {
        id: 'live-scoring',
        title: 'Live scores, Final and Official',
        body: [
          'During games, scores update about every 5 minutes. You will see a LIVE badge.',
          { list: [
            'LIVE — the game is on. Points can change.',
            'Final (unofficial) — the game is over but the league may still correct stats.',
            'Final — the stats are official.',
          ] },
          'Stats usually become official the night after a game.',
        ],
      },
      {
        id: 'stat-corrections',
        title: 'Why did my points change after the game?',
        body: [
          'The PWHL sometimes corrects stats after a game — for example, it gives an assist to a different player. We apply the correction and your points change with it.',
          'League → Moves lists recent corrections for rostered players, with the point change.',
        ],
      },
      {
        id: 'matchup-week',
        title: 'When does a matchup week end?',
        body: [
          'Weeks run Monday 12:00 am to Sunday 11:59 pm, Pacific time.',
          'Some matchup weeks are longer. A week with fewer than 3 PWHL game days, or fewer than half the usual number of games, joins the week next to it. The season’s opening week also joins the next week when the first game is on a Friday, Saturday or Sunday. Example: the 2026-27 season starts on Saturday, December 5, so Week 1 runs from December 5 to December 13.',
          'A matchup week never includes a PWHL break. A week with no PWHL games is not a matchup week, and your league skips it.',
          'Your lineup rules stay the same in a longer week: you set a lineup for each day.',
          'A week settles when every game in it is official, usually the Monday after it ends. If a stat is slow to become official, the week settles after 24 hours anyway.',
          'A win, loss or tie goes into the standings. Standings rank by win percentage (a tie is half a win), then total points.',
          'With an odd number of teams, one team has a bye each week.',
        ],
      },
    ],
  },
  {
    id: 'moves',
    title: 'Waivers and free agents',
    icon: 'ArrowLeftRight',
    summary: 'Claims, waiver order and when players clear.',
    articles: [
      {
        id: 'waivers',
        title: 'How waivers work',
        popular: true,
        body: [
          'When a team drops a player, she goes on waivers for 48 hours. During that time any team can put in a claim.',
          'When the 48 hours end, the claim from the team highest in the waiver order wins. That team then moves to the back of the order (rolling waivers).',
          'If nobody claims her, she becomes a free agent. Anyone can add a free agent straight away.',
          'Waivers are processed every 15 minutes.',
          { tip: 'Jailbreak does not use FAAB (blind bidding with a budget).' },
        ],
      },
      {
        id: 'claim-failed',
        title: 'Why did my waiver claim fail?',
        body: [
          { list: [
            'A team higher in the waiver order claimed the same player.',
            'Your roster was full and you did not pick a player to drop.',
            'The player you chose to drop was no longer on your team.',
          ] },
          'League → Activity shows every completed move.',
        ],
      },
      {
        id: 'waiver-order',
        title: 'Where do I see the waiver order?',
        body: [
          'League → Moves shows your claims. The order starts in join order; each team that wins a claim moves to the back.',
        ],
      },
    ],
  },
  {
    id: 'trades',
    title: 'Trades',
    icon: 'Repeat',
    summary: 'Propose, accept, veto and cancel trades.',
    articles: [
      {
        id: 'propose-a-trade',
        title: 'Propose a trade',
        popular: true,
        body: [
          { steps: [
            'Open League → Moves, or tap another team on League info to see its roster.',
            'Pick the players you want and the players you offer.',
            'If the trade leaves your roster too full, pick players to drop.',
            'Send the offer. The other manager can accept or reject it.',
          ] },
          'You can send 5 offers to the same team each day. You can cancel an offer until it is accepted.',
        ],
      },
      {
        id: 'trade-review',
        title: 'Trade review and vetoes',
        body: [
          'After a trade is accepted, there is a review period (48 hours by default). Managers who are not in the trade can vote to veto it.',
          'If enough managers veto (3 by default), the trade is cancelled. If not, the players move when the review ends.',
          'A league can turn reviews off. Then accepted trades go through at once.',
        ],
      },
    ],
  },
  {
    id: 'playoffs',
    title: 'Playoffs',
    icon: 'Medal',
    summary: 'Seeding, byes and the championship.',
    articles: [
      {
        id: 'how-playoffs-work',
        title: 'How the playoffs work',
        body: [
          'After the last regular-season week, the top teams make the playoffs: 0 (no playoffs) or 2 to 8 teams, as the commissioner chose.',
          { list: [
            'Seeds follow the standings: win percentage, then points.',
            'If the number of teams is not 2, 4 or 8, the top seeds get a bye in round 1.',
            'Each round, the best seed left plays the worst seed left.',
            'A tied playoff matchup goes to the higher seed.',
          ] },
          'Playoff results do not change regular-season records. The Standings tab shows the bracket.',
        ],
      },
    ],
  },
  {
    id: 'commissioner',
    title: 'League manager tools',
    icon: 'Shield',
    summary: 'For commissioners: set up and run your league.',
    articles: [
      {
        id: 'lm-tools',
        title: 'What can a commissioner do?',
        body: [
          'The commissioner (league manager, LM) sees LM Tools in the League tab.',
          { list: [
            'Rename the league and change its rules and matchup length.',
            'Change the number of team slots (4 to 12) and remove a team — only before the draft is scheduled.',
            'Choose the number of playoff teams — until the draft is over.',
            'Schedule the draft and make a pick for a team whose clock ran out.',
            'Edit any team’s name or logo, for example to reset an offensive one.',
          ] },
        ],
      },
      {
        id: 'schedule-the-draft',
        title: 'Schedule the draft',
        body: [
          'Every team slot must be filled. Then set a date and time on the Draft home.',
          'The lobby opens an hour before. At the draft time, the draft starts by itself — you do not need to be there.',
          'To add or remove teams after scheduling, unschedule the draft first.',
        ],
      },
    ],
  },
  {
    id: 'account',
    title: 'Account and sign-in',
    icon: 'UserCircle',
    summary: 'Sign in, passwords and your data.',
    articles: [
      {
        id: 'sign-in-problems',
        title: 'I can’t sign in',
        popular: true,
        body: [
          { list: [
            'Check that you use the same method as before: email and password, or Google.',
            'Forgot your password? On the Sign in screen tap “Forgot password?” and we email you a reset link. Check your spam folder.',
            'Still stuck? Sign in with another method if you have one, then contact support.',
          ] },
        ],
      },
      {
        id: 'usage-data',
        title: 'Usage data',
        body: [
          'We count how the app is used (for example, “a draft pick was made”) to make it better. We never send names, emails or messages with these counts.',
          'To turn it off, open your account (top right) and switch off “Share usage data”.',
        ],
      },
      {
        id: 'contact-us',
        title: 'Contact support',
        body: [
          'Signed in, open your account (top right) and tap Contact support, or use the Contact support button in this help centre. Pick a topic and write your message.',
          'Our reply shows under Your messages in the same tray.',
          'Have an idea for the app? Post it on Suggestions, where other managers can vote for it.',
        ],
      },
    ],
  },
  {
    id: 'faq',
    title: 'Not in Jailbreak (yet)',
    icon: 'HelpCircle',
    summary: 'Features you may know from other fantasy sites.',
    articles: [
      {
        id: 'not-supported',
        title: 'Features we don’t have yet',
        popular: true,
        body: [
          'If you played fantasy hockey on another site, you may look for these. Jailbreak does not have them today:',
          { list: [
            'Category or rotisserie scoring — points only.',
            'Public leagues — every league is private, by invite code.',
            'Auction or offline drafts, and mock drafts.',
            'FAAB (waiver budgets) — waivers use a rolling order.',
            'IR or taxi-squad slots, and games-played limits.',
            'Keeper and dynasty leagues.',
            'League chat and push notifications.',
            'Native iPhone and Android apps — use the website on your phone.',
          ] },
          'Want one of these? Vote for it on Suggestions — the most-voted ideas get built first.',
        ],
      },
    ],
  },
  {
    id: 'glossary',
    title: 'Glossary',
    icon: 'BookOpen',
    summary: 'Fantasy hockey words, explained.',
    articles: [
      {
        id: 'terms',
        title: 'Fantasy hockey terms',
        body: [
          { terms: [
            ['Head-to-head (H2H)', 'Your team plays one other team each week. More points wins.'],
            ['Points league', 'Every stat is worth points. Jailbreak leagues are points leagues.'],
            ['Commissioner / LM', 'The league manager who created the league and runs it.'],
            ['Snake draft', 'The pick order reverses each round.'],
            ['Queue', 'Your private list of players to draft, in order.'],
            ['Auto-draft', 'The app makes your picks for you.'],
            ['Projection', 'Our estimate of a player’s fantasy points this season.'],
            ['VORP', 'Value over replacement: how much better a player is than the best one left late in the draft at her position.'],
            ['Starter', 'A player in a lineup slot. Only starters score.'],
            ['Bench (BE)', 'Players on your roster who do not score that day.'],
            ['Lock', 'A player locks when her game starts; she cannot be moved that day.'],
            ['Free agent (FA)', 'A player on no team in your league. Anyone can add her.'],
            ['Waivers', 'A 48-hour period after a drop when teams can claim a player.'],
            ['Waiver order', 'Who wins a claim first. A team that wins moves to the back.'],
            ['FAAB', 'A waiver budget used on other sites. Not used in Jailbreak.'],
            ['Veto', 'A vote by other managers to cancel an accepted trade.'],
            ['Bye', 'A week (or playoff round) with no opponent.'],
            ['Stat correction', 'A change to a player’s stats after a game.'],
            ['Official', 'Stats the league has confirmed. Weeks settle on official stats.'],
            ['Plus/minus (+/−)', '+1 when her team scores at even strength or short-handed while she is on the ice; −1 when the other team does.'],
            ['PPP / SHP', 'Power-play point / short-handed point: a goal or assist on the power play / while short-handed.'],
            ['Shutout (SO)', 'A goalie win with no goals against.'],
            ['Off week', 'A week with no PWHL games (for example, an international break).'],
          ] },
        ],
      },
    ],
  },
];

const SECTION_BY_ID = new Map(HELP_SECTIONS.map(s => [s.id, s]));

export const findSection = (id) => SECTION_BY_ID.get(id) || null;
export const findArticle = (sectionId, articleId) => findSection(sectionId)?.articles.find(a => a.id === articleId) || null;

/** Plain text of an article, for search. */
export function articleText(article) {
  const parts = [article.title];
  for (const b of article.body) {
    if (typeof b === 'string') parts.push(b);
    else if (b.list || b.steps) parts.push(...(b.list || b.steps));
    else if (b.tip) parts.push(b.tip);
    else if (b.h) parts.push(b.h);
    else if (b.terms) parts.push(...b.terms.flat());
  }
  return parts.join(' ');
}

/** Popular articles for the help home, in section order. */
export const POPULAR = HELP_SECTIONS.flatMap(s => s.articles.filter(a => a.popular).map(a => ({ section: s, article: a })));

/** Simple search: every word must appear in the article. Title matches first. */
export function searchHelp(q) {
  const words = q.toLowerCase().split(/\s+/).filter(w => w.length > 1);
  if (!words.length) return [];
  const out = [];
  for (const section of HELP_SECTIONS) {
    for (const article of section.articles) {
      const text = articleText(article).toLowerCase();
      if (words.every(w => text.includes(w))) {
        const title = article.title.toLowerCase();
        out.push({ section, article, score: words.filter(w => title.includes(w)).length });
      }
    }
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 12);
}

/** '/help', '/help/<section>', '/help/<section>/<article>'. */
export function helpPath({ section, article } = {}) {
  if (section && article) return `/help/${section}/${article}`;
  if (section) return `/help/${section}`;
  return '/help';
}
