import express from "express";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const { prisma } = await import("../lib/prisma.js");
const { profilePhotoRouter } = await import("./profilePhoto.js");
const { pairOf } = await import("../lib/sharing.js");
const { personalReport } = await import("../lib/personalData.js");
const { readZip } = await import("../lib/zip.js");

// Profile photos against the real database: who may see one (the person, friends, people in a
// group with them; nobody else), Remove deletes it, and it is in the Law 25 zip and goes with the
// account. Skipped when no database is reachable.
let dbUp = true;
try {
  await prisma.$queryRaw`SELECT 1`;
} catch {
  dbUp = false;
}

describe.skipIf(!dbUp)("profile photo (database)", () => {
  const stamp = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  let server;
  let base;
  let matt;
  let sam;
  let cousin;
  let stranger;
  let group;
  let photo;

  const as = (user) => ({ "x-test-user": user?.id ?? "" });
  const get = (viewer, owner) => fetch(`${base}/api/profile-photo/${owner.id}`, { headers: as(viewer) });

  beforeAll(async () => {
    const make = (n) => prisma.user.create({ data: { email: `pp-${n}-${stamp}@example.com`, passwordHash: "x", name: n } });
    [matt, sam, cousin, stranger] = await Promise.all(["Matt", "Sam", "Cousin", "Stranger"].map(make));
    await prisma.friendship.create({ data: pairOf(matt.id, sam.id) });
    group = await prisma.recipeGroup.create({ data: { name: "Cousins", colour: "green", createdById: matt.id } });
    await prisma.groupMember.createMany({
      data: [
        { groupId: group.id, userId: matt.id, status: "member", joinedAt: new Date() },
        { groupId: group.id, userId: cousin.id, status: "member", joinedAt: new Date() },
        { groupId: group.id, userId: stranger.id, status: "invited" },
      ],
    });
    photo = await sharp({ create: { width: 900, height: 600, channels: 3, background: "#33d9c0" } }).jpeg().toBuffer();
    const app = express();
    app.use((req, res, next) => {
      const id = req.get("x-test-user");
      if (id) req.userId = id;
      next();
    });
    app.use("/api/profile-photo", profilePhotoRouter);
    await new Promise((resolve) => {
      server = app.listen(0, resolve);
    });
    base = `http://127.0.0.1:${server.address().port}`;
  });

  afterAll(async () => {
    if (group) await prisma.recipeGroup.deleteMany({ where: { id: group.id } });
    await prisma.user.deleteMany({ where: { email: { contains: stamp } } });
    server?.close();
  });

  it("saves a shrunk photo and gives its address", async () => {
    const res = await fetch(`${base}/api/profile-photo`, { method: "POST", headers: { ...as(matt), "Content-Type": "image/jpeg" }, body: photo });
    expect(res.status).toBe(201);
    const { photoUrl } = await res.json();
    expect(photoUrl).toMatch(new RegExp(`^/api/profile-photo/${matt.id}\\?v=\\d+$`));
    const row = await prisma.profilePhoto.findUnique({ where: { userId: matt.id } });
    expect((await sharp(row.data).metadata()).width).toBe(320);
  });

  it("refuses something that is not a photo", async () => {
    const res = await fetch(`${base}/api/profile-photo`, { method: "POST", headers: { ...as(sam), "Content-Type": "image/png" }, body: "nope" });
    expect(res.status).toBe(415);
  });

  it("shows it to the person, a friend and a group member, and to nobody else", async () => {
    expect((await get(matt, matt)).status).toBe(200);
    expect((await get(sam, matt)).status).toBe(200);
    expect((await get(cousin, matt)).status).toBe(200);
    expect((await get(stranger, matt)).status).toBe(404); // only invited to the group, not in it
    const res = await get(sam, matt);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
  });

  it("puts it in the Law 25 zip", async () => {
    const zip = await personalReport(matt.id);
    const files = readZip(zip.zip);
    expect(files["photos/profile.jpg"]).toBeTruthy();
  });

  it("Remove deletes it for real", async () => {
    const res = await fetch(`${base}/api/profile-photo`, { method: "DELETE", headers: as(matt) });
    expect(res.status).toBe(204);
    expect(await prisma.profilePhoto.findUnique({ where: { userId: matt.id } })).toBeNull();
    expect((await get(matt, matt)).status).toBe(404);
  });

  it("goes with the account", async () => {
    await prisma.profilePhoto.create({ data: { userId: sam.id, data: photo } });
    await prisma.user.delete({ where: { id: sam.id } });
    expect(await prisma.profilePhoto.findUnique({ where: { userId: sam.id } })).toBeNull();
  });
});
