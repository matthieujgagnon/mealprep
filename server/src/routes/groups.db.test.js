import express from "express";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const { prisma } = await import("../lib/prisma.js");
const { shareRouter } = await import("./share.js");
const { groupsRouter } = await import("./groups.js");

// Friend groups, against the real database: each member says yes, a shared recipe waits on the
// shelf until each member takes their own copy, and the last member out ends the group.
// Skipped when no database is reachable.
let dbUp = true;
try {
  await prisma.$queryRaw`SELECT 1`;
} catch {
  dbUp = false;
}

describe.skipIf(!dbUp)("friend groups (database)", () => {
  const stamp = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  let server;
  let base;
  let ana;
  let ben;
  let cleo;
  let stranger;
  let recipe;
  let groupId;
  let as = null;

  async function call(url, { method = "GET", body } = {}) {
    const res = await fetch(`${base}${url}`, { method, headers: { "Content-Type": "application/json", "x-test-user": as ?? "" }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, data: await res.json().catch(() => null) };
  }

  beforeAll(async () => {
    const user = (key, name) => prisma.user.create({ data: { email: `group-${key}-${stamp}@example.com`, passwordHash: "x", name } });
    [ana, ben, cleo, stranger] = await Promise.all([user("ana", "Ana Gagné"), user("ben", "Ben Roy"), user("cleo", "Cléo Lee"), user("x", "Xavier")]);
    const pair = (a, b) => (a < b ? { userAId: a, userBId: b } : { userAId: b, userBId: a });
    await prisma.friendship.create({ data: pair(ana.id, ben.id) });
    recipe = await prisma.recipe.create({
      data: { userId: ana.id, title: "Tourtière", instructions: JSON.stringify(["Bake."]), inCookbook: true, ingredients: { create: [{ name: "ground pork", position: 0 }] } },
    });
    const app = express();
    app.use(express.json());
    app.use((req, res, next) => {
      const id = req.get("x-test-user");
      if (id) req.userId = id;
      next();
    });
    app.use("/api/share", shareRouter);
    app.use("/api/groups", groupsRouter);
    await new Promise((resolve) => {
      server = app.listen(0, resolve);
    });
    base = `http://127.0.0.1:${server.address().port}`;
  });

  afterAll(async () => {
    await prisma.recipeGroup.deleteMany({ where: { id: groupId } });
    await prisma.user.deleteMany({ where: { id: { in: [ana.id, ben.id, cleo.id, stranger.id] } } });
    await new Promise((resolve) => server.close(resolve));
  });

  it("makes a group: the maker is a member, a picked friend is invited, a non-friend is skipped", async () => {
    as = ana.id;
    const made = await call("/api/groups", { method: "POST", body: { name: "  The cousins  ", colour: "green", friendIds: [ben.id, stranger.id] } });
    expect(made.status).toBe(201);
    groupId = made.data.id;
    const [group] = (await call("/api/groups")).data;
    expect(group).toMatchObject({ name: "The cousins", colour: "green", status: "member", members: [{ id: ana.id, name: "Ana" }], invited: [{ id: ben.id, name: "Ben" }] });
    expect((await call("/api/groups", { method: "POST", body: { name: " " } })).status).toBe(400);
  });

  it("an invited friend sees the invite, but not the shelf, until they join", async () => {
    as = ben.id;
    const [invite] = (await call("/api/groups")).data;
    expect(invite).toMatchObject({ status: "invited", invitedBy: "Ana", shelfCount: 0 });
    expect((await call(`/api/groups/${groupId}/shelf`)).status).toBe(404);
    expect((await call(`/api/groups/${groupId}/join`, { method: "POST" })).status).toBe(200);
    expect((await call(`/api/groups/${groupId}/shelf`)).data).toEqual([]);
  });

  it("the group's link lets someone new join (and makes them the sender's friend)", async () => {
    as = ana.id;
    const link = await call("/api/share/links", { method: "POST", body: { groupId } });
    expect(link.status).toBe(201);
    as = null;
    expect((await call(`/api/share/${link.data.token}`)).data).toMatchObject({ kind: "group", senderName: "Ana", group: { name: "The cousins", colour: "green" } });
    as = cleo.id;
    expect((await call(`/api/share/${link.data.token}/save`, { method: "POST" })).status).toBe(200);
    expect((await call("/api/groups")).data[0]).toMatchObject({ status: "member" });
    expect(await prisma.friendship.count({ where: { OR: [{ userAId: cleo.id }, { userBId: cleo.id }] } })).toBe(1);
    as = stranger.id;
    expect((await call("/api/share/links", { method: "POST", body: { groupId } })).status).toBe(404);
  });

  it("a recipe on the shelf waits until each member takes their own copy", async () => {
    as = ana.id;
    expect((await call(`/api/groups/${groupId}/shelf`, { method: "POST", body: { recipeId: recipe.id } })).status).toBe(201);
    expect((await call(`/api/groups/${groupId}/shelf`, { method: "POST", body: { recipeId: recipe.id } })).data.already).toBe(true);
    as = ben.id;
    const [card] = (await call(`/api/groups/${groupId}/shelf`)).data;
    expect(card).toMatchObject({ from: "Ana", mine: false, copy: null, recipe: { title: "Tourtière", ingredientCount: 1 } });
    expect(await prisma.recipe.count({ where: { userId: ben.id } })).toBe(0);

    // Plan it: a copy kept off the Recipes page.
    const planned = await call(`/api/groups/${groupId}/shelf/${card.id}/copy`, { method: "POST", body: {} });
    expect(planned.data.recipe).toMatchObject({ title: "Tourtière", onShelf: true, inCookbook: false, sharedGroupId: groupId, sharedByName: "Ana", isExample: false });
    // + Cookbook afterwards keeps the same copy.
    const kept = await call(`/api/groups/${groupId}/shelf/${card.id}/copy`, { method: "POST", body: { toCookbook: true } });
    expect(kept.data.recipe).toMatchObject({ id: planned.data.recipe.id, onShelf: false, inCookbook: true });
    expect(await prisma.recipe.count({ where: { userId: ben.id } })).toBe(1);
    expect((await call(`/api/groups/${groupId}/shelf`)).data[0].copy).toMatchObject({ inCookbook: true });

    // Cléo goes straight to + Cookbook; Ana's own recipe never changes.
    as = cleo.id;
    expect((await call(`/api/groups/${groupId}/shelf/${card.id}/copy`, { method: "POST", body: { toCookbook: true } })).data.recipe).toMatchObject({ inCookbook: true, onShelf: false });
    expect(await prisma.recipe.findUnique({ where: { id: recipe.id } })).toMatchObject({ title: "Tourtière", userId: ana.id });
  });

  it("leaving keeps your copies, takes your shelf recipes off, and the last one out ends the group", async () => {
    as = ana.id;
    expect((await call(`/api/groups/${groupId}/membership`, { method: "DELETE" })).status).toBe(204);
    as = ben.id;
    expect((await call(`/api/groups/${groupId}/shelf`)).data).toEqual([]);
    expect(await prisma.recipe.count({ where: { userId: ben.id } })).toBe(1);
    await call(`/api/groups/${groupId}/membership`, { method: "DELETE" });
    as = cleo.id;
    await call(`/api/groups/${groupId}/membership`, { method: "DELETE" });
    expect(await prisma.recipeGroup.count({ where: { id: groupId } })).toBe(0);
  });
});
