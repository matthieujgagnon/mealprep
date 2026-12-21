import { describe, expect, it } from "vitest";
import {
  buildAddPayload,
  buildEditPatch,
  commitQuantity,
  dateFromDays,
  daysFromDate,
  expiryTag,
  fallbackDays,
  freshWords,
  lineForDays,
  qtyStep,
  startDays,
  stepQuantity,
  useByKind,
} from "./inventoryForm.js";

const TODAY = new Date("2026-10-04T16:00:00Z"); // noon on Oct 4, 2026 in Quebec

describe("dates and days", () => {
  it("goes between days from today and a date", () => {
    expect(dateFromDays(14, TODAY)).toBe("2026-10-18");
    expect(dateFromDays(30, TODAY)).toBe("2026-11-03");
    expect(daysFromDate("2026-10-18", TODAY)).toBe(14);
    expect(daysFromDate("2026-10-03", TODAY)).toBe(-1);
    expect(daysFromDate("", TODAY)).toBeNull();
  });

  it("today is the Quebec day, at 9 a.m., 3 p.m. and 11 p.m. alike", () => {
    // 11 p.m. on Oct 12 in Quebec is already Oct 13 in UTC.
    for (const now of ["2026-10-12T13:00:00Z", "2026-10-12T19:00:00Z", "2026-10-13T03:00:00Z"]) {
      expect(dateFromDays(4, new Date(now))).toBe("2026-10-16");
      expect(daysFromDate("2026-10-16", new Date(now))).toBe(4);
    }
  });
});

describe("how long a food lasts", () => {
  it("uses the lists' last day when there is one, else a rough guess for the fridge and freezer", () => {
    expect(startDays({ defaultDays: 5 }, "fridge")).toEqual({ days: 5, known: true });
    expect(startDays(null, "fridge")).toEqual({ days: 14, known: false });
    expect(startDays(null, "freezer")).toEqual({ days: 90, known: false });
  });

  it("gives no date in the pantry, or where the tip says to read the package", () => {
    expect(startDays(null, "pantry")).toEqual({ days: null, known: false });
    expect(startDays(null, "fridge", "package")).toEqual({ days: null, known: false });
    expect(fallbackDays("a-shelf-of-your-own")).toBeNull();
    expect(dateFromDays(null, TODAY)).toBe("");
  });

  it("says which sentence goes under the chips", () => {
    expect(useByKind({ days: null, custom: false, known: true })).toBe("none");
    expect(useByKind({ days: -1, custom: false, known: true })).toBe("expired");
    // The use-by day itself is not expired yet.
    expect(useByKind({ days: 0, custom: false, known: true })).toBe("known");
    expect(useByKind({ days: 0, custom: true, known: true })).toBe("custom");
    expect(useByKind({ days: 5, custom: true, known: true })).toBe("custom");
    expect(useByKind({ days: 5, custom: false, known: true })).toBe("known");
    expect(useByKind({ days: 5, custom: false, known: false })).toBe("rough");
  });
});

describe("the amount", () => {
  it("steps by 50 for g and ml, a quarter for bottles and loaves, else 1, never below 0", () => {
    expect(qtyStep("g")).toBe(50);
    expect(qtyStep("ml")).toBe(50);
    expect(qtyStep("loaf")).toBe(0.25);
    expect(qtyStep("each")).toBe(1);
    expect(stepQuantity("1", "each", 1)).toBe("2");
    expect(stepQuantity("0", "each", -1)).toBe("0");
    expect(stepQuantity("250", "g", -1)).toBe("200");
    expect(stepQuantity("1/2", "loaf", 1)).toBe("¾");
    expect(stepQuantity("", "each", 1)).toBe("1");
  });

  it("takes decimals and fractions, and puts back what it can't read", () => {
    expect(commitQuantity("0.25", "1")).toBe("¼");
    expect(commitQuantity("1 1/2", "1")).toBe("1 ½");
    expect(commitQuantity("1½", "1")).toBe("1 ½");
    expect(commitQuantity("2,5", "1")).toBe("2 ½");
    expect(commitQuantity("2,3", "1")).toBe("2.3");
    expect(commitQuantity("abc", "3")).toBe("3");
    expect(commitQuantity("-2", "3")).toBe("3");
  });
});

