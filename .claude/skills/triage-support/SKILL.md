---
name: triage-support
description: Triage the Jailbreak Fantasy Hockey support inbox and suggestions board — group requests, find the cause of each problem in the code, draft replies, propose help-centre articles, and list duplicate ideas to merge. Use daily during the beta, when the CEO asks "what are managers asking", or before a weekly brief.
---

# Triage support

Read `.claude/team/TEAM_RULES.md` and the `customer-support` agent file first. This skill reads only; staff act in the Admin console.

## Steps

1. **Read the inbox.**
   - Emulator: `FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 npx tsx scripts/supportInbox.js --resolved`
   - Production (read-only, only when the CEO asks): `npx tsx scripts/supportInbox.js --prod --resolved`
   - If production access fails, say so and ask the CEO for a copy of the Admin console list. Do not guess.
2. **Group the open requests** by topic. Oldest first. Mark any request older than 48 hours.
3. **For each request:**
   1. Decide: question, bug, account problem or feature request.
   2. Question → find the answer in `src/components/help/helpContent.js` and in the code. If the article is wrong or missing, note it.
   3. Bug → reproduce (emulator dev mode, see `CLAUDE.md`), give the file and line, set severity S1–S4, and draft an issue for `/triage-bugs`. Use the request id; never the email.
   4. Feature request → find the matching idea on the board (the report's top ideas) and suggest the manager vote for it.
   5. Draft a reply (rules in the agent file). Keep it under 120 words.
4. **Suggestions.** From the report: the top 10 ideas, each likely-duplicate pair with a merge proposal (keep the idea with more votes), and a status proposal for ideas the roadmap already covers.
5. **Help centre.** List articles to add or change, with the requests that show the need. Write the article text if the CEO asks.
6. **Report** in this order: summary (3 lines), S1/S2 bugs, reply drafts (request id → reply), help-centre changes, suggestion merges and statuses, numbers (open, resolved this week, median age).

## Do not

- Resolve, reopen or reply to a request, or merge, remove or change an idea. Staff do that in Admin console → Customer Support.
- Put a manager's email, name or league name in an issue, Drive document or commit.
