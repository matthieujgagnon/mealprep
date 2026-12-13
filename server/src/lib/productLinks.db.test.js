import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "./prisma.js";
import { linkProducts } from "./productLinks.js";

let dbUp = true;
try {
  await prisma.$queryRaw`SELECT 1`;
} catch {
  dbUp = false;
}

const RUN = `p${Date.now()}`;

describe.skipIf(!dbUp)("linkProducts", () => {
  beforeAll(async () => {
    const row = { shared: true, source: "Flipp", category: "dairy", price: "$3.99", unitPrice: 3.99, unitBasis: "each", flyerId: RUN };
    await prisma.flyerDeal.createMany({
      data: [
        { ...row, store: "Maxi", item: `YOGOURT ACTIVIA ${RUN} | YOGURT, 650 G`, matchName: `activia ${RUN} yogurt` },
        { ...row, store: "IGA", item: `Danone Activia ${RUN} yogurt, 650 g`, matchName: `danone activia ${RUN} yogurt` },
        { ...row, store: "Metro", item: `Yogourt Activia ${RUN} ou Oikos, 650/750 g`, matchName: `activia ${RUN} yogurt` },
      ],
    });
  });
  afterAll(async () => {
    const rows = await prisma.flyerDeal.findMany({ where: { flyerId: RUN }, select: { productId: true } });
    await prisma.flyerDeal.deleteMany({ where: { flyerId: RUN } });
    await prisma.product.deleteMany({ where: { id: { in: rows.map((r) => r.productId).filter(Boolean) } } });
    await prisma.$disconnect();
  });

  it("links the same product at two stores to one row, and leaves the 'or' tile", async () => {
    const result = await linkProducts({ flyerId: RUN });
    expect(result).toMatchObject({ linked: 2, products: 1, changed: 2 });
    const rows = await prisma.flyerDeal.findMany({ where: { flyerId: RUN }, include: { product: true }, orderBy: { store: "asc" } });
    const [iga, maxi, metro] = rows;
    expect(iga.productId).toBe(maxi.productId);
    expect(metro.productId).toBeNull();
    expect(maxi.product).toMatchObject({ brandId: "activia", groupId: "dairy", grams: 650 });

    // Running again changes nothing.
    expect(await linkProducts({ flyerId: RUN })).toMatchObject({ changed: 0 });
  });
});