describe("the preview", () => {
  it("tags how soon it expires", () => {
    expect(expiryTag(null)).toEqual({ kind: "none", tone: "none" });
    expect(expiryTag(-1)).toEqual({ kind: "expired", tone: "hot" });
    expect(expiryTag(0)).toEqual({ kind: "today", tone: "hot" });
    expect(expiryTag(1)).toEqual({ kind: "tomorrow", tone: "hot" });
    expect(expiryTag(2)).toEqual({ kind: "days", count: 2, tone: "hot" });
    expect(expiryTag(7)).toEqual({ kind: "days", count: 7, tone: "warn" });
    expect(expiryTag(27)).toEqual({ kind: "days", count: 27, tone: "plain" });
    expect(expiryTag(59)).toEqual({ kind: "days", count: 59, tone: "plain" });
    expect(expiryTag(90)).toEqual({ kind: "months", count: 3, tone: "plain" });
  });

  it("draws the life left like the shelf (Matt's design): fuller when fresh, pink, yellow, blue, full pink once expired", () => {
    expect(lineForDays(null)).toBeNull();
    expect(lineForDays(28)).toEqual({ color: "blue", height: null, width: "100%" }); // no strip, a full bar
    expect(lineForDays(400)).toEqual({ color: "blue", height: null, width: "100%" });
    expect(lineForDays(-1)).toEqual({ expired: true, color: "pink", height: "100%", width: "100%" });
    expect(lineForDays(0)).toEqual({ color: "pink", height: "8%", width: "8%" }); // the use-by day: a pink stub, not expired
    expect(lineForDays(14)).toEqual({ color: "blue", height: "50%", width: "50%" });
    expect(lineForDays(3)).toEqual({ color: "pink", height: "11%", width: "11%" });
    expect(lineForDays(4)).toEqual({ color: "yellow", height: "14%", width: "14%" });
    expect(lineForDays(7)).toEqual({ color: "yellow", height: "25%", width: "25%" });
    expect(lineForDays(8)).toEqual({ color: "blue", height: "29%", width: "29%" });
  });
});

describe("what gets saved", () => {
  it("builds the new item", () => {
    expect(buildAddPayload({ name: " Milk ", qtyText: "1 1/2", unit: "L", location: "fridge", category: "Dairy", expiresAt: "2026-10-18", photo: "" })).toEqual({
      name: "Milk", quantity: 1.5, unit: "L", location: "fridge", category: "Dairy", expiresAt: "2026-10-18",
    });
    // The shelf is its own field, sent only when the person chose one.
    expect(buildAddPayload({ name: "Perogies", qtyText: "1", unit: "", location: "freezer", shelf: "spices-id", category: "Other", expiresAt: "", photo: "" })).toMatchObject({ location: "freezer", shelf: "spices-id" });
    expect(buildAddPayload({ name: "Perogies", qtyText: "1", unit: "", location: "freezer", shelf: null, category: "Other", expiresAt: "", photo: "" })).not.toHaveProperty("shelf");
    const bare = buildAddPayload({ name: "Rice", qtyText: "", unit: "", location: "pantry", category: "", expiresAt: "", photo: "https://x.test/a.png" });
    expect(bare).toMatchObject({ quantity: 1, unit: null, category: "Other", expiresAt: null, imageUrl: "https://x.test/a.png" });
  });

  it("sends only what changed", () => {
    const item = { name: "Milk", quantity: 1, unit: "L", location: "fridge", expiresAt: "2026-10-18T00:00:00.000Z", imageUrl: null };
    const same = { name: "Milk", qtyText: "1", unit: "L", location: "fridge", expiresAt: "2026-10-18", photo: null };
    expect(buildEditPatch(item, same)).toEqual({});
    expect(buildEditPatch(item, { ...same, name: "Oat milk", qtyText: "½", location: "freezer", expiresAt: "", photo: "/api/recipe-images/a1" })).toEqual({
      name: "Oat milk", quantity: 0.5, location: "freezer", expiresAt: null, imageUrl: "/api/recipe-images/a1",
    });
  });

  it("changes where it is kept and which shelf it is on separately", () => {
    const item = { name: "Peas", quantity: 1, unit: "", location: "freezer", shelf: "spices-id", expiresAt: null, imageUrl: null };
    const same = { name: "Peas", qtyText: "1", unit: "", location: "freezer", shelf: "spices-id", expiresAt: "", photo: null };
    expect(buildEditPatch(item, same)).toEqual({});
    // Only the storage: the shelf is not in the patch.
    expect(buildEditPatch(item, { ...same, location: "fridge" })).toEqual({ location: "fridge" });
    // Only the shelf: where it is kept is not in the patch.
    expect(buildEditPatch(item, { ...same, shelf: "prepared" })).toEqual({ shelf: "prepared" });
    // Back to the default shelf is null, and a draft that does not say is left alone.
    expect(buildEditPatch(item, { ...same, shelf: null })).toEqual({ shelf: null });
    expect(buildEditPatch(item, { ...same, shelf: undefined })).toEqual({});
    // An item with no chosen shelf and a draft that still has none changes nothing.
    expect(buildEditPatch({ ...item, shelf: null }, { ...same, shelf: null })).toEqual({});
  });
});

describe("freshWords", () => {
  it("tags only what is due in the next 2 weeks: pink, yellow, then a faint blue Next week", () => {
    expect(freshWords(null)).toBeNull();
    expect(freshWords(-2)).toEqual({ kind: "expired", tone: "pink" });
    expect(freshWords(0)).toEqual({ kind: "today", tone: "pink" });
    expect(freshWords(3)).toEqual({ kind: "days", count: 3, tone: "pink" });
    expect(freshWords(4)).toEqual({ kind: "days", count: 4, tone: "yellow" });
    expect(freshWords(7)).toEqual({ kind: "days", count: 7, tone: "yellow" });
    expect(freshWords(8)).toEqual({ kind: "nextWeek", tone: "blue" });
    expect(freshWords(14)).toEqual({ kind: "nextWeek", tone: "blue" });
    expect(freshWords(15)).toBeNull();
    expect(freshWords(400)).toBeNull();
  });
});
