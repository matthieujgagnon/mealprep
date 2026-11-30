import { describe, expect, it } from "vitest";
import { FRESH_BANDS, KITCHEN_FIRST, KITCHEN_FOODS, KITCHEN_PLACES, bandOf, daysToSave, nextBand, startBand } from "./kitchenStart.js";
import { ingredientName, isKnownIngredient } from "./ingredientDisplay.js";

describe("the foods of Fill my kitchen", () => {
  it("are all names the ingredient table knows, so they show in French too", () => {
    const unknown = KITCHEN_PLACES.flatMap((place) => KITCHEN_FOODS[place]).filter((name) => !isKnownIngredient(name));
    expect(unknown).toEqual([]);
    expect(ingredientName("eggs", "fr")).not.toBe("eggs");
  });

  it("have no food twice in one place, and at least a first screenful each", () => {
    for (const place of KITCHEN_PLACES) {
      expect(new Set(KITCHEN_FOODS[place]).size).toBe(KITCHEN_FOODS[place].length);
      expect(KITCHEN_FOODS[place].length).toBeGreaterThanOrEqual(KITCHEN_FIRST);
    }
  });
});

describe("the freshness bands", () => {
  it("sort a use-by into Eat first (3 days), This week (7) or Keeps", () => {
    expect([1, 3, 4, 7, 8, 200, null].map(bandOf)).toEqual(["first", "first", "week", "week", "keeps", "keeps", "keeps"]);
  });

  it("go round on a tap", () => {
    expect(FRESH_BANDS.map((b) => nextBand(b.id))).toEqual(["week", "keeps", "first"]);
  });

  it("start a food where its guess puts it; with no guess a fridge food is for this week and the rest keeps", () => {
    expect([startBand(1.5, "fridge"), startBand(6, "fridge"), startBand(28, "fridge")]).toEqual(["first", "week", "keeps"]);
    expect([startBand(null, "fridge"), startBand(null, "pantry"), startBand(null, "freezer")]).toEqual(["week", "keeps", "keeps"]);
    expect(daysToSave({ band: "week", guessDays: null, fallback: 14 })).toBe(6);
  });

  it("save the app's guess for a food left in its band, and the band's own days for a moved one", () => {
    expect(daysToSave({ band: "week", guessDays: 5, fallback: 14 })).toBe(5);
    expect(daysToSave({ band: "first", guessDays: 21, fallback: 14 })).toBe(2);
    expect(daysToSave({ band: "week", guessDays: 2, fallback: 14 })).toBe(6);
    // Moved to Keeps from a short guess: what its place keeps by default.
    expect(daysToSave({ band: "keeps", guessDays: 2, fallback: 14 })).toBe(14);
    expect(daysToSave({ band: "keeps", guessDays: null, fallback: 180 })).toBe(180);
  });
});
