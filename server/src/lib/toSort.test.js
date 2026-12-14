import { describe, expect, it } from "vitest";
import { dealLabel } from "./dealNames.js";
import { cleanLabelFix, cleanParts, expandParts, labelWithFix, splitParts, toSortList } from "./toSort.js";

const deal = (item, extra = {}) => ({ id: item.slice(0, 8), store: "Maxi", item, matchName: "", price: 2.99, ...extra });

describe("To sort", () => {
  it("splits a choice tile at each product's printed size", () => {
    const item = "KETCHUP HEINZ, 750 ML – 1 L MAYONNAISE HEINZ, 675 ML TARTINADE MIRACLE WHIP, 650-890 ML";
    const parts = splitParts(item, dealLabel(deal(item)));
    expect(parts.map((p) => p.en)).toEqual(["Ketchup", "Mayonnaise", "Tartinade miracle whip"]);
    expect(parts[0].brand).toBe("Heinz");
  });

  it("splits by 'or' when sizes don't, each with the tile's size", () => {
    const item = "Bâtonnets de pepperoni, ou pepperoni tranché | pepperettes or sliced pepperoni, 300-500 g";
    const parts = splitParts(item, dealLabel(deal(item)));
    expect(parts.map((p) => p.en)).toEqual(["Pepperettes", "Sliced pepperoni"]);
    expect(parts[0].size).toBe("300–500 g");
  });

  it("lists only unsure lines, once each, never one already answered, my stores first", () => {
    const range = deal("Pommes de terre McCain | McCain potatoes, 550-800 g", { store: "Super C" });
    const sure = deal("Beurre Lactantia, 454 g");
    const choice = deal("Ketchup ou moutarde | ketchup or mustard, 1 L", { store: "Maxi" });
    const list = toSortList([range, range, sure, choice], new Set(), ["Super C"]);
    expect(list.map((i) => i.why)).toEqual(["size-range", "choice"]);
    expect(toSortList([range], new Set([list[0].key]))).toEqual([]);
  });

  it("keeps only the fields Matt set, and fills the other language", () => {
    expect(cleanLabelFix({ en: " Superfries ", form: "frozen", junk: 1 })).toEqual({ en: "Superfries", form: "frozen" });
    expect(cleanLabelFix({ form: "fresh" })).toEqual({ form: null });
    expect(cleanLabelFix({})).toBeNull();
    const label = labelWithFix({ en: "Potatoes", fr: "Pommes de terre", brand: "McCain", size: null, form: null }, { en: "Superfries", size: "1.5 kg", form: "frozen" });
    expect(label).toMatchObject({ en: "Superfries", fr: "Superfries", brand: "McCain", size: { en: "1.5 kg", fr: "1,5 kg" }, form: "frozen", fixed: true });
  });

  it("turns a split choice into one deal per product, each with its own size", () => {
    expect(cleanParts([{ en: "Ketchup" }])).toBeNull();
    const parts = cleanParts([{ en: "Ketchup", size: "1 L" }, { en: "Mustard", size: "400 mL" }]);
    const out = expandParts({ id: "d1", item: "Ketchup ou moutarde", price: 2.99 }, parts);
    expect(out.map((d) => [d.id, d.partOf, d.item, d.label.en])).toEqual([
      ["d1~0", "d1", "Ketchup, 1 L", "Ketchup"],
      ["d1~1", "d1", "Mustard, 400 mL", "Mustard"],
    ]);
  });
});
