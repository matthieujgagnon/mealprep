import express from "express";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const { prisma } = await import("../lib/prisma.js");
const { familyRouter } = await import("./family.js");

// Family vote, step 1, against the real database: profiles, a ballot, ranked votes, who's home,
// and approving a meal for a day records the family's choice only (the Planner stays the parents'). Skipped without a database.
let dbUp = true;
try {
  await prisma.$queryRaw`SELECT 1`;
} catch {
  dbUp = false;
}

describe.skipIf(!dbUp)("family vote (database)", () => {
  const stamp = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const week = "2031-03-10";
  let server;
  let base;
  let owner;
  let other;
  let curry;
  let pizza;
  let theirs;
  let as = null;

  async function call(url, { method = "GET", body } = {}) {
    const res = await fetch(`${base}${url}`, { method, headers: { "Content-Type": "application/json", "x-test-user": as ?? "" }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, data: await res.json().catch(() => null) };
  }

  beforeAll(async () => {
    owner = await prisma.user.create({ data: { email: `family-o-${stamp}@example.com`, passwordHash: "x", name: "Sam Tremblay" } });
    other = await prisma.user.create({ data: { email: `family-x-${stamp}@example.com`, passwordHash: "x" } });
    const recipe = (userId, title, isExample = false) =>
      prisma.recipe.create({ data: { userId, title, isExample, instructions: "[]", inCookbook: true, ingredients: { create: [{ name: "rice", position: 0 }] } } });
    curry = await recipe(owner.id, "Lentil curry", true);
    pizza = await recipe(owner.id, "Pizza");
    theirs = await recipe(other.id, "Not yours");
    const app = express();
    app.use(express.json());
    app.use((req, res, next) => {
      const id = req.get("x-test-user");
      if (id) req.userId = id;
      next();
    });
    app.use("/api/family", familyRouter);
    await new Promise((resolve) => {
      server = app.listen(0, resolve);
    });
    base = `http://127.0.0.1:${server.address().port}`;
    as = owner.id;
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: [owner.id, other.id] } } });
    await new Promise((resolve) => server.close(resolve));
  });

  let kid;
  let curryNom;

  it("makes the owner's own parent row on first open, by first name", async () => {
    const { status, data } = await call(`/api/family?week=2031-03-12`);
    expect(status).toBe(200);
    expect(data.weekStart).toBe(week); // any day of the week opens its Monday
    expect(data.picksEach).toBe(3);
    expect(data.members).toEqual([expect.objectContaining({ name: "Sam", role: "parent", isSelf: true })]);
    const again = await call(`/api/family?week=${week}`);
    expect(again.data.members).toHaveLength(1);
  });

  it("adds a kid with diets, and the owner can't be removed", async () => {
    const { status, data } = await call("/api/family/members", { method: "POST", body: { name: "  Ava ", role: "kid", diets: [{ tag: "vegetarian", days: [0] }, { tag: "bogus" }] } });
    expect(status).toBe(201);
    expect(data).toMatchObject({ name: "Ava", role: "kid", diets: [{ tag: "vegetarian", days: [0] }] });
    expect(data.colour).not.toBe("orange"); // the owner's
    kid = data;
    expect((await call("/api/family/members", { method: "POST", body: { name: " " } })).status).toBe(400);
    const self = (await call(`/api/family?week=${week}`)).data.members.find((m) => m.isSelf);
    expect((await call(`/api/family/members/${self.id}`, { method: "DELETE" })).status).toBe(400);
    expect((await call(`/api/family/members/${self.id}`, { method: "PATCH", body: { role: "kid" } })).data.role).toBe("parent");
  });

  it("puts only the owner's own recipes on the ballot", async () => {
    let r = await call("/api/family/nominations", { method: "POST", body: { weekStart: week, recipeId: curry.id, parentsPick: true } });
    expect(r.status).toBe(201);
    r = await call("/api/family/nominations", { method: "POST", body: { weekStart: week, recipeId: pizza.id, addedById: kid.id } });
    expect(r.data.nominations.map((n) => [n.recipe.title, n.parentsPick, n.addedById])).toEqual([
      ["Lentil curry", true, null],
      ["Pizza", false, kid.id],
    ]);
    expect((await call("/api/family/nominations", { method: "POST", body: { weekStart: week, recipeId: theirs.id } })).status).toBe(404);
    curryNom = r.data.nominations[0];
  });

  it("saves a ranking, at most picksEach, and fewer picks drops the extra ranks", async () => {
    const { data } = await call(`/api/family?week=${week}`);
    const pizzaNom = data.nominations[1];
    let r = await call("/api/family/votes", { method: "PUT", body: { weekStart: week, memberId: kid.id, ranking: [pizzaNom.id, curryNom.id] } });
    expect(r.data.votes.sort((a, b) => a.rank - b.rank)).toEqual([
      { memberId: kid.id, nominationId: pizzaNom.id, rank: 1 },
      { memberId: kid.id, nominationId: curryNom.id, rank: 2 },
    ]);
    expect((await call("/api/family/votes", { method: "PUT", body: { weekStart: week, memberId: kid.id, ranking: ["a", "b", "c", "d"] } })).status).toBe(400);
    r = await call("/api/family/week", { method: "PATCH", body: { weekStart: week, picksEach: 1 } });
    expect(r.data.picksEach).toBe(2);
    r = await call("/api/family/week", { method: "PATCH", body: { weekStart: week, picksEach: 2 } });
    expect(r.data.votes).toHaveLength(2);
  });

  it("approving only records the family's choice: nothing goes in the Planner", async () => {
    let r = await call(`/api/family/nominations/${curryNom.id}/approve`, { method: "POST", body: { dayOfWeek: 0 } });
    expect(r.data.nominations.find((n) => n.id === curryNom.id).approvedDay).toBe(0);
    r = await call(`/api/family/nominations/${curryNom.id}/approve`, { method: "POST", body: { dayOfWeek: 1 } });
    expect(r.data.nominations.find((n) => n.id === curryNom.id).approvedDay).toBe(1);
    expect(await prisma.plannerEntry.count({ where: { userId: owner.id } })).toBe(0);
    // An example recipe the family picks is still an example: only planning it is the person's act.
    expect((await prisma.recipe.findUnique({ where: { id: curry.id } })).isExample).toBe(true);
    expect((await call(`/api/family/nominations/${curryNom.id}/approve`, { method: "POST", body: { dayOfWeek: 7 } })).status).toBe(400);

    r = await call("/api/family/away", { method: "PUT", body: { weekStart: week, memberId: kid.id, days: [0, 4, 9] } });
    expect(r.data.away.map((a) => a.dayOfWeek).sort()).toEqual([0, 4]);
  });

  it("a veto takes back the day; undo clears it", async () => {
    let r = await call(`/api/family/nominations/${curryNom.id}`, { method: "PATCH", body: { vetoed: true } });
    expect(r.data.nominations.find((n) => n.id === curryNom.id)).toMatchObject({ vetoed: true, approvedDay: null });
    r = await call(`/api/family/nominations/${curryNom.id}/approve`, { method: "POST", body: { dayOfWeek: 3 } });
    expect(r.data.nominations.find((n) => n.id === curryNom.id)).toMatchObject({ vetoed: false, approvedDay: 3 });
    r = await call(`/api/family/nominations/${curryNom.id}/approve`, { method: "DELETE" });
    expect(r.data.nominations.find((n) => n.id === curryNom.id).approvedDay).toBeNull();
  });

  it("a kid's idea waits for a parent, 2 a week; only ballot meals are ranked", async () => {
    const extra = await Promise.all(
      ["Pancakes", "Burgers", "Tacos"].map((title) => prisma.recipe.create({ data: { userId: owner.id, title, instructions: "[]", inCookbook: true } }))
    );
    const nextWeek = "2031-03-17";
    let r = await call("/api/family/nominations", { method: "POST", body: { weekStart: nextWeek, recipeId: extra[0].id, addedById: kid.id, suggest: true } });
    expect(r.status).toBe(201);
    const idea = r.data.nominations.find((n) => n.recipe.title === "Pancakes");
    expect(idea).toMatchObject({ status: "suggested", addedById: kid.id, parentsPick: false });
    // Waiting ideas can't be ranked.
    r = await call("/api/family/votes", { method: "PUT", body: { weekStart: nextWeek, memberId: kid.id, ranking: [idea.id] } });
    expect(r.data.votes).toHaveLength(0);
    r = await call("/api/family/nominations", { method: "POST", body: { weekStart: nextWeek, recipeId: extra[1].id, addedById: kid.id, suggest: true } });
    expect(r.status).toBe(201);
    r = await call("/api/family/nominations", { method: "POST", body: { weekStart: nextWeek, recipeId: extra[2].id, addedById: kid.id, suggest: true } });
    expect(r.status).toBe(400); // 2 ideas a week
    // A parent adds one, says not this week to the other.
    const burgers = r.data?.nominations?.find?.((n) => n.recipe.title === "Burgers") ?? (await call(`/api/family?week=${nextWeek}`)).data.nominations.find((n) => n.recipe.title === "Burgers");
    r = await call(`/api/family/nominations/${idea.id}`, { method: "PATCH", body: { status: "ballot" } });
    expect(r.data.nominations.find((n) => n.id === idea.id).status).toBe("ballot");
    r = await call(`/api/family/nominations/${burgers.id}`, { method: "PATCH", body: { status: "declined" } });
    expect(r.data.nominations.find((n) => n.id === burgers.id).status).toBe("declined");
    r = await call("/api/family/votes", { method: "PUT", body: { weekStart: nextWeek, memberId: kid.id, ranking: [idea.id, burgers.id] } });
    expect(r.data.votes).toEqual([{ memberId: kid.id, nominationId: idea.id, rank: 1 }]);
  });

  it("keeps another account out", async () => {
    as = other.id;
    expect((await call(`/api/family/members/${kid.id}`, { method: "PATCH", body: { name: "X" } })).status).toBe(404);
    expect((await call(`/api/family/nominations/${curryNom.id}/approve`, { method: "POST", body: { dayOfWeek: 1 } })).status).toBe(404);
    expect((await call("/api/family/votes", { method: "PUT", body: { weekStart: week, memberId: kid.id, ranking: [] } })).status).toBe(404);
    as = owner.id;
  });
});
