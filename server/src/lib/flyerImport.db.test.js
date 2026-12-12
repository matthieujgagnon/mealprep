import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "./prisma.js";
import { runImportForUser } from "./flyerImport.js";

// Runs a whole import against the real database with Flipp answered by
// fixtures - checks what gets written, history and failures. Skipped when no
// database is reachable.
let dbUp = true;
try {
  await prisma.$queryRaw`SELECT 1`;
} catch {
  dbUp = false;
}

import { currentWhere, flyerScope, pastWhere } from "./sharedFlyers.js";

// Flyer ids unique to this run: shared rows belong to no account, so they're
// cleaned up by flyer id.
const RUN = `t${Date.now()}`;
const flyerA = `${RUN}-a`;
const flyerB = `${RUN}-b`;

function fetchWith({ flipp = true, items = null, pages = {}, flyerId = flyerA, asked = [] } = {}) {
  return async (url) => {
    const u = String(url);
    asked.push(new URL(u).pathname);
    if (!flipp) return { ok: false, status: 503 };
    const page = u.match(/\/items\/([^?]+)/);
    const body = u.includes("/flipp/flyers?")
      ? { flyers: [{ id: flyerId, merchant: "Metro", valid_to: "2099-12-31T23:59:59-04:00", categories: ["Groceries"] }] }
      : page
        ? { item: pages[page[1]] || {} }
        : { items: items || [{ name: "Boneless Chicken Breasts", price: "4.49", post_price_text: "/lb" }, { name: "Banner", price: "" }] };
    return { ok: true, json: async () => body };
  };
}

const seen = async (userId) => prisma.flyerDeal.findMany({ where: currentWhere(userId, await flyerScope(userId)) });

