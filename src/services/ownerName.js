// A team owner's real name (CEO, 2026-12-04). Every manager gives a first and last name when they create or join a
// league (functions/teamNames.js#cleanOwnerName); teams made before that have none until the commissioner enters one
// in LM Tools → Teams. Hidden teams (services/hiddenTeams.js) carry no owner name.

/** "Jane Doe", or '' when the team has no owner name (older teams, bots, hidden teams). */
export function ownerFullName(team) {
  if (!team) return '';
  return [team.ownerFirstName, team.ownerLastName].map(s => String(s || '').trim()).filter(Boolean).join(' ');
}

// The names last typed on Get Started, per account, so joining a second league starts filled in. This device only.
const KEY = (uid) => `jb_owner_name_${uid}`;

/** { firstName, lastName } from this device, else split from the account's display name, else blanks. */
export function rememberedOwnerName(user) {
  if (user?.uid) {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY(user.uid)) || 'null');
      if (saved?.firstName || saved?.lastName) return { firstName: saved.firstName || '', lastName: saved.lastName || '' };
    } catch { /* bad JSON or no storage */ }
  }
  const parts = String(user?.displayName || '').trim().split(/\s+/).filter(Boolean);
  return { firstName: parts[0] || '', lastName: parts.length > 1 ? parts.slice(1).join(' ') : '' };
}

export function rememberOwnerName(uid, name) {
  if (!uid) return;
  try { localStorage.setItem(KEY(uid), JSON.stringify(name)); } catch { /* private mode */ }
}
