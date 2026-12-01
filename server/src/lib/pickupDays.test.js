import { describe, expect, it } from "vitest";
import { cleanPickup, pickupOf } from "./pickupDays.js";

describe("pickup days", () => {
  it("reads an account's days, none set by default, reminding by default", () => {
    expect(pickupOf({})).toEqual({ compost: null, recycling: null, garbage: null, remind: true });
    expect(pickupOf({ pickupCompost: 1, pickupGarbage: 3, pickupRemind: false })).toEqual({ compost: 1, recycling: null, garbage: 3, remind: false });
  });

  it("saves only what was sent: a day 0 to 6 or null for a bin, true or false for remind", () => {
    expect(cleanPickup({ garbage: 3 })).toEqual({ pickupGarbage: 3 });
    expect(cleanPickup({ compost: null, recycling: 0, remind: false })).toEqual({ pickupCompost: null, pickupRecycling: 0, pickupRemind: false });
  });

  it("refuses anything else", () => {
    for (const bad of [null, [], {}, { garbage: 7 }, { garbage: -1 }, { garbage: "3" }, { garbage: 1.5 }, { remind: "yes" }, { glass: 2 }]) {
      expect(cleanPickup(bad)).toBeNull();
    }
  });
});
