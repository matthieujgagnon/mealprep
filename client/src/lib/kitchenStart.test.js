import { describe, expect, it } from "vitest";
import { KITCHEN_FIRST, KITCHEN_FOODS, KITCHEN_PLACES } from "./kitchenStart.js";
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
