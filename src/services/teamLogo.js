// Team name and logo changes from the browser (architecture: functions/teamLogos.js).
//
// Uploads are cropped to a square and resized to 256×256 here, before they leave the device, so a 12 MP phone photo
// becomes a ~20 KB WebP. The browser never writes the image itself: the uploadTeamLogo and importTeamLogo callables
// re-encode it, run the image safety check, store our own copy and set the team's logo (storage.rules and
// firestore.rules refuse a browser write). The previous file is deleted by the server when the team's logo changes.
import { db, functions } from '../firebase.js';
import { doc, updateDoc } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';

export const LOGO_PX = 256;
export const MAX_LOGO_INPUT_BYTES = 10 * 1024 * 1024; // what a manager may pick
export const MAX_LOGO_STORED_BYTES = 200 * 1024; // functions/teamLogos.js MAX_STORED_BYTES
const ACCEPTED_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif', 'image/heic', 'image/heif'];
export const LOGO_ACCEPT = ACCEPTED_TYPES.join(',');

export class LogoError extends Error {}

function canvasToBlob(canvas, type, quality) {
  return new Promise(resolve => canvas.toBlob(resolve, type, quality));
}

async function decode(file) {
  if (typeof createImageBitmap === 'function') {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { /* fall back to <img> */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * A picked file → a square 256×256 image Blob (WebP, else JPEG where the browser cannot encode WebP).
 * Throws LogoError with a short message for the manager.
 */
export async function prepareLogoImage(file) {
  if (!file) throw new LogoError('Choose an image.');
  if (file.type && !file.type.startsWith('image/')) throw new LogoError('Choose an image file.');
  if (file.size > MAX_LOGO_INPUT_BYTES) throw new LogoError('Choose an image under 10 MB.');

  let source;
  try { source = await decode(file); } catch { throw new LogoError("That image can't be opened. Try a PNG or JPEG."); }
  const w = source.width, h = source.height;
  if (!w || !h) throw new LogoError("That image can't be opened. Try a PNG or JPEG.");

  // Centre square crop, scaled to 256.
  const side = Math.min(w, h);
  const canvas = document.createElement('canvas');
  canvas.width = LOGO_PX;
  canvas.height = LOGO_PX;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, (w - side) / 2, (h - side) / 2, side, side, 0, 0, LOGO_PX, LOGO_PX);
  if (typeof source.close === 'function') source.close();

  for (const quality of [0.85, 0.7, 0.55]) {
    let blob = await canvasToBlob(canvas, 'image/webp', quality);
    if (!blob || blob.type !== 'image/webp') blob = await canvasToBlob(canvas, 'image/jpeg', quality);
    if (blob && blob.size <= MAX_LOGO_STORED_BYTES) return blob;
  }
  throw new LogoError("That image can't be made small enough. Try another.");
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/**
 * Send a prepared logo to the server, which checks it, stores it and sets it on the team.
 * Returns the team's new `logo` value. A refused image throws with a message for the manager.
 */
export async function uploadTeamLogo({ leagueId, teamId, blob }) {
  const call = httpsCallable(functions, 'uploadTeamLogo');
  const res = await call({ leagueId, teamId, image: await blobToBase64(blob) });
  return res.data.logo;
}

/**
 * Save the team's name, or a logo the browser may set itself (null or a built-in icon). Owner or commissioner;
 * firestore.rules check both. Image logos are set by the server (uploadTeamLogo, importTeamLogoFromUrl).
 * @param {{ teamName?: string, logo?: object|null }} changes  only the fields to change
 */
export async function saveTeamProfile(leagueId, teamId, changes) {
  await updateDoc(doc(db, `fantasy_leagues/${leagueId}/teams`, teamId), changes);
}

/** Import a logo from a web link on the server (checked, our own resized copy). Returns the saved `logo`. */
export async function importTeamLogoFromUrl(leagueId, teamId, url) {
  const call = httpsCallable(functions, 'importTeamLogo');
  const res = await call({ leagueId, teamId, url });
  return res.data.logo;
}

/** Report another team's logo for review (functions/teamLogos.js#reportTeamLogo). Returns { alreadyReported }. */
export async function reportTeamLogo(leagueId, teamId) {
  const res = await httpsCallable(functions, 'reportTeamLogo')({ leagueId, teamId });
  return res.data || {};
}

/** Admin: close a logo report — 'reset' (logo → initials) or 'keep'. Returns { status, logoChanged }. */
export async function resolveLogoReport(reportId, action) {
  const res = await httpsCallable(functions, 'resolveLogoReport')({ reportId, action });
  return res.data || {};
}

/** Rename a team through the name filter (functions/teamNames.js#setTeamName). Returns the saved name. */
export async function saveTeamName(leagueId, teamId, teamName) {
  const res = await httpsCallable(functions, 'setTeamName')({ leagueId, teamId, teamName });
  return res.data.teamName;
}

/** Rename the league (commissioner) through the name filter. Returns the saved name. */
export async function saveLeagueName(leagueId, name) {
  const res = await httpsCallable(functions, 'setLeagueName')({ leagueId, name });
  return res.data.name;
}

/** Report another team's name ({ teamId }) or the league's name (no teamId). Returns { alreadyReported }. */
export async function reportName(leagueId, teamId = null) {
  const res = await httpsCallable(functions, 'reportName')(teamId ? { leagueId, teamId } : { leagueId });
  return res.data || {};
}

/** Admin: close a name report — 'reset' (default name) or 'keep'. */
export async function resolveNameReport(reportId, action) {
  const res = await httpsCallable(functions, 'resolveNameReport')({ reportId, action });
  return res.data || {};
}
