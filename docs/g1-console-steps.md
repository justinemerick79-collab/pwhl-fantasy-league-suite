# G1 safety net — steps only the CEO can do

Date: 2026-12-04. Gate: G1 private beta (2027-01-08), "no data loss".
Each step changes production or needs the CEO's email, so an agent does not do it (TEAM_RULES §2).

## Summary

| # | Step | Why | Time | Cost |
|---|---|---|---|---|
| 1 | Turn on point-in-time recovery (PITR) and delete protection | Today a bad write or a deleted collection cannot be undone | 1 min | Estimate: under $1 a month at beta size |
| 2 | Make daily and weekly backups | Today there are no backups | 1 min | Estimate: under $1 a month at beta size |
| 3 | Do one restore drill | Prove that a backup restores | 15 min | Estimate: cents (a second database for one hour) |
| 4 | Make a Cloud Functions error alert by email | Today a server failure sends no message | 5 min | Estimate: $0 to $2 a month |
| 5 | After the PR merges and deploys: open Admin console → Browser errors once | Confirm the list loads | 1 min | $0 |

I do not know the database size, so the costs are estimates. Prices: https://cloud.google.com/firestore/pricing and
https://cloud.google.com/stackdriver/pricing.

## What the agent checked (read-only)

```
firebase firestore:databases:get "(default)" --project pwhl-fantasy-mobile-26
  Point In Time Recovery   POINT_IN_TIME_RECOVERY_DISABLED
  Delete Protection State  DELETE_PROTECTION_DISABLED
  Version Retention Period 3600s
firebase firestore:backups:schedules:list   → No backup schedules for database (default) found.
firebase firestore:backups:list             → No backups found.
```

## Steps 1 and 2 — PITR, delete protection, backups

Use a terminal where the Firebase CLI is signed in (the same one the agents use). Or tell an agent "yes, turn on
backups" and it runs these three commands.

```bash
firebase firestore:databases:update "(default)" --point-in-time-recovery ENABLED --delete-protection ENABLED --project pwhl-fantasy-mobile-26
firebase firestore:backups:schedules:create --recurrence DAILY --retention 7d --project pwhl-fantasy-mobile-26
firebase firestore:backups:schedules:create --recurrence WEEKLY --day-of-week SUNDAY --retention 14w --project pwhl-fantasy-mobile-26
```

- PITR: read or restore the database as it was at any minute in the last 7 days.
- Daily backup kept 7 days; weekly backup kept 14 weeks (the whole beta season).
- Delete protection: nobody can delete the whole database by mistake.

Console path instead of the CLI: Firebase console → Firestore Database → **Disaster recovery** tab.

## Step 3 — restore drill (the day after step 2)

```bash
firebase firestore:backups:list --project pwhl-fantasy-mobile-26
firebase firestore:databases:restore -d restore-drill -b <backup name from the list> --project pwhl-fantasy-mobile-26
```

A restore always makes a **new** database. It never writes over `(default)`. Compare a few counts (leagues, teams,
players) in the Firebase console between `(default)` and `restore-drill`, then delete `restore-drill`:

```bash
firebase firestore:databases:delete restore-drill --project pwhl-fantasy-mobile-26
```

## Step 4 — Cloud Functions error alert

1. Open https://console.cloud.google.com/logs/query?project=pwhl-fantasy-mobile-26
2. Paste this query and click **Run query**:
   ```
   (resource.type="cloud_run_revision" OR resource.type="cloud_function")
   severity>=ERROR
   ```
3. Click **Actions → Create log alert**.
4. Name: `Cloud Functions errors`. Time between notifications: **1 hour**. Incident autoclose: **1 day**.
5. Notification channel: **Manage notification channels → Email → add** your email. Select it. Click **Save**.

Expect a few alerts at first: some jobs log a skipped league as an error (for example a season with no week map).
Each one is a real thing to look at, and the alert sends at most one email an hour.

## Decision for the CEO

Browser error reports are sent even when a manager turns off "Usage data" in the account menu. They hold ids only (no
names, emails or typed text). Say if they must follow that switch.
