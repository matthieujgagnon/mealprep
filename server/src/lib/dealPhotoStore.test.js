import { beforeEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import { clearDealPhotoCache } from "./dealPhoto.js";
import { dealPhotoFor, fillDealPhotos, PHOTO_SIZE } from "./dealPhotoStore.js";

// A stand-in for the two tables the store reads: FlyerDeal and DealPhoto.
function fakeDb(deals = []) {
  const photos = new Map();
  return {
    photos,
    flyerDeal: {
      findMany: async () => [...new Set(deals.filter((d) => d.isCurrent && d.imageUrl).map((d) => d.imageUrl))].map((imageUrl) => ({ imageUrl })),
    },
    dealPhoto: {
      findUnique: async ({ where }) => photos.get(where.url) || null,
      findMany: async () => [...photos.keys()].map((url) => ({ url })),
      upsert: async ({ where, create }) => photos.set(where.url, { type: create.type, body: create.body }),
      deleteMany: async ({ where }) => {
        let count = 0;
        for (const url of where.url.in) count += photos.delete(url) ? 1 : 0;
        return { count };
      },
    },
  };
}

let big;
const answer = () => ({ ok: true, status: 200, headers: { get: () => "image/png" }, arrayBuffer: async () => new Uint8Array(big).buffer });

describe("dealPhotoStore", () => {
  beforeEach(async () => {
    clearDealPhotoCache();
    big = await sharp({ create: { width: 1200, height: 900, channels: 3, background: "#c33" } }).png().toBuffer();
  });

  it("saves a fetched photo shrunk, and serves the saved copy after", async () => {
    const db = fakeDb();
    const fetchImpl = vi.fn(async () => answer());
    const first = await dealPhotoFor("https://f.wishabi.net/a.jpg", { db, fetchImpl });
    expect(first.type).toBe("image/webp");
    const meta = await sharp(first.body).metadata();
    expect(Math.max(meta.width, meta.height)).toBe(PHOTO_SIZE);
    clearDealPhotoCache();
    const again = await dealPhotoFor("https://f.wishabi.net/a.jpg", { db, fetchImpl });
    expect(again.body.length).toBe(first.body.length);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("fills every current deal's photo once and deletes the ones no current deal uses", async () => {
    const db = fakeDb([
      { imageUrl: "https://f.wishabi.net/1.jpg", isCurrent: true },
      { imageUrl: "https://f.wishabi.net/1.jpg", isCurrent: true },
      { imageUrl: "https://f.wishabi.net/2.jpg", isCurrent: true },
      { imageUrl: "https://f.wishabi.net/old.jpg", isCurrent: false },
    ]);
    db.photos.set("https://f.wishabi.net/old.jpg", { type: "image/webp", body: Buffer.from("x") });
    const fetchImpl = vi.fn(async () => answer());
    expect(await fillDealPhotos({ db, fetchImpl })).toEqual({ saved: 2, failed: 0, removed: 1 });
    expect([...db.photos.keys()].sort()).toEqual(["https://f.wishabi.net/1.jpg", "https://f.wishabi.net/2.jpg"]);
    expect(await fillDealPhotos({ db, fetchImpl })).toEqual({ saved: 0, failed: 0, removed: 0 });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});
