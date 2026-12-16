import { describe, expect, it } from "vitest";
import { comparablePrice, packageSize, productWords } from "./priceCompare.js";
import { withPriceHistory } from "../routes/deals.js";

const NOW = new Date("2026-09-30T12:00:00Z");
const weeksAgo = (n) => new Date(NOW.getTime() - n * 7 * 24 * 60 * 60 * 1000);

describe("package sizes and comparable prices", () => {
  it("reads weights, volumes, multipacks and ranges", () => {
    expect(packageSize("Butter, 454 g")).toEqual({ grams: 454 });
    expect(packageSize("Milk 2%, 4 L")).toEqual({ ml: 4000 });
    expect(packageSize("Coca-Cola, 12 × 355 mL")).toEqual({ ml: 4260 });
    expect(packageSize("Superfries, 650–750 g")).toEqual({ grams: 700, range: true });
    // Two packs of 175 g, not a range from 2 to 175 g (it read as $41/lb).
    expect(packageSize("the deli-shop smoked ham, 2–175 g")).toEqual({ grams: 350 });
    expect(packageSize("Yogurt, 2-650 g")).toEqual({ grams: 1300 });
    expect(packageSize("Cheese, 12-24 slices 400 g")).toEqual({ grams: 400 });
    expect(packageSize("Seedless navel oranges (3 lb)").grams).toBeCloseTo(1360.8, 0);
    expect(packageSize("Lemons")).toBeNull();
  });

  it("turns a pack price into per lb or per L", () => {
    expect(comparablePrice({ item: "Butter, 454 g", unitPrice: 4.99, unitBasis: "each" })).toEqual({ price: 1.1, basis: "100g" });
    expect(comparablePrice({ item: "Milk, 4 L", unitPrice: 6.29, unitBasis: "each" })).toEqual({ price: 0.16, basis: "100mL" });
    expect(comparablePrice({ item: "Chicken breasts, 908 g", unitPrice: 8.99, unitBasis: "each" })).toEqual({ price: 4.49, basis: "lb" });
    expect(comparablePrice({ item: "Potatoes, 10 lb bag", unitPrice: 3.99, unitBasis: "each" })).toEqual({ price: 0.4, basis: "lb" });
    // No single size, or a choice of products: by the pack.
    expect(comparablePrice({ item: "McCain potatoes, 550-800 g", unitPrice: 2.99, unitBasis: "each" })).toEqual({ price: 2.99, basis: "each" });
    expect(comparablePrice({ item: "Ketchup or mayonnaise, 750 mL", unitPrice: 3.99, unitBasis: "each" })).toEqual({ price: 3.99, basis: "each" });
    expect(comparablePrice({ item: "Chicken thighs", unitPrice: 3.49, unitBasis: "lb" })).toEqual({ price: 3.49, basis: "lb" });
    expect(comparablePrice({ item: "Cucumbers", unitPrice: 1, unitBasis: "each" })).toEqual({ price: 1, basis: "each" });
  });

  it("prices pieces of one food by the box, not per piece", () => {
    expect(comparablePrice({ item: "LANIÈRES DE POULET 8 MORCEAUX | CHICKEN TENDERS 8 PIECES", unitPrice: 9, unitBasis: "each" })).toEqual({ price: 9, basis: "each" });
    expect(comparablePrice({ item: "LANIÈRES DE POULET 8 PIÈCES | CHICKEN TENDERS 8 PIECE", unitPrice: 9, unitBasis: "each" })).toEqual({ price: 9, basis: "each" });
    expect(comparablePrice({ item: "POULET FRIT PC | FRIED CHICKEN, 9 MORCEAUX/PIECES", unitPrice: 12, unitBasis: "each" })).toEqual({ price: 12, basis: "each" });
  });

  it("prices a counted bag per item, but not a carton of eggs", () => {
    expect(comparablePrice({ item: "SAC D'AVOCATS DÉLICES DU MARCHÉ, 5 UN. | FARMER'S MARKET™ AVOCADO BAG", unitPrice: 4.5, unitBasis: "each" })).toEqual({ price: 0.9, basis: "each" });
    expect(comparablePrice({ item: "mini concombres | mini cucumbers, 6 un. bag", unitPrice: 2.99, unitBasis: "each" })).toEqual({ price: 0.5, basis: "each" });
    expect(comparablePrice({ item: "GROS ŒUFS BLANCS SANS NOM®, 12 UN.", unitPrice: 3.99, unitBasis: "each" })).toEqual({ price: 3.99, basis: "each" });
  });

  it("names a product without brand, size or plurals", () => {
    expect(productWords("PC Black Label Salmon Fillets, 400 g")).toEqual(["fillet", "salmon"]);
    expect(productWords("Seedless Navel Oranges (3 lb)")).toEqual(["navel", "orange", "seedless"]);
  });
});

