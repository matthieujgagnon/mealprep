import http from "node:http";
import express from "express";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { quebecDay } from "../lib/quebecDay.js";

const { prisma } = await import("../lib/prisma.js");
const { recipesRouter } = await import("./recipes.js");
const { receiptsRouter } = await import("./receipts.js");
const { flyersRouter } = await import("./flyers.js");
const { BUSY_WAITS } = await import("../lib/aiLimit.js");

// Recipes from photos (POST /api/recipes/from-photos, then POST /api/recipes with inImported),
// against the real database, with a stand-in for Gemini on this machine. Skipped when no database
// is reachable.
let dbUp = true;
try {
  await prisma.$queryRaw`SELECT 1`;
} catch {
  dbUp = false;
}

describe.skipIf(!dbUp)("recipes from photos (database)", () => {
  const stamp = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const before = { key: process.env.GEMINI_API_KEY, url: process.env.GOOGLE_GEMINI_BASE_URL };
  let server;
  let gemini;
  let base;
  let userId;
  let asked; // what the stand-in was sent
  let answer; // { status, recipe } it gives
  let busyFirst; // how many times it says it is busy before that

  const listen = (app) => new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });

  beforeAll(async () => {
    gemini = await new Promise((resolve) => {
      const s = http.createServer((req, res) => {
        let body = "";
        req.on("data", (c) => (body += c));
        req.on("end", () => {
          asked.push(JSON.parse(body));
          if (asked.length <= busyFirst) {
            res.writeHead(503, { "Content-Type": "application/json" });
            return res.end(JSON.stringify({ error: { code: 503, message: "high demand", status: "UNAVAILABLE" } }));
          }
          res.writeHead(answer.status, { "Content-Type": "application/json" });
          res.end(JSON.stringify(answer.status === 200 ? { candidates: [{ content: { role: "model", parts: [{ text: JSON.stringify(answer.recipe) }] } }] } : { error: { code: answer.status, message: "no" } }));
        });
      });
      s.listen(0, () => resolve(s));
    });
    process.env.GEMINI_API_KEY = "test";
    process.env.GOOGLE_GEMINI_BASE_URL = `http://127.0.0.1:${gemini.address().port}`;
    userId = (await prisma.user.create({ data: { email: `photos-${stamp}@example.com`, passwordHash: "x" } })).id;
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.userId = userId;
      next();
    });
    app.use("/api/recipes", recipesRouter);
    app.use("/api/receipts", receiptsRouter);
    app.use("/api/flyers", flyersRouter);
    BUSY_WAITS.fill(1);
    server = await listen(app);
    base = `http://127.0.0.1:${server.address().port}/api/recipes`;
  });
  beforeEach(async () => {
    asked = [];
    busyFirst = 0;
    await prisma.aiUsage.deleteMany({ where: { userId } });
    answer = { status: 200, recipe: { isRecipe: true, title: "Soupe", servings: 6, ingredients: [{ line: "2 tasses de lentilles", unsure: false }, { line: "1 c. à thé de cumin", unsure: true }], steps: ["Cuire."] } };
  });
  afterAll(async () => {
    for (const [name, value] of [["GEMINI_API_KEY", before.key], ["GOOGLE_GEMINI_BASE_URL", before.url]]) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    await prisma.user.delete({ where: { id: userId } });
    server.close();
    gemini.close();
  });

  async function read(count = 1, type = "image/jpeg") {
    const form = new FormData();
    for (let i = 0; i < count; i++) form.append("photos", new Blob([`page ${i}`], { type }), "page");
    const res = await fetch(`${base}/from-photos`, { method: "POST", body: form, headers: { "X-Lang": "en" } });
    return { status: res.status, data: await res.json() };
  }
  const used = async () => (await prisma.aiUsage.findFirst({ where: { userId, day: quebecDay(new Date()) } }))?.count ?? 0;

  it("reads two pages as one recipe and one reading, and saves nothing", async () => {
    const { status, data } = await read(2);
    expect(status).toBe(200);
    expect(data.recipe).toMatchObject({ title: "Soupe", baseServings: 6, prepTimeMinutes: null, instructions: ["Cuire."] });
    expect(data.recipe.ingredients).toMatchObject([{ name: "Lentilles", quantity: 2, unit: "cup", unsure: false }, { name: "Cumin", quantity: 1, unit: "tsp", unsure: true }]);
    expect(asked).toHaveLength(1);
    expect(JSON.stringify(asked[0]).match(/inlineData/g)).toHaveLength(2);
    expect(await used()).toBe(1);
    expect(await prisma.recipe.count({ where: { userId } })).toBe(0);
  });

  it("refuses what isn't a photo, or too many, without using a reading", async () => {
    expect(await read(0)).toMatchObject({ status: 400, data: { code: "recipePhotos.none" } });
    expect(await read(1, "application/pdf")).toMatchObject({ status: 400, data: { code: "recipePhotos.type" } });
    expect(await read(5)).toMatchObject({ status: 400, data: { code: "recipePhotos.tooMany" } });
    expect(asked).toHaveLength(0);
    expect(await used()).toBe(0);
  });

  it("says when there is no recipe, and gives the reading back when Gemini is down", async () => {
    answer.recipe = { isRecipe: false, ingredients: [], steps: [] };
    expect(await read()).toMatchObject({ status: 422, data: { code: "recipePhotos.unreadable" } });
    expect(await used()).toBe(1);
    answer = { status: 403 };
    expect(await read()).toMatchObject({ status: 502, data: { code: "geminiKey" } });
    expect(await used()).toBe(1);
  });

  it("asks again by itself while Gemini is busy, as one reading", async () => {
    busyFirst = 2;
    expect(await read()).toMatchObject({ status: 200, data: { recipe: { title: "Soupe" } } });
    expect(asked).toHaveLength(3);
    expect(await used()).toBe(1);
  });

  it("says in plain words that Gemini is still busy, for recipes, receipts and flyers, and gives the reading back", async () => {
    busyFirst = Infinity;
    const file = async (path, lang) => {
      const form = new FormData();
      form.append("store", "IGA");
      form.append("file", new Blob(["page"], { type: "image/jpeg" }), "page.jpg");
      const res = await fetch(base.replace("/recipes", path), { method: "POST", body: form, headers: { "X-Lang": lang } });
      return { status: res.status, data: await res.json() };
    };
    const answers = [await read(), await file("/receipts/parse", "en"), await file("/flyers/upload", "fr")];
    for (const { status, data } of answers) {
      expect(status).toBe(503);
      expect(data.code).toBe("geminiBusy");
      expect(data.error).not.toMatch(/Gemini|high demand|[{}]/);
    }
    expect(answers[1].data.error).toMatch(/^Google's AI is too busy right now/);
    expect(answers[2].data.error).toMatch(/^L'IA de Google est débordée/);
    expect(asked).toHaveLength(9);
    expect(await used()).toBe(0);
  });

  it("stops at the day's limit, shared with receipts and flyers", async () => {
    await prisma.aiUsage.create({ data: { userId, day: quebecDay(new Date()), count: 1000 } });
    expect(await read()).toMatchObject({ status: 429, data: { code: "aiLimit" } });
    expect(asked).toHaveLength(0);
  });

  it("saves the checked recipe to Imported, and one written by hand still goes to the Cookbook", async () => {
    const save = async (body) => (await fetch(base, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })).json();
    const ingredients = [{ name: "Chicken", quantity: 1, unit: "lb" }];
    const imported = await save({ title: "From a photo", ingredients, inImported: true, mealSlots: ["dinner"] });
    expect(imported).toMatchObject({ inImported: true, inCookbook: false, mealSlots: ["dinner"], baseServings: 4 });
    expect(imported.fridgeLifeDays).toBeGreaterThan(0);
    expect(await save({ title: "By hand", ingredients })).toMatchObject({ inImported: false, inCookbook: true, fridgeLifeDays: null });
  });
});