describe.skipIf(!dbUp)("runImportForUser", () => {
  let user;
  let other;
  beforeAll(async () => {
    user = await prisma.user.create({ data: { email: `flyer-import-${Date.now()}@example.com`, passwordHash: "x" } });
    other = await prisma.user.create({ data: { email: `flyer-import-other-${Date.now()}@example.com`, passwordHash: "x" } });
  });
  afterAll(async () => {
    await prisma.flyerDeal.deleteMany({ where: { shared: true, flyerId: { startsWith: RUN } } });
    await prisma.flyerDeal.deleteMany({ where: { shared: true, item: { startsWith: RUN } } });
    if (user) await prisma.user.delete({ where: { id: user.id } });
    if (other) await prisma.user.delete({ where: { id: other.id } });
    await prisma.$disconnect();
  });

  it("saves Flipp's flyer once, shared, as this week's deals", async () => {
    // A deal an older version took from Le Rabais is retired, not shown; a
    // Flipp row saved for this account before flyers were shared is replaced.
    await prisma.flyerDeal.createMany({
      data: [
        { userId: user.id, source: "Le Rabais", store: "Adonis", item: "Lemons", matchName: "lemons", price: "$0.50", unitPrice: 0.5, unitBasis: "each", category: "produce" },
        { userId: user.id, source: "Flipp", store: "Metro", item: "Old copy", matchName: "old copy", price: "$1.00", category: "other" },
      ],
    });
    const settings = await runImportForUser(user.id, { fetchImpl: fetchWith() });
    expect(settings).toMatchObject({ lastImportOk: true, lastImportCount: 1, lastImportSource: "Flipp", lastImportMessage: "Metro: 1 item, 0 with photos." });

    const current = await seen(user.id);
    expect(current.map((d) => [d.source, d.store, d.price, d.unitPrice, d.shared, d.userId, d.flyerId])).toEqual([
      ["Flipp", "Metro", "$4.49/lb", 4.49, true, null, flyerA],
    ]);
    expect(await prisma.flyerDeal.count({ where: { userId: user.id, source: "Flipp" } })).toBe(0);
    expect(await prisma.flyerDeal.findFirst({ where: { userId: user.id, source: "Le Rabais" } })).toMatchObject({ isCurrent: false });
    await prisma.flyerDeal.deleteMany({ where: { userId: user.id, source: "Le Rabais" } });
  });

  it("links another account to a flyer already saved, without reading it again", async () => {
    const asked = [];
    const settings = await runImportForUser(other.id, { fetchImpl: fetchWith({ asked }) });
    expect(settings).toMatchObject({ lastImportOk: true, lastImportCount: 1 });
    expect(asked.filter((p) => !p.endsWith("/flyers"))).toEqual([]);
    expect(await prisma.flyerDeal.count({ where: { flyerId: flyerA } })).toBe(1);
    expect((await seen(other.id)).map((d) => d.flyerId)).toEqual([flyerA]);

    // Re-importing the same week changes nothing.
    await runImportForUser(user.id, { fetchImpl: fetchWith() });
    expect(await prisma.flyerDeal.count({ where: { flyerId: flyerA } })).toBe(1);
  });

  it("keeps last week's flyer as everyone's history when next week's comes out", async () => {
    await runImportForUser(user.id, { fetchImpl: fetchWith({ flyerId: flyerB, items: [{ name: "Boneless Chicken Breasts", price: "3.99", post_price_text: "/lb" }] }) });
    expect((await seen(user.id)).map((d) => [d.flyerId, d.price])).toEqual([[flyerB, "$3.99/lb"]]);
    // The other account hasn't imported again: it still sees last week's.
    expect((await seen(other.id)).map((d) => d.flyerId)).toEqual([flyerA]);
    const past = await prisma.flyerDeal.findMany({ where: { ...pastWhere(user.id, await flyerScope(user.id)), flyerId: { startsWith: RUN } } });
    expect(past.map((d) => [d.flyerId, d.price])).toEqual([[flyerA, "$4.49/lb"]]);
  });

  it("corrects past weeks' shared Flipp rows saved before items were read from their own pages", async () => {
    const twoWeeksAgo = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);
    const past = { shared: true, source: "Flipp", store: "Metro", category: "other", isCurrent: false, createdAt: twoWeeksAgo };
    await prisma.flyerDeal.createMany({
      data: [
        { ...past, item: `${RUN} Pommes Cortland`, matchName: "pommes cortland", price: "$1.29", unitPrice: 1.29, unitBasis: "each" },
        { ...past, item: `${RUN} Vin rouge Les Trois Pignons`, matchName: "vin rouge les trois pignons", price: "$3.00", unitPrice: 3, unitBasis: "each" },
      ],
    });
    await runImportForUser(user.id, {
      fetchImpl: fetchWith({
        flyerId: `${RUN}-c`,
        items: [
          { id: 1, name: `${RUN} Pommes Cortland`, price: "0.99", discount: 40 },
          { id: 2, name: `${RUN} Vin rouge Les Trois Pignons`, price: "3.0" },
        ],
        pages: { 1: { price_text: "/lb", original_price: "1.69" }, 2: { pre_price_text: "rebais de", description: "750 ml" } },
      }),
    });
    const rows = await prisma.flyerDeal.findMany({ where: { shared: true, item: { startsWith: RUN } } });
    const at = (re, current) => rows.find((r) => re.test(r.item) && r.isCurrent === current);
    expect(at(/Pommes/, true)).toMatchObject({ price: "$0.99/lb", unitPrice: 0.99, unitBasis: "lb", regularPrice: 1.69 });
    expect(at(/Vin/, true)).toMatchObject({ price: "$3.00 off", unitPrice: null, unitBasis: null });
    // Two weeks ago: the apples were per lb, the wine $3 off.
    expect(at(/Pommes/, false)).toMatchObject({ price: "$1.29/lb", unitPrice: 1.29, unitBasis: "lb" });
    expect(at(/Vin/, false)).toMatchObject({ price: "$3.00 off", unitPrice: null, unitBasis: null });
  });

  it("reports when Flipp can't be read, and keeps this week's deals", async () => {
    const before = (await seen(user.id)).map((d) => d.flyerId);
    const settings = await runImportForUser(user.id, { fetchImpl: fetchWith({ flipp: false }) });
    expect(settings).toMatchObject({ lastImportOk: false, lastImportCount: 0, lastImportSource: null });
    expect(settings.lastImportMessage).toMatch(/^Flipp: Flipp answered 503/);
    expect((await seen(user.id)).map((d) => d.flyerId)).toEqual(before);
    expect(before.length).toBeGreaterThan(0);
  });
});
