import { describe, expect, it } from "vitest";
import { en } from "../../../client/src/i18n/en.js";
import { CANADIAN_FOODS } from "./canadaStorage.js";
import { CATEGORIES, findBestMatch, storageTimes, suggestCategory, suggestExpiration, suggestLocation } from "./foodkeeper.js";
import { builtInIngredientRows } from "./ingredientNames.js";

const matchName = (q) => findBestMatch(q)?.name;

describe("findBestMatch", () => {
  it("maps fresh produce to the fresh entry, not a derived product", () => {
    expect(matchName("lemon")).toMatch(/^Citrus fruit/);
    expect(matchName("lemons")).toMatch(/^Citrus fruit/);
    expect(matchName("lime")).toMatch(/^Citrus fruit/);
    expect(matchName("orange")).toMatch(/^Citrus fruit/);
    expect(matchName("onion")).toMatch(/^Onions/);
    expect(matchName("apple")).toBe("Apples");
    expect(matchName("avocado")).toBe("Avocados");
    expect(matchName("mushrooms")).toBe("Mushrooms");
    expect(matchName("potatoes")).toBe("Potatoes");
  });

  it("still finds the derived product when it's what was named", () => {
    expect(matchName("lemon juice")).toBe("Lemon juice");
    expect(matchName("dried mushrooms")).toBe("Mushrooms (dried)");
    expect(matchName("onion powder")).toMatch(/^Onion powder/);
  });

  it("keeps multi-word cuts on the plain product", () => {
    expect(matchName("chicken breast")).toMatch(/^Chicken parts/);
    expect(matchName("chicken thigh")).toMatch(/^Chicken parts/);
    expect(matchName("greek yogurt")).toBe("Yogurt");
    expect(matchName("ground beef")).toBe("Beef (ground)");
  });
});

describe("suggestLocation", () => {
  it("files items where they're kept", () => {
    expect(suggestLocation("rice")).toBe("pantry");
    expect(suggestLocation("canned tomatoes")).toBe("pantry");
    expect(suggestLocation("frozen peas")).toBe("freezer");
    expect(suggestLocation("chicken thighs")).toBe("fridge");
    expect(suggestLocation("lemons")).toBe("fridge");
    expect(suggestLocation("something unknown")).toBe("fridge");
  });
});

