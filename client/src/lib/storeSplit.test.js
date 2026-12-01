import { describe, expect, it } from "vitest";
import { splitStores } from "./storeCompare.js";

// The mockup's list: prices at IGA / Super C / Maxi.
const PRICES = {
  chicken: [8.99, 13.49, 12.99],
  shrimp: [7.99, 11.99, 10.99],
  lemons: [1.58, 1.38, 1.4],
  rice: [6.49, 4.99, 5.29],
  tomatoes: [1.99, 1.49, 1.29],
  yogurt: [6.49, 4.49, 5.49],
  broccoli: [2.99, 2.49, 2.29],
  butter: [6.99, 5.99, 5.79],
};
const STORES = ["IGA", "Super C", "Maxi"];
const items = Object.keys(PRICES).map((key) => ({ key, name: key }));

// What compareStores returns, built by hand: one row per item per store.
function compared(prices = PRICES, stores = STORES) {
  return {
    stores: stores.map((store, s) => ({
      store,
      rows: items.map((item) => ({ key: item.key, name: item.name, kind: "sale", cost: prices[item.key][s] ?? null })),
    })),
  };
}

describe("split the list across stores", () => {
  it("finds the cheapest store and the cheapest split, and leaves out a stop that saves too little", () => {
    const r = splitStores(items, compared());
    expect(r.single).toMatchObject({ store: "IGA", total: 43.51 });
    expect(r.single.others.map((o) => [o.store, o.total])).toEqual([
      ["Maxi", 45.53],
      ["Super C", 46.31],
    ]);
    expect(r.split.stores.map((s) => [s.store, s.total])).toEqual([
      ["IGA", 16.98],
      ["Super C", 20.83],
    ]);
    expect(r.split.total).toBe(37.81);
    expect(r.saving).toBe(5.7);
    expect(r.skipped).toEqual({ store: "Maxi", saving: 0.6 });
  });

  it("takes the 3rd stop when it saves enough", () => {
    const r = splitStores(items, compared(), { minSaving: 0.5 });
    expect(r.split.stores.map((s) => s.store)).toEqual(["IGA", "Super C", "Maxi"]);
    expect(r.split.total).toBe(37.21);
    expect(r.skipped).toBe(null);
  });

  it("no split when a 2nd stop doesn't save the minimum, or only one store is allowed", () => {
    expect(splitStores(items, compared(), { minSaving: 6 })).toMatchObject({ split: null, saving: 0, skipped: { store: "Super C", saving: 5.7 } });
    expect(splitStores(items, compared(), { maxStores: 1 })).toMatchObject({ split: null, skipped: null });
  });

  it("leaves out the stores you won't go to", () => {
    const r = splitStores(items, compared(), { skip: ["IGA"], minSaving: 0 });
    expect(r.chosen).toEqual(["Super C", "Maxi"]);
    expect(r.single.store).toBe("Maxi");
    expect(r.split.stores.map((s) => s.store)).toEqual(["Super C", "Maxi"]);
    expect(splitStores(items, compared(), { skip: STORES })).toBe(null);
  });

  it("counts only items some chosen store prices, and never calls a store that misses one the cheapest", () => {
    const prices = { ...PRICES, chicken: [null, 13.49, null], shrimp: [null, null, null] };
    const r = splitStores(items, compared(prices), { minSaving: 0 });
    // Only Super C has chicken, so it is the one store that has everything.
    expect(r.single.store).toBe("Super C");
    expect(r.split.priced).toBe(7);
  });
});
