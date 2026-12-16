// Flyer photos kept ready in the database (DealPhoto), so a deal's photo
// shows at once. Before this, each photo was fetched from the flyer site
// the first time someone opened it, and kept only in the server's memory,
// which Render's free plan empties every time it sleeps: a pop-up of 14
// deals sat on empty boxes for seconds (Matt, Dec 16 2026).
//
// A saved copy is shrunk to PHOTO_SIZE px (the biggest a deal's photo is
// shown, on a sharp screen) so this week's ~2,000 photos stay small.

import { prisma } from "./prisma.js";
import { isFetchableImageUrl, loadDealPhoto } from "./dealPhoto.js";

export const PHOTO_SIZE = 480;
const FILL_AT_ONCE = 4;

let sharpModule;
// sharp, or null when it can't load on this machine: the photo is then
// saved as the flyer site sent it.
async function loadSharp() {
  if (sharpModule === undefined) {
    try {
      sharpModule = (await import("sharp")).default;
    } catch (err) {
      console.error("Couldn't load sharp; flyer photos are saved full size:", err.message);
      sharpModule = null;
    }
  }
  return sharpModule;
}

// The photo made no bigger than PHOTO_SIZE on its longest side, as WebP;
// unchanged when it can't be read.
export async function shrinkPhoto(photo) {
  const sharp = await loadSharp();
  if (!sharp) return photo;
  try {
    const body = await sharp(photo.body)
      .rotate()
      .resize(PHOTO_SIZE, PHOTO_SIZE, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: 78 })
      .toBuffer();
    return body.length < photo.body.length ? { type: "image/webp", body } : photo;
  } catch {
    return photo;
  }
}

async function savePhoto(url, photo, db) {
  const small = await shrinkPhoto(photo);
  await db.dealPhoto.upsert({
    where: { url },
    create: { url, type: small.type, body: small.body },
    update: { type: small.type, body: small.body },
  });
  return small;
}

// { type, body } for the photo at `url`: the saved copy, or fetched from the
// flyer site (and saved for next time). null when it can't be had.
export async function dealPhotoFor(url, { db = prisma, fetchImpl = fetch } = {}) {
  if (!isFetchableImageUrl(url)) return null;
  const saved = await db.dealPhoto.findUnique({ where: { url }, select: { type: true, body: true } });
  if (saved) return { type: saved.type, body: Buffer.from(saved.body) };
  const photo = await loadDealPhoto(url, { fetchImpl });
  if (!photo) return null;
  try {
    return await savePhoto(url, photo, db);
  } catch (err) {
    console.error("Couldn't save a flyer photo:", err.message);
    return photo;
  }
}

// Every current deal's photo address.
async function currentPhotoUrls(db) {
  const rows = await db.flyerDeal.findMany({
    where: { isCurrent: true, imageUrl: { not: null } },
    distinct: ["imageUrl"],
    select: { imageUrl: true },
  });
  return rows.map((r) => r.imageUrl).filter(isFetchableImageUrl);
}

let filling = null;

// Saves a copy of every current deal's photo not saved yet, a few at a
// time, and deletes the copies no current deal uses. Runs after an import
// and at start-up; overlapping calls share one run. { saved, failed, removed }.
export function fillDealPhotos({ db = prisma, fetchImpl = fetch } = {}) {
  if (filling) return filling;
  filling = (async () => {
    const urls = await currentPhotoUrls(db);
    const have = new Set((await db.dealPhoto.findMany({ select: { url: true } })).map((r) => r.url));
    const missing = urls.filter((u) => !have.has(u));
    let saved = 0;
    let failed = 0;
    let next = 0;
    async function worker() {
      while (next < missing.length) {
        const url = missing[next++];
        const photo = await loadDealPhoto(url, { fetchImpl });
        if (!photo) {
          failed++;
          continue;
        }
        try {
          await savePhoto(url, photo, db);
          saved++;
        } catch {
          failed++;
        }
      }
    }
    await Promise.all(Array.from({ length: FILL_AT_ONCE }, worker));
    const keep = new Set(urls);
    const gone = [...have].filter((u) => !keep.has(u));
    const { count: removed } = gone.length ? await db.dealPhoto.deleteMany({ where: { url: { in: gone } } }) : { count: 0 };
    return { saved, failed, removed };
  })().finally(() => {
    filling = null;
  });
  return filling;
}

// fillDealPhotos in the background, its outcome in the log. Off in the
// unit tests and wherever the flyer import is off (the e2e tests), which
// have no flyer site to fetch from; a photo is then saved when first shown.
export function fillDealPhotosLater() {
  if (process.env.VITEST || String(process.env.FLYER_AUTO_IMPORT).toLowerCase() === "off") return;
  fillDealPhotos()
    .then((r) => {
      if (r.saved || r.failed || r.removed) {
        console.log(`Flyer photos: ${r.saved} saved, ${r.failed} couldn't be fetched, ${r.removed} old ones deleted.`);
      }
    })
    .catch((err) => console.error("Saving flyer photos failed:", err.message));
}