describe("price comparisons from day one", () => {
  const deal = { id: "d", store: "Metro", item: "PC salmon fillets, 454 g", matchName: "salmon fillets", unitPrice: 7.99, unitBasis: "each" };

  it("uses the same product at other stores when this store has no history", () => {
    const history = [
      { store: "Maxi", matchName: "Atlantic salmon fillets", item: "x", unitPrice: 11.99, unitBasis: "lb", createdAt: weeksAgo(6) },
      { store: "IGA", matchName: "salmon fillets", item: "x", unitPrice: 9.99, unitBasis: "lb", createdAt: weeksAgo(2) },
      { ...deal, createdAt: NOW },
    ];
    const [out] = withPriceHistory([deal], history, NOW);
    expect(out).toMatchObject({ isNew: false, rangeSource: "stores", comparePrice: 7.98, compareBasis: "lb", sixMonthLow: 7.98, sixMonthHigh: 9.99 });
  });

  it("falls back to Statistics Canada's last six months for Quebec", () => {
    const steak = { id: "s", store: "Metro", item: "Beef striploin steak", matchName: "beef striploin steak", unitPrice: 9.99, unitBasis: "lb" };
    const baselines = [
      {
        product: "Beef striploin cuts, per kilogram",
        item: "beef striploin cuts",
        unitBasis: "lb",
        price: 14.5,
        month: "2026-08",
        history: ["2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08"].map((month, i) => ({ month, price: 13 + i * 0.3 })),
      },
      { product: "Ground beef, per kilogram", item: "ground beef", unitBasis: "lb", price: 7, month: "2026-08", history: [{ month: "2026-07", price: 7 }, { month: "2026-08", price: 7.2 }] },
    ];
    const [out] = withPriceHistory([steak], [steak], NOW, baselines);
    // "Beef striploin cuts" stands for any striploin cut, steaks included.
    expect(out).toMatchObject({ isNew: false, rangeSource: "quebec", rangeProduct: "Beef striploin cuts, per kilogram", sixMonthLow: 13, sixMonthHigh: 14.5 });
    expect(out.history).toHaveLength(6);
  });

  it("never borrows another product's prices", () => {
    const rows = (matchName, price, weeks) => weeks.map((w) => ({ store: "Maxi", matchName, item: matchName, unitPrice: price, unitBasis: "lb", createdAt: weeksAgo(w) }));
    const history = [...rows("chicken", 3.49, [2, 5]), ...rows("chicken breasts", 6.99, [3, 6]), ...rows("salmon", 9.99, [2, 4])];
    const pie = { id: "p", store: "Metro", item: "PÂTÉ AU POULET", matchName: "chicken pie", unitPrice: 5.99, unitBasis: "lb" };
    const breasts = { id: "b", store: "Metro", item: "x", matchName: "boneless chicken breasts", unitPrice: 4.99, unitBasis: "lb" };
    const fillets = { id: "f", store: "Metro", item: "x", matchName: "salmon fillets", unitPrice: 8.99, unitBasis: "lb" };
    const [p, b, f] = withPriceHistory([pie, breasts, fillets], history, NOW);
    expect(p.isNew).toBe(true);
    expect(b).toMatchObject({ rangeSource: "stores", sixMonthHigh: 6.99 });
    expect(f.isNew).toBe(true);
  });

  it("stays new when nothing compares", () => {
    const odd = { id: "o", store: "Metro", item: "Dragon fruit", matchName: "dragon fruit", unitPrice: 3, unitBasis: "each" };
    const [out] = withPriceHistory([odd], [odd], NOW, []);
    expect(out.isNew).toBe(true);
    expect(out.rangeSource).toBeUndefined();
  });
});

