// Team name and logo changes from the browser (architecture: functions/teamLogos.js).
//
// Uploads are cropped to a square and resized to 256×256 here, before they leave the device, so a 12 MP phone photo
// becomes a ~20 KB WebP. storage.rules enforce the same limits on the server side (200 KB, image types, own folder),
// so a crafted request cannot store a large file. Web links go through the importTeamLogo callable, which stores our
// own copy. The previous file is deleted by the server when the team's logo changes.
import { db, storage, functions } from '../firebase.js';
import { doc, updateDoc } from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL, deleteObject } from 'firebase/storage';
import { httpsCallable } from 'firebase/functions';

export const LOGO_PX = 256;
export const MAX_LOGO_INPUT_BYTES = 10 * 1024 * 1024; // what a manager may pick
export const MAX_LOGO_STORED_BYTES = 200 * 1024; // storage.rules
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

/** Upload a prepared logo to the manager's own folder. Returns the team's new `logo` value. */
export async function uploadTeamLogo({ uid, leagueId, teamId, blob }) {
  const ext = blob.type === 'image/webp' ? 'webp' : 'jpg';
  const path = `team-logos/${uid}/${leagueId}-${teamId}-${Date.now()}.${ext}`;
  const fileRef = ref(storage, path);
  await uploadBytes(fileRef, blob, { contentType: blob.type, cacheControl: 'public, max-age=31536000, immutable' });
  return { type: 'image', url: await getDownloadURL(fileRef), path, source: 'upload' };
}

/**
 * Save the team's name and/or logo (owner or commissioner; firestore.rules check both). If saving an uploaded logo
 * fails, the uploaded file is removed again so nothing is left behind.
 * @param {{ teamName?: string, logo?: object|null }} changes  only the fields to change
 */
export async function saveTeamProfile(leagueId, teamId, changes) {
  try {
    await updateDoc(doc(db, `fantasy_leagues/${leagueId}/teams`, teamId), changes);
  } catch (err) {
    if (changes.logo?.type === 'image' && changes.logo.source === 'upload') {
      deleteObject(ref(storage, changes.logo.path)).catch(() => {});
    }
    throw err;
  }
}

/** Import a logo from a web link on the server (our own resized copy). Returns the saved `logo`. */
export async function importTeamLogoFromUrl(leagueId, teamId, url) {
  const call = httpsCallable(functions, 'importTeamLogo');
  const res = await call({ leagueId, teamId, url });
  return res.data.logo;
}
