import { describe, expect, it } from "vitest";
import { cookFromDeals, recipesUsingDeal, weekFromDeals } from "./cookFromDeals.js";

const deal = (id, item, store, unitPrice, regularPrice, extra = {}) => ({
  id,
  item,
  matchName: item.toLowerCase(),
  store,
  price: `$${unitPrice}`,
  unitPrice,
  unitBasis: "each",
  regularPrice,
  ...extra,
});
const recipe = (id, title, names, slots = ["dinner"]) => ({
  id,
  title,
  mealSlots: slots,
  ingredients: names.map((name, i) => ({ id: `${id}-${i}`, name })),
});
const kitchen = (...names) => ({ inventory: names.map((name, i) => ({ id: `i${i}`, name, location: "pantry" })) });

const cabbage = deal(1, "Cabbage", "Super C", 0.59, 0.99, { plateKind: "veg" });
const shrimp = deal(2, "Shrimp", "Super C", 22.99, 29.99, { plateKind: "protein" });
const pork = deal(3, "Ground pork", "Metro", 2.99, 3.99, { plateKind: "protein" });
const flour = deal(4, "Flour", "Maxi", 3, 6);
const deals = [cabbage, shrimp, pork, flour];

const chowMein = recipe("a", "Shrimp Chow Mein", ["Shrimp", "Cabbage", "Soy sauce"]);
const eggRoll = recipe("b", "Egg Roll Soup", ["Ground pork", "Cabbage", "Ginger", "Chicken stock"]);
const cake = recipe("c", "Cake", ["Flour", "Sugar"], ["dessert"]);
const toast = recipe("d", "Toast", ["Bread"], ["breakfast"]);

describe("cookFromDeals", () => {
  it("keeps the meals with something on sale to buy, most sale lines first", () => {
    const { recipes } = cookFromDeals([eggRoll, chowMein, cake, toast], deals, kitchen());
    expect(recipes.map((r) => r.recipe.title)).toEqual(["Shrimp Chow Mein", "Egg Roll Soup"]);
    expect(recipes[0].sales.map((s) => s.deal.id)).toEqual([2, 1]);
    expect(recipes[0].stores).toEqual(["Super C"]);
    expect(recipes[1].stores).toEqual(["Metro", "Super C"]);
  });

  it("leaves out a sale on something already in Inventory", () => {
    const { recipes } = cookFromDeals([chowMein], deals, kitchen("cabbage"));
    expect(recipes[0].sales.map((s) => s.deal.id)).toEqual([2]);
  });

  it("puts proteins first among the deals, then the ones more recipes use", () => {
    const { deals: rows } = cookFromDeals([eggRoll, chowMein], deals, kitchen());
    expect(rows.map((r) => r.deal.id)).toEqual([3, 2, 1]); // both proteins in one recipe each: ground pork saves 25%, shrimp 23%
    expect(rows.find((r) => r.deal.id === 1).recipeIds).toEqual(["b", "a"]);
  });

  it("never offers a dessert, a plate or a placeholder", () => {
    const plate = { ...recipe("e", "Plate", ["Shrimp"]), isPlate: true };
    const ph = { ...recipe("f", "Soon", ["Shrimp"]), isPlaceholder: true };
    expect(cookFromDeals([cake, plate, ph], deals, kitchen()).recipes).toEqual([]);
  });

  it("filters by one deal and adds up the planned week", () => {
    const { recipes } = cookFromDeals([eggRoll, chowMein], deals, kitchen(), { plannedIds: new Set(["a", "b"]) });
    expect(recipesUsingDeal(recipes, 3).map((r) => r.recipe.id)).toEqual(["b"]);
    expect(recipesUsingDeal(recipes, null)).toHaveLength(2);
    const week = weekFromDeals(recipes);
    expect(week.planned).toHaveLength(2);
    expect(week.saleCount).toBe(3);
  });
});

describe("what the deals save", () => {
  it("adds up each meal's sale items against their regular price, and the week counts a shared deal once", () => {
    const { recipes, deals: rows } = cookFromDeals([eggRoll, chowMein], deals, kitchen(), { plannedIds: new Set(["a", "b"]) });
    expect(rows.find((r) => r.deal.id === 2).saves).toBe(7); // shrimp 29.99 -> 22.99
    expect(recipes.find((r) => r.recipe.id === "a").saves).toBe(7.4); // shrimp 7.00 + cabbage 0.40
    expect(recipes.find((r) => r.recipe.id === "b").saves).toBe(1.4); // pork 1.00 + cabbage 0.40
    expect(weekFromDeals(recipes).saves).toBe(8.4); // cabbage once
  });

  it("claims nothing for a deal that is only under Quebec's average", () => {
    const noReg = deal(9, "Shrimp", "Super C", 22.99, null, { plateKind: "protein", baseline: { pct: -20 } }); // only under Quebec's average: worth a look, but no money saved
    const { recipes } = cookFromDeals([chowMein], [noReg], kitchen());
    expect(recipes[0].saves).toBe(0);
  });
});
