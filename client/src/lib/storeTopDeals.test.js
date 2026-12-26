import { describe, expect, it } from "vitest";
import { buildIngredients } from "./flyerIngredients.js";
import { dealDiscount, storeTopDeals } from "./storeTopDeals.js";

let id = 0;
const deal = (store, item, unitPrice, regularPrice, extra = {}) => ({
  id: `d${++id}`, store, item, price: `$${unitPrice}`, unitPrice, unitBasis: "each", regularPrice, aisle: "pantry", validUntil: "2026-12-30", ...extra,
});
const top = (deals, stores = ["Maxi", "Metro"]) => storeTopDeals(buildIngredients(deals, { storeOrder: stores }), { stores, today: "2026-12-26" });

describe("dealDiscount", () => {
  it("measures against the printed regular price", () => {
    expect(dealDiscount(deal("Maxi", "Rice", 3, 6))).toEqual({ pct: 0.5, was: 6, basis: "regular" });
  });
  it("falls back on the store's usual price, never on Quebec's average", () => {
    expect(dealDiscount(deal("Maxi", "Rice", 3, null, { usualPrice: 4 }))).toMatchObject({ pct: 0.25, was: 4, basis: "usual" });
    expect(dealDiscount(deal("Maxi", "Rice", 3, null, { baseline: { pct: -40 } }))).toBeNull();
    expect(dealDiscount(deal("Maxi", "Rice", 3, null, { usualPrice: 4, rangeSource: "quebec" }))).toBeNull();
  });
  it("gives the old price in the unit the card shows", () => {
    const d = deal("Maxi", "Ham", 2, 4, { unitBasis: "100g", comparePrice: 9.07, compareBasis: "lb" });
    expect(dealDiscount(d).was).toBeCloseTo(18.14);
  });
  it("is null with no price, or nothing really off", () => {
    expect(dealDiscount(deal("Maxi", "Rice", null, 6))).toBeNull();
    expect(dealDiscount(deal("Maxi", "Rice", 5.9, 6))).toBeNull();
  });
});

describe("storeTopDeals", () => {
  const foods = ["Rice", "Bananas", "Broccoli", "Cheddar", "Eggs", "Salmon", "Butter"];
  it("keeps each store's five biggest, biggest first, in the stores' order", () => {
    const rows = top([...foods.map((f, i) => deal("Metro", f, 10 - i, 20)), deal("Maxi", "Rice", 5, 10)]);
    expect(rows.map((r) => r.store)).toEqual(["Maxi", "Metro"]);
    expect(rows[1].deals.map((d) => Math.round(d.pct * 100))).toEqual([80, 75, 70, 65, 60]);
    expect(rows[1].total).toBe(7);
    expect(rows[1].endsOn).toBe("2026-12-30");
  });
  it("shows one of each food, whatever its form", () => {
    const rows = top([
      deal("Maxi", "Potatoes", 1, 4, { label: { en: "Potatoes", fr: "Pommes de terre" } }),
      deal("Maxi", "Potatoes", 2, 4, { label: { en: "Potatoes", fr: "Pommes de terre", form: "frozen" } }),
      deal("Maxi", "Potatoes", 3, 4, { label: { en: "Potatoes", fr: "Pommes de terre" } }),
    ]);
    expect(rows[0].deals.map((d) => d.pct)).toEqual([0.75]);
  });
  it("leaves out drinks, household products, deals that are over and stores with no discount", () => {
    const rows = top([
      deal("Maxi", "Orange juice", 1, 9, { aisle: "drinks" }),
      deal("Maxi", "Dish soap", 1, 9, { aisle: "household" }),
      deal("Maxi", "Rice", 1, 9, { validUntil: "2026-12-25" }),
      deal("Maxi", "Eggs", 3, 4, { validUntil: null }),
      deal("Metro", "Bananas", 1, null),
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0].deals.map((d) => d.deal.item)).toEqual(["Eggs"]);
  });
});
