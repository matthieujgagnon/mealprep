import { describe, expect, it } from "vitest";
import { compareStores, compareStoresList, itemCost, neededAmount, unitPriceOf } from "./storeCompare.js";

const chicken = { key: "chicken", name: "chicken breast", parts: [{ quantity: 500, unit: "g" }] };
const milk = { key: "milk", name: "milk", parts: [{ quantity: 2, unit: "l" }] };
const eggs = { key: "eggs", name: "eggs", parts: [{ quantity: 12, unit: null }] };

describe("store compare", () => {
  it("counts the weight or volume the list needs", () => {
    expect(neededAmount([{ quantity: 500, unit: "g" }], "lb")).toBeCloseTo(1.1023, 3);
    expect(neededAmount([{ quantity: 2, unit: "l" }], "L")).toBe(2);
    expect(neededAmount([{ quantity: 2, unit: null }], "lb")).toBe(null);
    expect(neededAmount([{ quantity: 2, unit: "g" }], "each")).toBe(null);
  });

  it("prices an item the way a shopper pays", () => {
    expect(itemCost({ unitPrice: 4.49, unitBasis: "lb" }, chicken.parts).cost).toBe(4.95);
    expect(itemCost({ unitPrice: 3.99, unitBasis: "each" }, chicken.parts).cost).toBe(3.99);
    const guess = itemCost({ unitPrice: 4.49, unitBasis: "lb" }, eggs.parts);
    expect(guess).toMatchObject({ cost: 4.49, amount: 1, assumed: true });
  });

  it("shows unit prices per 100 g, per L or each", () => {
    expect(unitPriceOf({ unitPrice: 4.49, unitBasis: "lb" })).toEqual({ value: 0.99, per: "100g" });
    expect(unitPriceOf({ unitPrice: 2.5, unitBasis: "L" })).toEqual({ value: 2.5, per: "L" });
    expect(unitPriceOf({ unitPrice: 3.99, unitBasis: "each" })).toEqual({ value: 3.99, per: "each" });
  });

  it("takes this week's sale first, then the last price seen, then Quebec's average", () => {
    const deals = [
      { id: 1, store: "Maxi", item: "Chicken breast", unitPrice: 3.99, unitBasis: "lb" },
      { id: 2, store: "IGA", item: "Eggs", unitPrice: 4.29, unitBasis: "each" },
    ];
    const lastSeen = [{ id: 3, store: "IGA", item: "Chicken breast", unitPrice: 5.49, unitBasis: "lb", seenOn: "2026-11-01" }];
    const quebec = [{ product: "milk", item: "Milk", price: 2.6, unitBasis: "L" }];
    const { stores, lows, best } = compareStores([chicken, milk, eggs], { deals, lastSeen, quebec });
    const maxi = stores.find((s) => s.store === "Maxi");
    const iga = stores.find((s) => s.store === "IGA");
    expect(maxi.rows.map((r) => r.kind)).toEqual(["sale", "est", null]);
    expect(iga.rows.map((r) => r.kind)).toEqual(["last", "est", "sale"]);
    expect(iga.priced).toBe(3);
    expect(maxi.priced).toBe(2);
    expect(stores[0].store).toBe("IGA");
    expect(best).toBe("IGA");
    expect(lows.get("chicken")).toBe(4.4);
  });

  it("compares this week's stores, else every store seen before", () => {
    expect(compareStoresList([{ store: "A" }, { store: "B" }, { store: "A" }], [{ store: "C" }])).toEqual(["A", "B"]);
    expect(compareStoresList([], [{ store: "C" }])).toEqual(["C"]);
  });

  it("names no best store when nothing is priced", () => {
    expect(compareStores([eggs], { deals: [{ store: "A", item: "Bread", unitPrice: 2, unitBasis: "each" }] }).best).toBe(null);
  });
});
