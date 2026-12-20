import { describe, expect, it } from "vitest";
import { biggestWins, itemSaving, savingsSummary, tripItems } from "./savings.js";

const deal = (extra) => ({ store: "Maxi", item: "Chicken breast", unitBasis: "lb", ...extra });

describe("itemSaving", () => {
  it("measures against the flyer's regular price, for the amount bought", () => {
    // 2 lb at $3.99/lb, regular $5.49/lb: $7.98 paid, $10.98 usually, $3.00 saved.
    expect(itemSaving(deal({ unitPrice: 3.99, regularPrice: 5.49 }), [{ quantity: 2, unit: "lb" }])).toEqual({
      paid: 7.98,
      usual: 10.98,
      saved: 3,
      basis: "regular",
    });
    // A pack price is one pack, whatever the list says.
    expect(itemSaving(deal({ unitBasis: "each", unitPrice: 5.99, regularPrice: 6.99 }), [{ quantity: 2, unit: "cup" }])).toMatchObject({
      paid: 5.99,
      saved: 1,
    });
  });

  it("else against its usual price (per its compare unit), never the highest week", () => {
    // $8.99 for a 908 g pack = $4.49/lb; usually $5.49/lb.
    const s = itemSaving(
      deal({ unitBasis: "each", unitPrice: 8.99, comparePrice: 4.49, compareBasis: "lb", usualPrice: 5.49, sixMonthHigh: 7.99, rangeSource: "store" }),
      null
    );
    expect(s.basis).toBe("usual");
    expect(s.saved).toBeCloseTo(2.0, 1);
  });

  it("an amount-off flyer line saves that amount", () => {
    expect(itemSaving(deal({ unitPrice: null, unitBasis: null, price: "$3.00 off" }), null)).toEqual({ paid: null, usual: null, saved: 3, basis: "off" });
  });

  it("isn't a saving when the price is normal, or only under Quebec's average", () => {
    expect(itemSaving(deal({ unitPrice: 3.99 }), null)).toBe(null);
    expect(itemSaving(deal({ unitPrice: 3.99, baseline: { pct: -30 } }), null)).toBe(null);
    expect(itemSaving(null, null)).toBe(null);
  });
});

describe("tripItems", () => {
  const chicken = deal({ unitPrice: 3.99, regularPrice: 5.49 });
  const items = [
    { key: "a", name: "chicken breast", label: "Chicken breast", needParts: [{ quantity: 2, unit: "lb" }] },
    { key: "b", name: "rice", label: "Rice" },
    { key: "c", name: "chicken thighs", label: "Chicken thighs" },
  ];
  const deals = { a: chicken, c: { ...chicken, store: "IGA" } };

  it("counts only sale items bought at their sale's store", () => {
    const out = tripItems(items, (i) => deals[i.key] || null, (i) => (i.key === "c" ? "Maxi" : "Maxi"));
    expect(out).toEqual([{ name: "Chicken breast", store: "Maxi", saved: 3, paid: 7.98, basis: "regular" }]);
  });
});

describe("savingsSummary", () => {
  const now = new Date(2026, 11, 11, 18); // Dec 11, 2026
  const trip = (y, m, d, total) => ({ id: `${m}-${d}`, createdAt: new Date(y, m, d, 12).toISOString(), total, items: [] });
  const trips = [trip(2026, 11, 4, 14.8), trip(2026, 11, 11, 9.5), trip(2026, 10, 25, 17.35), trip(2026, 7, 2, 4)];

  it("sums this month, keeps the last trip and the last four months", () => {
    const s = savingsSummary(trips, now);
    expect(s.month).toBe(24.3);
    expect(s.monthTrips.map((t) => t.id)).toEqual(["11-11", "11-4"]);
    expect(s.lastTrip.id).toBe("11-11");
    expect(s.months.map((m) => [m.key, m.total])).toEqual([
      ["2026-09", 0],
      ["2026-10", 0],
      ["2026-11", 17.35],
      ["2026-12", 24.3],
    ]);
  });

  it("is all zero with no trips", () => {
    expect(savingsSummary([], now)).toMatchObject({ month: 0, monthTrips: [], lastTrip: null });
  });
});

describe("biggestWins", () => {
  it("lists the month's biggest single savings across trips, biggest first", () => {
    const trips = [
      { createdAt: "2026-12-12T15:00:00Z", items: [{ name: "Shrimp", store: "Super C", saved: 7 }, { name: "Honey", store: "Super C", saved: 3 }] },
      { createdAt: "2026-12-05T15:00:00Z", items: [{ name: "Bacon", store: "Metro", saved: 11 }, { name: "Feta", store: "Metro", saved: 2.55 }] },
    ];
    expect(biggestWins(trips, 3).map((w) => [w.name, w.saved])).toEqual([["Bacon", 11], ["Shrimp", 7], ["Honey", 3]]);
    expect(biggestWins([], 3)).toEqual([]);
  });
});
