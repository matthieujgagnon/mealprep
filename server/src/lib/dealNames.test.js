import { describe, expect, it } from "vitest";
import { dealLabel, formOf } from "./dealNames.js";

const label = (item, matchName = "") => dealLabel({ item, matchName });

describe("dealLabel", () => {
  it("takes the brand and the bag size out of the name", () => {
    const l = label("Pommes de terre Délices du Marché, sac de 10 lb", "potatoes");
    expect(l.fr).toMatch(/^Pommes de terre$/);
    expect(l.brand).toBe("Délices du Marché");
    expect(l.size).toEqual({ en: "10 lb bag", fr: "Sac de 10 lb" });
  });

  it("reads 16/100 g as sixteen pots, not a range", () => {
    const l = label("Creamy Yogurt | Yogourt crémeux Irrésistible 16/100 g", "yogurt");
    expect(l.size.en).toBe("16 × 100 g");
    expect(l.en).toBe("Creamy yogurt");
  });

  it("keeps a real range and a French decimal comma", () => {
    expect(label("McCain Superfries 650-750 g").size.en).toBe("650–750 g");
    expect(label("Lait 1.5 L").size.fr).toBe("1,5 L");
  });

  it("marks a choice of products", () => {
    expect(label("Ice cream or novelties 946 mL").choice).toBe(true);
    expect(label("Ice cream 1.5 L").choice).toBe(false);
  });

  it("drops trademark marks", () => {
    expect(label("Activia® Yogurt 650 g").en).not.toMatch(/®/);
  });
});

describe("formOf", () => {
  it.each([
    ["Frozen peas 750 g", "frozen"],
    ["Frites McCain 650 g", "frozen"],
    ["Canned tomatoes 796 mL", "canned"],
    ["Pommes de terre parisiennes 500 g", "prepared"],
    ["Potatoes 10 lb", null],
  ])("%s -> %s", (item, form) => {
    expect(formOf({ item }) || null).toBe(form);
  });
});