describe("everyday names", () => {
  it("matches entries whose only keyword is a phrase", () => {
    expect(matchName("cream cheese")).toBe("Cream cheese");
    expect(matchName("chicken stock")).toMatch(/^Chicken broth/);
  });

  it("maps common names the USDA data files differently", () => {
    expect(matchName("feta")).toMatch(/^Cheese \(soft/);
    expect(matchName("mango")).toMatch(/^Papaya, mango/);
    expect(matchName("sugar")).toBeUndefined();
    expect(suggestLocation("sugar")).toBe("pantry");
    // Vol-au-vent shells are not eggs in the shell: no USDA product, kept in the pantry.
    for (const name of ["Vol-au-vent shells", "vol-au-vent", "Coquilles à vol-au-vent"]) {
      expect(matchName(name)).toBeUndefined();
      expect(suggestLocation(name)).toBe("pantry");
    }
  });

  it("uses the food's own freezer guidance for frozen items", () => {
    expect(matchName("frozen peas")).toMatch(/^Beans and peas/);
    expect(matchName("frozen shrimp")).toMatch(/^Shrimp/);
    expect(suggestLocation("frozen peas")).toBe("freezer");
  });
});

describe("storage times", () => {
  const days = (name, place) => storageTimes(name).days[place];
  const last = (name, place) => days(name, place)?.max ?? null;

  it("uses the Canadian lists first", () => {
    expect(days("avocado", "fridge")).toEqual({ min: 2, max: 5 });
    expect(days("avocado", "freezer")).toEqual({ min: 360, max: 360 });
    expect(days("chicken breast", "fridge")).toEqual({ min: 2, max: 3 });
    expect(days("ground beef", "freezer")).toEqual({ min: 60, max: 90 });
    // Health Canada says 5 to 7 days, the produce guide 5: the shorter one.
    expect(last("green beans", "fridge")).toBe(5);
  });

  it("uses the USDA only for what they don't cover, and never in the pantry", () => {
    expect(last("tofu", "fridge")).toBe(7);
    expect(last("rice", "pantry")).toBeNull();
    expect(last("black pepper", "pantry")).toBeNull();
  });

  it("reads French through the names table: the same times as in English", () => {
    for (const [fr, en] of [["Avocats Hass", "avocado"], ["poitrines de poulet désossées", "chicken breast"], ["crème sure", "sour cream"], ["yogourt aux fraises", "strawberry yogurt"], ["tomates cerises", "cherry tomatoes"], ["bœuf haché", "ground beef"]]) {
      expect(storageTimes(fr), fr).toEqual(storageTimes(en));
      expect(suggestLocation(fr), fr).toBe(suggestLocation(en));
      expect(suggestCategory(fr), fr).toBe(suggestCategory(en));
    }
  });

  // Every food of the names table, in both languages. « raisin » is another food in English and
  // « thé » is left out of the French reading (it is "the").
  it("gives every ingredient of the names table one answer in both languages", () => {
    const differ = builtInIngredientRows()
      .filter((row) => JSON.stringify(storageTimes(row.en.one[0])) !== JSON.stringify(storageTimes(row.fr.one[0])))
      .map((row) => row.key);
    expect(differ).toEqual(["grape"]);
  });

  it("never takes another food's date", () => {
    expect(last("Pack breakfast sausage", "fridge")).toBe(2); // was dry pepperoni
    expect(last("White Shallots", "pantry")).toBe(28); // was white flour
    expect(last("ground ginger", "fridge")).toBeNull(); // was ground beef
    expect(last("fish sauce", "fridge")).toBeNull();
    expect(last("salade de chou", "fridge")).toBeNull();
    expect(last("jus de canneberge", "fridge")).toBeNull();
    expect(last("tomates en dés", "pantry")).toBeNull();
    expect(last("sweet potato", "pantry")).toBe(14);
    expect(last("coconut milk", "fridge")).toBeNull();
  });

  it("leaves dairy to its package, and says when a place is a bad one", () => {
    expect(storageTimes("lait 2 %")).toMatchObject({ days: { fridge: null }, tips: { fridge: "package" } });
    expect(storageTimes("potatoes")).toMatchObject({ days: { fridge: null }, tips: { fridge: "notFridge" } });
    expect(storageTimes("lettuce").tips.freezer).toBe("notFreezer");
    expect(storageTimes("avocado").tips).toEqual({ pantry: null, fridge: "ripeFirst", freezer: "peelFirst" });
  });

  it("suggests the last day of the range", () => {
    expect(suggestExpiration("avocado", "fridge", "2026-12-21T12:00:00Z").toISOString()).toBe("2026-12-26T12:00:00.000Z");
    expect(suggestExpiration("milk", "fridge", new Date())).toBeNull();
  });

  it("has a clean list: known tips, categories and days", () => {
    const tips = Object.keys(en.storageTip);
    for (const food of CANADIAN_FOODS) {
      expect(CATEGORIES).toContain(food.category);
      for (const place of ["pantry", "fridge", "freezer"]) {
        const said = food[place];
        if (Array.isArray(said)) expect(said[0], food.names[0]).toBeLessThanOrEqual(said[1]);
        else expect([undefined, null, "package", "no"], food.names[0]).toContain(said);
      }
      for (const tip of Object.values(food.tips || {})) expect(tips).toContain(tip);
    }
    const names = CANADIAN_FOODS.flatMap((food) => food.names);
    expect(new Set(names).size).toBe(names.length);
  });
});
