import { describe, expect, it } from "vitest";
import { MAX_ASKED, askedToday, checkLine, itemsToCheck, rememberAsked } from "./stillGood.js";

const NOW = new Date("2026-12-01T17:00:00Z"); // noon in Quebec, Dec 1
const day = (n) => `2026-12-${String(n).padStart(2, "0")}T00:00:00.000Z`;

describe("Still good?", () => {
  it("asks about foods whose use-by passed or is within 2 days, soonest first", () => {
    const items = [
      { id: "a", name: "Rice", expiresAt: day(20) },
      { id: "b", name: "Milk", expiresAt: day(3) },
      { id: "c", name: "Chicken", expiresAt: "2026-11-29T00:00:00.000Z" },
      { id: "d", name: "Lettuce", expiresAt: day(1) },
      { id: "e", name: "Salt", expiresAt: null },
      { id: "f", name: "Yogurt", expiresAt: day(4) },
    ];
    expect(itemsToCheck(items, NOW).map(({ item, days }) => [item.name, days])).toEqual([
      ["Chicken", -2],
      ["Lettuce", 0],
      ["Milk", 2],
    ]);
  });

  it("never asks about an example, and about 5 foods a day at most", () => {
    expect(itemsToCheck([{ id: "x", name: "Milk", expiresAt: day(1), isExample: true }], NOW)).toEqual([]);
    const many = Array.from({ length: 9 }, (_, i) => ({ id: String(i), name: `Food ${i}`, expiresAt: day(1) }));
    expect(itemsToCheck(many, NOW)).toHaveLength(MAX_ASKED);
  });

  it("says when: passed, today, or in a day or two", () => {
    expect([checkLine(-2), checkLine(0), checkLine(1)]).toEqual([
      { key: "passed", count: 2 },
      { key: "today", count: 0 },
      { key: "soon", count: 1 },
    ]);
  });

  it("asks once a Quebec day for each account", () => {
    const kept = new Map();
    const storage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
    expect(askedToday("u1", NOW, storage)).toBe(false);
    rememberAsked("u1", NOW, storage);
    expect(askedToday("u1", NOW, storage)).toBe(true);
    expect(askedToday("u2", NOW, storage)).toBe(false);
    expect(askedToday("u1", new Date("2026-12-02T17:00:00Z"), storage)).toBe(false);
  });
});
