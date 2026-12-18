import express from "express";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const { prisma } = await import("../lib/prisma.js");
const { shareRouter, friendsRouter } = await import("./share.js");

// Sharing with friends, against the real database: a share link is the friend request, saving it
// gives a copy (once), a copy never changes the sender's recipe, and only friends can send
// straight to each other. Skipped when no database is reachable.
let dbUp = true;
try {
  await prisma.$queryRaw`SELECT 1`;
} catch {
  dbUp = false;
}

describe.skipIf(!dbUp)("sharing with friends (database)", () => {
  const stamp = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  let server;
  let base;
  let sam;
  let lea;
  let stranger;
  let recipe;
  let as = null; // the account the next call is made as (null = signed out)

  async function call(url, { method = "GET", body } = {}) {
    const res = await fetch(`${base}${url}`, { method, headers: { "Content-Type": "application/json", "x-test-user": as ?? "" }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, data: await res.json().catch(() => null) };
  }

  beforeAll(async () => {
    sam = await prisma.user.create({ data: { email: `share-sam-${stamp}@example.com`, passwordHash: "x", name: "Sam Tremblay" } });
    lea = await prisma.user.create({ data: { email: `share-lea-${stamp}@example.com`, passwordHash: "x", name: "Léa Roy", nickname: "Lé" } });
    stranger = await prisma.user.create({ data: { email: `share-x-${stamp}@example.com`, passwordHash: "x", name: "Xavier" } });
    recipe = await prisma.recipe.create({
      data: {
        userId: sam.id,
        title: "Lentil dal",
        instructions: JSON.stringify(["Cook the lentils."]),
        inCookbook: true,
        baseServings: 4,
        ingredients: { create: [{ name: "red lentils", quantity: 1, unit: "cup", position: 0 }, { name: "coconut milk", position: 1 }] },
      },
    });
    const app = express();
    app.use(express.json());
    // Stands in for the session: requireAuth in share.js reads the cookie, so the test router
    // sets req.userId and the share routes that need a session get a fake requireAuth below.
    app.use((req, res, next) => {
      const id = req.get("x-test-user");
      if (id) req.userId = id;
      next();
    });
    app.use("/api/share", shareRouter);
    app.use("/api/friends", friendsRouter);
    await new Promise((resolve) => {
      server = app.listen(0, resolve);
    });
    base = `http://127.0.0.1:${server.address().port}`;
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: [sam.id, lea.id, stranger.id] } } });
    await new Promise((resolve) => server.close(resolve));
  });

  let token;

  it("lets the owner make a link, and shows anyone a preview without their email", async () => {
    as = sam.id;
    const made = await call("/api/share/links", { method: "POST", body: { recipeId: recipe.id } });
    expect(made.status).toBe(201);
    token = made.data.token;
    expect(made.data.path).toBe(`/share/${token}`);
    as = null;
    const preview = await call(`/api/share/${token}`);
    expect(preview.status).toBe(200);
    expect(preview.data).toMatchObject({ senderName: "Sam", expired: false, kind: "recipe", recipe: { title: "Lentil dal", ingredientCount: 2 } });
    expect(JSON.stringify(preview.data)).not.toContain("example.com");
  });

  it("won't make a link for someone else's recipe", async () => {
    as = lea.id;
    expect((await call("/api/share/links", { method: "POST", body: { recipeId: recipe.id } })).status).toBe(404);
  });

  it("saving the link makes them friends and gives a copy in From friends, once", async () => {
    as = lea.id;
    const saved = await call(`/api/share/${token}/save`, { method: "POST" });
    expect(saved.status).toBe(200);
    expect(saved.data.friendName).toBe("Sam");
    const copy = saved.data.recipe;
    expect(copy).toMatchObject({ title: "Lentil dal", inCookbook: false, inImported: false, sharedByName: "Sam", sharedSeen: false, sharedById: sam.id });
    expect(copy.userId).toBe(lea.id);
    expect(copy.ingredients.map((i) => i.name)).toEqual(["red lentils", "coconut milk"]);
    const again = await call(`/api/share/${token}/save`, { method: "POST" });
    expect(again.data.recipe.id).toBe(copy.id);
    // Changing the copy leaves Sam's recipe as it was.
    await prisma.recipe.update({ where: { id: copy.id }, data: { title: "Léa's dal" } });
    expect((await prisma.recipe.findUnique({ where: { id: recipe.id } })).title).toBe("Lentil dal");
    const friends = await call("/api/friends");
    expect(friends.data.map((f) => f.name)).toEqual(["Sam"]);
    expect(friends.data[0].received).toBe(1);
  });

  it("only sends straight to a friend, and not twice", async () => {
    const second = await prisma.recipe.create({ data: { userId: sam.id, title: "Sunday chili", instructions: "[]" } });
    as = sam.id;
    const sent = await call(`/api/friends/${lea.id}/send`, { method: "POST", body: { recipeId: second.id } });
    expect(sent.status).toBe(201);
    const twice = await call(`/api/friends/${lea.id}/send`, { method: "POST", body: { recipeId: second.id } });
    expect(twice.data.already).toBe(true);
    expect((await call(`/api/friends/${stranger.id}/send`, { method: "POST", body: { recipeId: second.id } })).status).toBe(403);
    const list = await call(`/api/friends?recipeId=${second.id}`);
    expect(list.data[0]).toMatchObject({ name: "Lé" });
    expect(list.data[0].sentAt).toBeTruthy();
  });

  it("refuses an expired link, and your own link just says so", async () => {
    as = sam.id;
    expect((await call(`/api/share/${token}/save`, { method: "POST" })).data.own).toBe(true);
    await prisma.shareLink.update({ where: { token }, data: { expiresAt: new Date(Date.now() - 1000) } });
    as = stranger.id;
    expect((await call(`/api/share/${token}/save`, { method: "POST" })).status).toBe(410);
    as = null;
    expect((await call(`/api/share/${token}`)).data.expired).toBe(true);
  });

  it("removing a friend keeps the recipes already shared", async () => {
    as = lea.id;
    expect((await call(`/api/friends/${sam.id}`, { method: "DELETE" })).status).toBe(204);
    expect((await call("/api/friends")).data).toEqual([]);
    expect(await prisma.recipe.count({ where: { userId: lea.id, sharedById: sam.id } })).toBe(2);
  });
});
