import { describe, expect, it } from "vitest";
import { plateKey, readPlate } from "./plates.js";

const parts = [
  { name: "broccoli", kind: "veg" },
  { name: "chicken thighs", kind: "protein" },
  { name: "rice", kind: "starch" },
];

describe("readPlate", () => {
  it("takes one protein, one starch and any number of vegetables, in plate order", () => {
    const r = readPlate({ title: "Chicken thighs, rice and broccoli", mealType: "dinner", parts: [...parts, { name: "carrots", kind: "veg" }, { name: "green beans", kind: "veg" }] });
    expect(r.ok).toBe(true);
    expect(r.value.parts.map((p) => p.name)).toEqual(["chicken thighs", "rice", "broccoli", "carrots", "green beans"]);
  });

  it("refuses a plate missing a part, with two proteins, or a bad meal", () => {
    expect(readPlate({ title: "x", mealType: "dinner", parts: parts.slice(1) }).ok).toBe(false);
    expect(readPlate({ title: "x", mealType: "dinner", parts: [...parts, { name: "salmon", kind: "protein" }] }).ok).toBe(false);
    expect(readPlate({ title: "x", mealType: "dessert", parts }).ok).toBe(false);
    expect(readPlate({ title: "", mealType: "dinner", parts }).ok).toBe(false);
    expect(readPlate({ title: "x", mealType: "dinner", parts: [...parts, { name: "x", kind: "fruit" }] }).ok).toBe(false);
  });

  it("keeps a food once", () => {
    const r = readPlate({ title: "x", mealType: "lunch", parts: [...parts, { name: "Broccoli ", kind: "veg" }] });
    expect(r.value.parts).toHaveLength(3);
  });
});

describe("plateKey", () => {
  it("is the same whatever the order, case or accents", () => {
    expect(plateKey(parts)).toBe(plateKey([{ name: "Rice" }, { name: "BROCCOLI" }, { name: "chicken  thighs" }]));
    expect(plateKey([{ name: "pâtes" }])).toBe(plateKey([{ name: "pates" }]));
    expect(plateKey(parts)).not.toBe(plateKey(parts.slice(0, 2)));
  });
});
