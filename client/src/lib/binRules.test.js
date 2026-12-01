import { describe, expect, it } from "vitest";
import { BINS, FOOD_RULES, PACK_RULES, binParts, withFix } from "./binRules.js";

const goes = (name, extra = {}, fixes) => binParts({ name, ...extra }, fixes).map((p) => `${p.key}>${p.to}`);

describe("What goes where: the rules table", () => {
  it("sends food to the compost and its packaging to recycling", () => {
    expect(goes("Yogurt")).toEqual(["food:dairy>compost", "pack:tub>recycling"]);
    expect(goes("Chicken breast")).toEqual(["food:meat>compost", "pack:tray>recycling"]);
    expect(goes("Eggs")).toEqual(["food:dairy>compost", "pack:eggCarton>recycling"]);
    expect(goes("Bread")).toEqual(["food:bakery>compost", "pack:bag>recycling"]);
    expect(goes("Canned tomatoes")).toEqual(["food:other>compost", "pack:can>recycling"]);
    expect(goes("Peanut butter")).toEqual(["food:other>compost", "pack:jar>recycling"]);
  });

  it("never puts a liquid in the compost, and sends a drink can or bottle back for the deposit", () => {
    expect(goes("Milk")).toEqual(["food:liquid>sink", "pack:carton>recycling"]);
    expect(goes("Chicken broth")).toEqual(["food:liquid>sink", "pack:carton>recycling"]);
    expect(goes("Sour cream")).toEqual(["food:dairy>compost", "pack:tub>recycling"]);
    expect(goes("Beer")).toEqual(["food:liquid>sink", "pack:deposit>deposit"]);
  });

  it("shows no packaging for loose produce, an unknown food or a meal", () => {
    expect(goes("Tomatoes", { category: "Produce" })).toEqual(["food:produce>compost"]);
    expect(goes("Zzz")).toEqual(["food:other>compost"]);
    expect(goes("Chicken soup", { isLeftover: true })).toEqual(["food:other>compost"]);
  });

  it("reads a French name through the names table, and falls back on the item's category", () => {
    expect(goes("Lait")).toEqual(["food:liquid>sink", "pack:carton>recycling"]);
    expect(goes("Poitrine de poulet")).toEqual(["food:meat>compost", "pack:tray>recycling"]);
    expect(goes("Bavette", { category: "Meat" })).toEqual(["food:meat>compost", "pack:tray>recycling"]);
  });

  it("a correction for the town wins, for every food of that kind, and the usual bin takes it away", () => {
    const [food, pack] = binParts({ name: "Chicken" });
    let fixes = withFix({}, food, "garbage");
    fixes = withFix(fixes, pack, "garbage");
    expect(fixes).toEqual({ "food:meat": "garbage", "pack:tray": "garbage" });
    expect(goes("Salmon", {}, fixes)).toEqual(["food:meat>garbage", "pack:tray>garbage"]);
    expect(goes("Yogurt", {}, fixes)).toEqual(["food:dairy>compost", "pack:tub>recycling"]);
    expect(withFix(fixes, binParts({ name: "Chicken" }, fixes)[0], "compost")).toEqual({ "pack:tray": "garbage" });
    // A correction that is not a bin is not read.
    expect(goes("Chicken", {}, { "food:meat": "sink" })[0]).toBe("food:meat>compost");
  });

  it("every rule goes somewhere the screen can name", () => {
    for (const rule of [...FOOD_RULES, ...PACK_RULES]) expect([...BINS, "sink", "deposit"]).toContain(rule.to);
  });
});
