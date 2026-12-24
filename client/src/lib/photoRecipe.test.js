import { beforeEach, describe, expect, it } from "vitest";
import { setLang } from "../i18n/index.js";
import { draftFromReading, draftProblems, parseMinutes, parseServings, payloadFromDraft, rowAmount } from "./photoRecipe.js";

const reading = {
  title: "Lentil soup",
  baseServings: 6,
  prepTimeMinutes: null,
  cookTimeMinutes: 75,
  ingredients: [
    { name: "Red lentils", quantity: 1.5, unit: "cup", notes: null, group: null, unsure: false },
    { name: "Ground cumin", quantity: 1, unit: "tsp", notes: null, group: "For the soup", unsure: true },
    { name: "Salt", quantity: null, unit: null, notes: "to taste", group: null, unsure: false },
  ],
  instructions: ["Cook.", "Serve."],
};

describe("a recipe read from photos", () => {
  beforeEach(() => setLang("en"));

  it("becomes a draft that says what the page left out", () => {
    const draft = draftFromReading(reading);
    expect(draft).toMatchObject({ title: "Lentil soup", servings: "6", prep: "", missing: ["prep"], slots: [] });
    expect(parseMinutes(draft.cook)).toBe(75);
    expect(draft.rows.map(rowAmount)).toEqual(["1 1/2 cups", "1 tsp", ""]);
    expect(draft.rows.map((r) => r.unsure)).toEqual([false, true, false]);
    expect(draftProblems(draft)).toEqual([]);
  });

  it("saves what was checked, to Imported, with nothing made up", () => {
    const draft = draftFromReading(reading);
    draft.rows[0].quantity = "2 1/4";
    draft.rows[2].name = " "; // emptied rows are dropped
    draft.steps[1].text = "";
    const payload = payloadFromDraft(draft);
    expect(payload).toMatchObject({ inImported: true, prepTimeMinutes: null, cookTimeMinutes: 75, baseServings: 6, instructions: ["Cook."] });
    expect(payload.ingredients).toEqual([
      { name: "Red lentils", quantity: 2.25, unit: "cup", notes: null, group: null, position: 0 },
      { name: "Ground cumin", quantity: 1, unit: "tsp", notes: null, group: "For the soup", position: 1 },
    ]);
    expect("mealSlots" in payload).toBe(false);
    expect(payloadFromDraft({ ...draft, slots: ["dinner"] }).mealSlots).toEqual(["dinner"]);
  });

  it("points at what can't be saved instead of losing it", () => {
    const draft = draftFromReading(reading);
    draft.title = " ";
    draft.cook = "a while";
    draft.rows[1].quantity = "some";
    expect(draftProblems(draft)).toEqual(["title", "cook", `row:${draft.rows[1]._id}`]);
    expect(draftProblems({ ...draft, rows: [] })).toContain("ingredients");
  });

  it("reads times and servings as people type them", () => {
    expect(["40", "40 min", "1 h", "1 h 15", "1h15", "1,5 h", "2 heures", "1 hr 10 min", ""].map(parseMinutes)).toEqual([40, 40, 60, 75, 75, 90, 120, 70, null]);
    expect(parseMinutes("soon")).toBeNaN();
    expect([parseServings("6"), parseServings("")]).toEqual([6, null]);
    expect(parseServings("0")).toBeNaN();
  });

  it("reads back its own times in French", () => {
    setLang("fr");
    expect(parseMinutes(draftFromReading(reading).cook)).toBe(75);
    setLang("en");
  });
});
