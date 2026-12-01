import { describe, expect, it } from "vitest";
import { MAX_DEALS, PLATE_KINDS, USUAL_FOODS, isPlate, makerTiles, plateParts, plateReady, plateTitle, saleMark } from "./mealMaker.js";
import { isKnownIngredient } from "./ingredientDisplay.js";

const deal = (id, item, plateKind, unitPrice, regularPrice, extra = {}) => ({
  id, store: "Maxi", item, matchName: item.toLowerCase(), price: `$${unitPrice}`, unitPrice, regularPrice, unitBasis: "each", aisle: "meat", plateKind, ...extra,
});
const item = (name) => ({ id: name, name, expiresAt: null });

describe("the usual foods", () => {
  it("are all names the ingredient table knows, so they show in French too, each once", () => {
    for (const kind of PLATE_KINDS) {
      expect(USUAL_FOODS[kind].filter((n) => !isKnownIngredient(n))).toEqual([]);
      expect(new Set(USUAL_FOODS[kind]).size).toBe(USUAL_FOODS[kind].length);
    }
  });
});

describe("makerTiles", () => {
  it("puts what you have first, then deals (biggest saving first), then the usual foods", () => {
    const deals = [
      deal(1, "Chicken thighs", "protein", 3, 4),
      deal(2, "Pork tenderloin", "protein", 5, 10),
      deal(3, "Broccoli", "veg", 1, 3),
    ];
    const tiles = makerTiles("protein", { deals, kitchen: { inventory: [item("ground beef")] }, lang: "en" });
    expect(tiles[0]).toMatchObject({ name: "ground beef", have: true });
    expect(tiles[1].saving.pct).toBeCloseTo(0.5);
    expect(tiles[2]).toMatchObject({ name: "chicken thighs", have: false });
    expect(tiles[2].saving.pct).toBeCloseTo(0.25);
    expect(tiles[3]).toMatchObject({ name: "chicken breasts", saving: null, have: false });
    // A usual food on sale is shown once, and a vegetable deal is not a protein.
    expect(tiles.filter((t) => /chicken thigh/i.test(t.name))).toHaveLength(1);
    expect(tiles.some((t) => /broccoli/i.test(t.name))).toBe(false);
  });

  it("shows at most a few deals per row", () => {
    const deals = Array.from({ length: 12 }, (_, i) => deal(i, `Veg${i}`, "veg", 1, 2 + i, { aisle: "produce" }));
    const tiles = makerTiles("veg", { deals, lang: "en" });
    expect(tiles.filter((t) => t.saving)).toHaveLength(MAX_DEALS);
  });

  it("shows the usual foods in French on a French screen", () => {
    const [first] = makerTiles("starch", { lang: "fr" });
    expect(first.name).toBe("rice");
    expect(first.label).toBe("Riz");
  });
});

describe("the plate", () => {
  const picks = { protein: { name: "chicken thighs" }, starch: { name: "rice" }, veg: [{ name: "broccoli" }, { name: "carrots" }] };

  it("is ready with a protein, a starch and at least one vegetable", () => {
    expect(plateReady(picks)).toBe(true);
    expect(plateReady({ ...picks, veg: [] })).toBe(false);
    expect(plateReady({ ...picks, starch: null })).toBe(false);
  });

  it("is sent as protein, starch, then the vegetables", () => {
    expect(plateParts(picks)).toEqual([
      { name: "chicken thighs", kind: "protein" },
      { name: "rice", kind: "starch" },
      { name: "broccoli", kind: "veg" },
      { name: "carrots", kind: "veg" },
    ]);
  });

  it("is named in the language shown", () => {
    expect(plateTitle(plateParts(picks), "en")).toBe("Chicken thighs, rice, broccoli and carrots");
    expect(plateTitle(plateParts(picks), "fr")).toBe("Hauts de cuisse de poulet, riz, brocoli et carottes");
  });

  it("is told apart from a recipe", () => {
    expect(isPlate({ isPlate: true })).toBe(true);
    expect(isPlate({})).toBe(false);
  });
});

describe("saleMark", () => {
  it("writes the saving the way each language does", () => {
    expect(saleMark({ pct: 0.254 }, "en")).toBe("-25%");
    expect(saleMark({ pct: 0.254 }, "fr")).toBe("-25 %");
    expect(saleMark({ pct: null, why: "$3.00 off" }, "en")).toBe("$3.00 off");
    expect(saleMark(null)).toBe(null);
  });
});
