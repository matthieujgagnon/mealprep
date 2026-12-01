import express from "express";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const { prisma } = await import("../lib/prisma.js");
const { recipesRouter } = await import("./recipes.js");

// The meal maker's plate (POST /api/recipes/plate), against the real database: it is a recipe
// with isPlate and the picked foods as its ingredients, off the Cookbook, and the same foods made
// again are the same recipe. Skipped when no database is reachable.
let dbUp = true;
try {
  await prisma.$queryRaw`SELECT 1`;
} catch {
  dbUp = false;
}

describe.skipIf(!dbUp)("meal maker plates (database)", () => {
  const stamp = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  let server;
  let base;
  let userId;

  async function call(url, { method = "GET", body } = {}) {
    const res = await fetch(`${base}${url}`, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, data: await res.json().catch(() => null) };
  }
  const parts = [
    { name: "chicken thighs", kind: "protein" },
    { name: "rice", kind: "starch" },
    { name: "broccoli", kind: "veg" },
    { name: "carrots", kind: "veg" },
    { name: "green beans", kind: "veg" },
  ];
  const plate = (body) => call("/api/recipes/plate", { method: "POST", body: { title: "Chicken thighs, rice, broccoli, carrots and green beans", mealType: "dinner", parts, ...body } });

  beforeAll(async () => {
    const user = await prisma.user.create({ data: { email: `plates-${stamp}@example.com`, passwordHash: "x" } });
    userId = user.id;
    const app = express();
    app.use(express.json());
    app.use("/api/recipes", (req, _res, next) => {
      req.userId = userId;
      next();
    }, recipesRouter);
    await new Promise((resolve) => {
      server = app.listen(0, resolve);
    });
    base = `http://127.0.0.1:${server.address().port}`;
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
    await prisma.user.deleteMany({ where: { id: userId } });
    await prisma.$disconnect();
  });

  it("saves a plate as a recipe with its foods, off the Cookbook, with no steps", async () => {
    const made = await plate();
    expect(made.status).toBe(201);
    expect(made.data).toMatchObject({ isPlate: true, inCookbook: false, inImported: false, mealSlots: ["dinner"], instructions: [], baseServings: 4 });
    expect(made.data.ingredients.map((i) => i.name)).toEqual(parts.map((p) => p.name));
  });

  it("makes the same foods into the same recipe, with the new title and meal", async () => {
    const first = (await plate()).data;
    const again = await plate({ title: "Hauts de cuisse de poulet, riz, brocoli, carottes et haricots verts", mealType: "lunch", parts: [...parts].reverse() });
    expect(again.status).toBe(200);
    expect(again.data.id).toBe(first.id);
    expect(again.data.mealSlots).toEqual(["dinner", "lunch"]);
    expect(again.data.title).toMatch(/^Hauts de cuisse/);
    expect(await prisma.recipe.count({ where: { userId, isPlate: true } })).toBe(1);
  });

  it("refuses a plate missing a part", async () => {
    const res = await plate({ parts: parts.filter((p) => p.kind !== "starch") });
    expect(res.status).toBe(400);
  });
});
