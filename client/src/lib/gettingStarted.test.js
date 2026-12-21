import { describe, it, expect } from "vitest";
import { gettingStartedDone, allDone, ownRecipeCount } from "./gettingStarted.js";

describe("Getting started steps", () => {
  it("nothing is done on an empty account", () => {
    expect(gettingStartedDone({})).toEqual({ food: false, recipes: false, plan: false, grocery: false });
  });

  it("examples and placeholders never tick a step", () => {
    const done = gettingStartedDone({
      pantryInventory: [{ isExample: true }],
      recipes: [{ isExample: true }, { isExample: true }, { isExample: true }, { isPlaceholder: true }],
      plannerEntries: [{ isExample: true }, { recipe: { isExample: true } }],
    });
    expect(done).toEqual({ food: false, recipes: false, plan: false, grocery: false });
  });

  it("ticks each step from the person's own things", () => {
    const done = gettingStartedDone({
      pantryInventory: [{ name: "Eggs" }],
      recipes: [{}, {}, {}],
      plannerEntries: [{ recipe: { title: "Soup" } }],
      groceryOpened: true,
    });
    expect(allDone(done)).toBe(true);
  });

  it("needs three of the person's own recipes", () => {
    expect(ownRecipeCount([{}, {}, { isExample: true }])).toBe(2);
    expect(gettingStartedDone({ recipes: [{}, {}] }).recipes).toBe(false);
  });
});
