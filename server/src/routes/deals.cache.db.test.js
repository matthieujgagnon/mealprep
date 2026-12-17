import { afterAll, describe, expect, it, vi } from "vitest";
import { prisma } from "../lib/prisma.js";
import { currentDeals, forgetAllDeals, forgetKeptDeals } from "./deals.js";

// The week's deals are built once and kept: in the server's memory, and in
// DealsCache so a restart or a sleep doesn't build them again. Accounts that
// follow the same flyers and stores read one copy; an account with its own
// uploads has its own. Two asks at once share one build. Against the real
// database; skipped when none is reachable.
let dbUp = true;
try {
  await prisma.$queryRaw`SELECT 1`;
} catch {
  dbUp = false;
}

describe.skipIf(!dbUp)("the week's deals, kept and shared", () => {
  const stamp = `${Date.now()}-${Math.floor(Math.random() * 1e4)}`;
  const flyerId = `cache-test-${stamp}`;
  const store = `CacheMart ${stamp}`;
  const users = [];
  let keys = [];

  afterAll(async () => {
    await prisma.dealsCache.deleteMany({ where: { key: { in: keys } } });
    await prisma.flyerDeal.deleteMany({ where: { OR: [{ flyerId }, { userId: { in: users } }] } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
  });

  async function account(name) {
    const user = await prisma.user.create({ data: { email: `deals-cache-${name}-${stamp}@example.com`, passwordHash: "x", name } });
    users.push(user.id);
    await prisma.flyerSettings.create({ data: { userId: user.id, postalCode: "H1W 1A1", stores: JSON.stringify([store]), flyerIds: JSON.stringify([flyerId]) } });
    return user.id;
  }

  it("two accounts on the same flyers share one build and one saved copy; a restart loads it instead of building", async () => {
    const sharedKey = `scope:${flyerId}|${store}`;
    keys.push(sharedKey);
    await prisma.flyerDeal.createMany({
      data: [
        { shared: true, flyerId, store, source: "Flipp", category: "protein", item: "Poitrines de poulet | Chicken breasts", matchName: "chicken breasts", price: "$4.99/lb", unitPrice: 4.99, unitBasis: "lb" },
        { shared: true, flyerId, store, source: "Flipp", category: "produce", item: "Carottes | Carrots", matchName: "carrots", price: "$1.99", unitPrice: 1.99, unitBasis: "each" },
      ],
    });
    const a = await account("a");
    const b = await account("b");

    const findMany = vi.spyOn(prisma.flyerDeal, "findMany");
    const [forA, forB] = await Promise.all([currentDeals(a), currentDeals(b)]);
    expect(forA).toHaveLength(2);
    expect(forB.map((d) => d.id).sort()).toEqual(forA.map((d) => d.id).sort());
    // One build: one read of this week's rows and one of the history, not two of each.
    expect(findMany).toHaveBeenCalledTimes(2);
    const saved = await prisma.dealsCache.findUnique({ where: { key: sharedKey } });
    expect(JSON.parse(saved.lite).deals).toHaveLength(2);

    // As after a restart: nothing in memory, the saved copy is used, nothing is built.
    forgetKeptDeals();
    findMany.mockClear();
    expect(await currentDeals(b)).toHaveLength(2);
    expect(findMany).not.toHaveBeenCalled();

    // A change the signature can't see clears the saved copies too.
    forgetAllDeals();
    await vi.waitFor(async () => expect(await prisma.dealsCache.findUnique({ where: { key: sharedKey } })).toBeNull());
    findMany.mockRestore();
  });

  it("an account with a flyer it uploaded has its own copy", async () => {
    const c = await account("c");
    keys.push(`own:${c}`);
    await prisma.flyerDeal.create({
      data: { userId: c, store: "Metro", source: "Metro", category: "dairy", item: "Beurre | Butter", matchName: "butter", price: "$4.49", unitPrice: 4.49, unitBasis: "each" },
    });
    const deals = await currentDeals(c);
    expect(deals.map((d) => d.matchName).sort()).toEqual(["butter", "carrots", "chicken breasts"]);
    expect(await prisma.dealsCache.findUnique({ where: { key: `own:${c}` } })).not.toBeNull();
  });
});
