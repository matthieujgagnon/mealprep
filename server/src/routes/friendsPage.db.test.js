import express from "express";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const { prisma } = await import("../lib/prisma.js");
const { shareRouter, friendsRouter } = await import("./share.js");
const { groupsRouter } = await import("./groups.js");
const { copyRecipeTo, pairOf } = await import("../lib/sharing.js");

// The Friends page against the real database: who cooked what comes from the copies and
// "I cooked this", and a friend's cooking shows only once they said yes (showCooking true).
// Skipped when no database is reachable.
let dbUp = true;
try {
  await prisma.$queryRaw`SELECT 1`;
} catch {
  dbUp = false;
}

describe.skipIf(!dbUp)("Friends page (database)", () => {
  const stamp = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  let server;
  let base;
  let matt;
  let sam;
  let julie;
  let orzo;
  let samCopy;
  let julieCopy;
  let noodles;
  let group;
  let as = null;

  async function call(url, { method = "GET", body } = {}) {
    const res = await fetch(`${base}${url}`, { method, headers: { "Content-Type": "application/json", "x-test-user": as ?? "" }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, data: await res.json().catch(() => null) };
  }
  const cook = (userId, recipeId, cookedAt = new Date()) =>
    prisma.plannerEntry.create({ data: { userId, recipeId, weekStart: "2026-12-14", dayOfWeek: 0, mealType: "dinner", cookedAt } });

  beforeAll(async () => {
    matt = await prisma.user.create({ data: { email: `fp-matt-${stamp}@example.com`, passwordHash: "x", name: "Matt G" } });
    sam = await prisma.user.create({ data: { email: `fp-sam-${stamp}@example.com`, passwordHash: "x", name: "Sam T", showCooking: true } });
    julie = await prisma.user.create({ data: { email: `fp-julie-${stamp}@example.com`, passwordHash: "x", name: "Julie R" } });
    await prisma.friendship.create({ data: pairOf(matt.id, sam.id) });
    await prisma.friendship.create({ data: pairOf(matt.id, julie.id) });
    orzo = await prisma.recipe.create({ data: { userId: matt.id, title: "Lemon chicken orzo", instructions: "[]", inCookbook: true, ingredients: { create: [{ name: "orzo", position: 0 }] } } });
    const full = await prisma.recipe.findUnique({ where: { id: orzo.id }, include: { ingredients: true } });
    samCopy = await copyRecipeTo(prisma, full, sam.id, { id: matt.id, name: "Matt" });
    julieCopy = await copyRecipeTo(prisma, full, julie.id, { id: matt.id, name: "Matt" });
    await prisma.recipe.update({ where: { id: samCopy.id }, data: { inCookbook: true } });
    await cook(sam.id, samCopy.id);
    await cook(sam.id, samCopy.id);
    await cook(julie.id, julieCopy.id); // Julie never said yes: it must not show
    const peanut = await prisma.recipe.create({ data: { userId: sam.id, title: "Spicy peanut noodles", instructions: "[]", ingredients: { create: [{ name: "noodles", position: 0 }] } }, include: { ingredients: true } });
    noodles = await copyRecipeTo(prisma, peanut, matt.id, { id: sam.id, name: "Sam" });
    await cook(matt.id, noodles.id);
    group = await prisma.recipeGroup.create({ data: { name: "The cousins", colour: "green", createdById: matt.id } });
    await prisma.groupMember.createMany({
      data: [matt, sam, julie].map((u) => ({ groupId: group.id, userId: u.id, status: "member", joinedAt: new Date() })),
    });
    await prisma.groupShare.create({ data: { groupId: group.id, senderId: matt.id, recipeId: orzo.id } });

    const app = express();
    app.use(express.json());
    app.use((req, res, next) => {
      const id = req.get("x-test-user");
      if (id) req.userId = id;
      next();
    });
    app.use("/api/share", shareRouter);
    app.use("/api/friends", friendsRouter);
    app.use("/api/groups", groupsRouter);
    await new Promise((resolve) => {
      server = app.listen(0, resolve);
    });
    base = `http://127.0.0.1:${server.address().port}`;
  });

  afterAll(async () => {
    if (group) await prisma.recipeGroup.deleteMany({ where: { id: group.id } });
    await prisma.user.deleteMany({ where: { id: { in: [matt.id, sam.id, julie.id] } } });
    await new Promise((resolve) => server.close(resolve));
  });

  it("shows who cooked my recipes, only for friends who said yes", async () => {
    as = matt.id;
    const page = await call("/api/friends/page");
    expect(page.status).toBe(200);
    expect(page.data.showCooking).toBe(null);
    expect(page.data.cookedMine).toEqual([expect.objectContaining({ title: "Lemon chicken orzo", total: 2, cooks: [{ id: sam.id, name: "Sam", photoUrl: null, count: 2 }] })]);
    const kinds = page.data.lately.map((e) => `${e.kind}:${e.who.name}`);
    expect(kinds).toContain("theyCooked:Sam");
    expect(kinds).toContain("iCooked:Sam");
    expect(kinds).not.toContain("theyCooked:Julie");
    expect(page.data.lately.find((e) => e.kind === "theyCooked").kept).toBe(true);
    const julieRow = page.data.friends.find((f) => f.id === julie.id);
    expect(julieRow).toMatchObject({ private: true, cookedMine: 0 });
    expect(page.data.friends.find((f) => f.id === sam.id)).toMatchObject({ private: false, cookedMine: 2, iCooked: 1 });
    expect(JSON.stringify(page.data)).not.toContain("example.com");
  });

  it("gives each friend's card, From your friends, You shared, and your sends in Lately", async () => {
    as = matt.id;
    const page = await call("/api/friends/page");
    const samCard = page.data.friends.find((f) => f.id === sam.id);
    expect(samCard).toMatchObject({ sentYou: 1, youSent: 1, lastCooked: { title: "Lemon chicken orzo" }, hasNew: true });
    expect(samCard.swapped.map((r) => r.title).sort()).toEqual(["Lemon chicken orzo", "Spicy peanut noodles"]);
    expect(page.data.friends.find((f) => f.id === julie.id)).toMatchObject({ youSent: 1, sentYou: 0, lastCooked: null });
    expect(page.data.fromFriends).toEqual([expect.objectContaining({ title: "Spicy peanut noodles", from: "Sam", isNew: true, iCookedAt: expect.any(String) })]);
    const orzoShared = page.data.youShared.find((r) => r.title === "Lemon chicken orzo");
    expect(orzoShared.holders.map((h) => h.name).sort()).toEqual(["Julie", "Sam"]);
    expect(orzoShared.cooks).toEqual([{ id: sam.id, name: "Sam", photoUrl: null, count: 2 }]);
    expect(page.data.lately.filter((e) => e.kind === "youSent").map((e) => e.who.name).sort()).toEqual(["Julie", "Sam"]);
  });

  it("gives one friend's screen, and hides a private friend's cooking", async () => {
    as = matt.id;
    const samScreen = await call(`/api/friends/${sam.id}`);
    expect(samScreen.data).toMatchObject({ name: "Sam", private: false, stats: { cookedMine: 2, iCooked: 1 }, groups: [{ name: "The cousins" }] });
    expect(samScreen.data.yours[0]).toMatchObject({ title: "Lemon chicken orzo", count: 2, kept: true });
    expect(samScreen.data.theirs[0]).toMatchObject({ title: "Spicy peanut noodles", count: 1 });
    const julieScreen = await call(`/api/friends/${julie.id}`);
    expect(julieScreen.data).toMatchObject({ private: true, yours: [], hasOfYours: 1 });
    as = sam.id;
    expect((await call(`/api/friends/${julie.id}`)).status).toBe(404); // not friends
  });

  it("says on the group shelf who cooked my recipe", async () => {
    as = matt.id;
    const shelf = await call(`/api/groups/${group.id}/shelf`);
    expect(shelf.data[0].cookedBy).toEqual([{ id: sam.id, name: "Sam", count: 2 }]);
  });

  it("shows Julie's cooking once she says yes", async () => {
    await prisma.user.update({ where: { id: julie.id }, data: { showCooking: true } });
    as = matt.id;
    const page = await call("/api/friends/page");
    expect(page.data.cookedMine[0].total).toBe(3);
  });
});
