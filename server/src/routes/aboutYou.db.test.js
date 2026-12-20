import express from "express";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const { prisma } = await import("../lib/prisma.js");
const { aboutYouRouter } = await import("./aboutYou.js");
const { collectPersonalData } = await import("../lib/personalData.js");

// About you against the real database: save and read back, allergies only with their yes, Home's
// one-time card (after a week, until answered or skipped), in the Law 25 data and gone with the
// account. Skipped when no database is reachable.
let dbUp = true;
try {
  await prisma.$queryRaw`SELECT 1`;
} catch {
  dbUp = false;
}

describe.skipIf(!dbUp)("About you (database)", () => {
  const stamp = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  let server;
  let base;
  let old;
  let fresh;
  const call = async (user, url, { method = "GET", body } = {}) => {
    const res = await fetch(`${base}${url}`, { method, headers: { "Content-Type": "application/json", "x-test-user": user.id }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, data: await res.json() };
  };

  beforeAll(async () => {
    old = await prisma.user.create({ data: { email: `ay-old-${stamp}@example.com`, passwordHash: "x", name: "Old", createdAt: new Date(Date.now() - 10 * 86400000) } });
    fresh = await prisma.user.create({ data: { email: `ay-new-${stamp}@example.com`, passwordHash: "x", name: "New" } });
    const app = express();
    app.use((req, res, next) => {
      req.userId = req.get("x-test-user");
      next();
    });
    app.use("/api/about-you", aboutYouRouter);
    await new Promise((resolve) => {
      server = app.listen(0, resolve);
    });
    base = `http://127.0.0.1:${server.address().port}`;
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email: { contains: stamp } } });
    server?.close();
  });

  it("starts empty, and Home asks only an account a week old", async () => {
    const a = await call(old, "/api/about-you");
    expect(a.data.profile.city).toBeNull();
    expect(a.data.ask).toBe(true);
    expect((await call(fresh, "/api/about-you")).data.ask).toBe(false);
  });

  it("saves the page and reads it back; saving answers Home's card", async () => {
    const saved = await call(old, "/api/about-you", {
      method: "PUT",
      body: { birthMonth: 6, birthDay: 24, city: "Montréal", postalCode: "h2t 2s3", adults: 2, kids: 1, eats: "everything", allergies: ["peanuts"], favouriteStores: ["Maxi", "IGA"] },
    });
    expect(saved.status).toBe(200);
    expect(saved.data.profile).toMatchObject({ birthMonth: 6, birthDay: 24, city: "Montréal", postalCode: "H2T 2S3", adults: 2, kids: 1, allergies: [], favouriteStores: ["Maxi", "IGA"] });
    expect(saved.data.ask).toBe(false);
    const again = await call(old, "/api/about-you", { method: "PUT", body: { ...saved.data.profile, allergiesOk: true, allergies: ["peanuts"] } });
    expect(again.data.profile.allergies).toEqual(["peanuts"]);
    const off = await call(old, "/api/about-you", { method: "PUT", body: { ...again.data.profile, allergiesOk: false } });
    expect(off.data.profile.allergies).toEqual([]);
  });

  it("Skip stops Home asking", async () => {
    await prisma.user.update({ where: { id: fresh.id }, data: { createdAt: new Date(Date.now() - 8 * 86400000) } });
    expect((await call(fresh, "/api/about-you")).data.ask).toBe(true);
    expect((await call(fresh, "/api/about-you/skip", { method: "POST" })).data.ask).toBe(false);
  });

  it("is in the Law 25 data and goes with the account", async () => {
    const data = await collectPersonalData(old.id);
    expect(data.lists.aboutYou[0]).toMatchObject({ city: "Montréal", birthMonth: 6 });
    await prisma.user.delete({ where: { id: old.id } });
    expect(await prisma.aboutYou.findUnique({ where: { userId: old.id } })).toBeNull();
  });
});
