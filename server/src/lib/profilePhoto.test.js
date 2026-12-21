import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { SIZE, profilePhotoUrl, shrinkProfilePhoto } from "./profilePhoto.js";

// Law 25: only what is needed is kept. A phone photo carries its location and camera in the file;
// the kept copy is a small square JPEG with none of that.
describe("profile photo", () => {
  it("keeps a small square JPEG with nothing hidden in it (no location, no camera)", async () => {
    const big = await sharp({ create: { width: 1200, height: 800, channels: 3, background: "#ff48b0" } })
      .withExif({ IFD0: { Make: "PhoneCo", Model: "Snap 9" }, GPSIFD: { GPSLatitudeRef: "N", GPSLatitude: "45/1 31/1 0/1" } })
      .jpeg()
      .toBuffer();
    expect((await sharp(big).metadata()).exif).toBeTruthy();
    const kept = await shrinkProfilePhoto(big);
    const meta = await sharp(kept).metadata();
    expect(meta.format).toBe("jpeg");
    expect([meta.width, meta.height]).toEqual([SIZE, SIZE]);
    expect(meta.exif).toBeUndefined();
    expect(meta.icc).toBeUndefined();
  });

  it("turns a PNG with see-through parts into a JPEG on white", async () => {
    const png = await sharp({ create: { width: 400, height: 400, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer();
    const meta = await sharp(await shrinkProfilePhoto(png)).metadata();
    expect(meta.format).toBe("jpeg");
    expect(meta.hasAlpha).toBe(false);
  });

  it("refuses a file that is not a picture", async () => {
    await expect(shrinkProfilePhoto(Buffer.from("not a photo"))).rejects.toThrow();
  });

  it("gives an address that changes with each new photo, and none without one", () => {
    expect(profilePhotoUrl("u1", null)).toBeNull();
    expect(profilePhotoUrl("u1", new Date("2026-12-20T19:00:00Z"))).toBe("/api/profile-photo/u1?v=1797793200000");
  });
});
