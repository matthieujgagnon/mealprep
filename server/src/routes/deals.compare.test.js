import { describe, expect, it } from "vitest";
import { latestPerStore } from "./deals.js";

const row = (id, store, matchName, unitPrice, createdAt, extra = {}) => ({
  id,
  store,
  item: matchName,
  matchName,
  price: `$${unitPrice}`,
  unitPrice,
  unitBasis: "lb",
  imageUrl: null,
  createdAt: new Date(createdAt),
  ...extra,
});

describe("latestPerStore", () => {
  it("keeps each store's newest price for a product (rows come newest first)", () => {
    const out = latestPerStore([
      row(3, "Maxi", "chicken breast", 3.99, "2026-11-20"),
      row(2, "Maxi", "Chicken Breast", 4.99, "2026-10-01"),
      row(1, "IGA", "chicken breast", 5.49, "2026-11-01"),
    ]);
    expect(out.map((d) => [d.id, d.store, d.unitPrice, d.seenOn])).toEqual([
      [3, "Maxi", 3.99, "2026-11-20"],
      [1, "IGA", 5.49, "2026-11-01"],
    ]);
  });

  it("tells products apart by name when there is no match name", () => {
    const out = latestPerStore([
      row(2, "Metro", null, 2.5, "2026-11-10", { item: "Milk 2%", unitBasis: "L" }),
      row(1, "Metro", null, 3.0, "2026-11-05", { item: "Butter" }),
    ]);
    expect(out.map((d) => d.id)).toEqual([2, 1]);
    expect(out[0]).toMatchObject({ unitBasis: "L", imageUrl: null });
  });
});
