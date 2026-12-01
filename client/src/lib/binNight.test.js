import { describe, expect, it } from "vitest";
import { MAX_SHOWN, binNightRows, binsTomorrow, lastShown, rememberShown, shownToday } from "./binNight.js";

// Tuesday Dec 1 2026. 6 p.m. in Quebec is 23:00 UTC.
const EVENING = new Date("2026-12-01T23:00:00Z");
const NOON = new Date("2026-12-01T17:00:00Z");
const pickup = { compost: 2, recycling: null, garbage: 2, remind: true }; // Wednesday

describe("What goes where: when and what", () => {
  it("is for the evening before a pickup day, from 5 p.m. in Quebec", () => {
    expect(binsTomorrow(pickup, EVENING)).toEqual(["compost", "garbage"]);
    expect(binsTomorrow(pickup, NOON)).toEqual([]);
    expect(binsTomorrow(pickup, new Date("2026-12-01T22:00:00Z"))).toEqual(["compost", "garbage"]);
    expect(binsTomorrow({ ...pickup, compost: 3, garbage: 3 }, EVENING)).toEqual([]);
    expect(binsTomorrow({ ...pickup, remind: false }, EVENING)).toEqual([]);
    expect(binsTomorrow(null, EVENING)).toEqual([]);
    // Sunday evening, for a Monday pickup.
    expect(binsTomorrow({ compost: null, recycling: 0, garbage: null, remind: true }, new Date("2026-12-06T23:00:00Z"))).toEqual(["recycling"]);
  });

  it("shows the foods past their date, then the ones tossed since it was last shown", () => {
    const items = [
      { id: "a", name: "Rice", expiresAt: "2026-12-20T00:00:00.000Z" },
      { id: "b", name: "Yogurt", expiresAt: "2026-11-30T00:00:00.000Z" },
      { id: "c", name: "Fish", expiresAt: "2026-11-29T00:00:00.000Z" },
      { id: "d", name: "Milk", expiresAt: "2026-12-01T00:00:00.000Z" },
      { id: "e", name: "Old example", expiresAt: "2026-11-20T00:00:00.000Z", isExample: true },
    ];
    const removed = [
      { id: "r1", itemId: "t1", how: "wasted", removedAt: "2026-12-01T15:00:00Z", item: { name: "Tomatoes" } },
      { id: "r2", itemId: "t2", how: "consumed", removedAt: "2026-12-01T15:00:00Z", item: { name: "Apples" } },
      { id: "r3", itemId: "t3", how: "wasted", removedAt: "2026-11-27T15:00:00Z", item: { name: "Ham" } },
    ];
    const names = (rows) => rows.map(({ item, days, tossed }) => [item.name, days, tossed]);
    expect(names(binNightRows(items, removed, { now: EVENING }))).toEqual([
      ["Fish", -2, false],
      ["Yogurt", -1, false],
      ["Tomatoes", null, true],
      ["Ham", null, true],
    ]);
    expect(names(binNightRows([], removed, { now: EVENING, since: "2026-11-28T23:00:00Z" }))).toEqual([["Tomatoes", null, true]]);
    expect(binNightRows([], removed, { now: EVENING })[0].item.id).toBe("t1");
    const many = Array.from({ length: 9 }, (_, i) => ({ id: String(i), name: `Food ${i}`, expiresAt: "2026-11-20T00:00:00.000Z" }));
    expect(binNightRows(many, [], { now: EVENING })).toHaveLength(MAX_SHOWN);
  });

  it("is shown once a Quebec day, and remembers when", () => {
    const kept = new Map();
    const storage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
    expect(shownToday("u1", EVENING, storage)).toBe(false);
    expect(lastShown("u1", storage)).toBeNull();
    rememberShown("u1", EVENING, storage);
    expect(shownToday("u1", EVENING, storage)).toBe(true);
    expect(shownToday("u2", EVENING, storage)).toBe(false);
    expect(lastShown("u1", storage)).toBe(EVENING.toISOString());
    expect(shownToday("u1", new Date("2026-12-02T23:00:00Z"), storage)).toBe(false);
  });
});