describe("bag vs loose", () => {
  it("prices a sized bag per lb, so it lines up with a per-lb price", () => {
    expect(comparablePrice({ item: "McIntosh Apples, 3 lb bag", unitPrice: 5.99, unitBasis: "each" })).toEqual({ price: 2.0, basis: "lb" });
    expect(comparablePrice({ item: "McIntosh Apples", unitPrice: 0.99, unitBasis: "lb" })).toEqual({ price: 0.99, basis: "lb" });
    // Without a size, a bag can't be compared with a per-lb price at all.
    expect(comparablePrice({ item: "McIntosh Apples, bag", unitPrice: 5.99, unitBasis: "each" })).toEqual({ price: 5.99, basis: "each" });
  });
});

describe("a frozen product's history", () => {
  it("never borrows fresh potatoes' weeks", () => {
    const fries = { id: "f", store: "Super C", item: "McCain Superfries, 750 g", matchName: "mccain potatoes", unitPrice: 2.99, unitBasis: "each" };
    const history = [
      { store: "Super C", item: "white potatoes, 750 g", matchName: "potatoes", unitPrice: 0.5, unitBasis: "each", createdAt: weeksAgo(3) },
      { store: "Super C", item: "white potatoes, 750 g", matchName: "potatoes", unitPrice: 0.5, unitBasis: "each", createdAt: weeksAgo(2) },
    ];
    const [out] = withPriceHistory([fries], history, NOW);
    expect(out.isNew).toBe(true);
  });
});

describe("ready-made boxes and garbled sizes (Matt, Dec 16 2026)", () => {
  const mikes = { item: "PIZZA MIKES | MIKES FROZEN PIZZA, 7/840 g", unitPrice: 5.99, unitBasis: "each" };
  it("reads \"7/840 g\" as an unknown size, never seven 840 g pizzas", () => {
    expect(packageSize(mikes.item)).toBe(null);
    expect(packageSize("YOGOURT, 16/100 g")).toEqual({ grams: 1600 });
    expect(packageSize("COKE, 12/355 ml")).toEqual({ ml: 4260 });
    expect(packageSize("Bacon, 2-175 g")).toEqual({ grams: 350 });
  });
  it("prices a frozen pizza, a pâté or a frozen meal by the box", () => {
    expect(comparablePrice(mikes)).toEqual({ price: 5.99, basis: "each" });
    expect(comparablePrice({ item: "Delissio rising crust pizza, 800 g", unitPrice: 7.99, unitBasis: "each" })).toEqual({ price: 7.99, basis: "each" });
    expect(comparablePrice({ item: "PÂTÉ AU POULET | CHICKEN POT PIE, 800 g", unitPrice: 6.99, unitBasis: "each" }).basis).toBe("each");
    expect(comparablePrice({ item: "MIKES FROZEN MEAL, 1 kg", unitPrice: 13.99, unitBasis: "each" }).basis).toBe("each");
  });
  it("still prices what goes into one per 100 g", () => {
    expect(comparablePrice({ item: "Pizza sauce, 400 ml", unitPrice: 2, unitBasis: "each" }).basis).toBe("100mL");
    expect(comparablePrice({ item: "Lasagna noodles, 500 g", unitPrice: 2, unitBasis: "each" }).basis).toBe("100g");
    expect(comparablePrice({ item: "FROMAGE À PIZZA | PIZZA CHEESE, 320 g", unitPrice: 5, unitBasis: "each" }).basis).toBe("100g");
  });
});
