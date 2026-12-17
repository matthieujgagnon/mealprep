import { afterAll, describe, expect, it, vi } from "vitest";
import { prisma } from "../lib/prisma.js";
import { currentDeals, forgetDeals, forgetKeptDeals } from "./deals.js";

// The week's deals are built once and kept: in the server's memory, and in
// DealsCache so a restart or a sleep doesn't build them again; two asks at once
// share one build. Against the real database; skipped when none is reachable.
let dbUp = true;
try {
  await prisma.$queryRaw`SELECT 1`;
} catch {
  dbUp = false;
}

describe.skipIf(!dbUp)("the week's deals, kept", () => {
  let userId;

  afterAll(async () => {
    if (userId) {
      await prisma.dealsCache.deleteMany({ where: { userId } });
      await prisma.user.deleteMany({ where: { id: userId } });
    }
  });

  it("saves a copy, loads it after a restart instead of building, and shares one build between two asks", async () => {
    const user = await prisma.user.create({ data: { email: `deals-cache-${Date.now()}@example.com`, passwordHash: "x", name: "Cache" } });
    userId = user.id;
    await prisma.flyerDeal.createMany({
      data: [
        { userId, store: "Metro", source: "Metro", category: "protein", item: "Poitrines de poulet | Chicken breasts", matchName: "chicken breasts", price: "$4.99/lb", unitPrice: 4.99, unitBasis: "lb" },
        { userId, store: "IGA", source: "IGA", category: "produce", item: "Carottes | Carrots", matchName: "carrots", price: "$1.99", unitPrice: 1.99, unitBasis: "each" },
      ],
    });

    const findMany = vi.spyOn(prisma.flyerDeal, "findMany");
    const [a, b] = await Promise.all([currentDeals(userId), currentDeals(userId)]);
    expect(a.map((d) => d.item).sort()).toEqual(b.map((d) => d.item).sort());
    expect(a).toHaveLength(2);
    // One build: one read of this week's rows and one of the history, not two of each.
    expect(findMany).toHaveBeenCalledTimes(2);

    const saved = await prisma.dealsCache.findUnique({ where: { userId } });
    expect(saved.sig).toBeTruthy();
    expect(JSON.parse(saved.lite).deals).toHaveLength(2);

    // As after a restart: nothing in memory, the saved copy is used, nothing is built.
    forgetKeptDeals();
    findMany.mockClear();
    const again = await currentDeals(userId);
    expect(again).toHaveLength(2);
    expect(findMany).not.toHaveBeenCalled();

    // A change the signature can't see clears the saved copy too.
    forgetDeals(userId);
    await vi.waitFor(async () => expect(await prisma.dealsCache.findUnique({ where: { userId } })).toBeNull());
    findMany.mockRestore();
  });
});
