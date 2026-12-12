import { describe, expect, it } from "vitest";
import { currentWhere, historyWhere, pastWhere, scopeOf } from "./sharedFlyers.js";

describe("which flyer rows an account sees", () => {
  const scope = scopeOf({ flyerIds: '["f1","f2"]', stores: '["Metro","IGA"]' });

  it("reads the account's flyers and stores", () => {
    expect(scope).toEqual({ flyerIds: ["f1", "f2"], stores: ["Metro", "IGA"] });
    expect(scopeOf(null)).toEqual({ flyerIds: [], stores: [] });
    expect(scopeOf({ flyerIds: "not json", stores: "[1]" })).toEqual({ flyerIds: [], stores: [] });
  });

  it("this week: its own uploads and the shared rows of its flyers", () => {
    expect(currentWhere("u1", scope)).toEqual({ OR: [{ userId: "u1", isCurrent: true }, { shared: true, flyerId: { in: ["f1", "f2"] } }] });
    // Never imported: only its own rows.
    expect(currentWhere("u1", scopeOf(null))).toEqual({ OR: [{ userId: "u1", isCurrent: true }] });
  });

  it("history: every shared row from its stores, whoever imported it", () => {
    expect(historyWhere("u1", scope)).toEqual({ OR: [{ userId: "u1" }, { shared: true, store: { in: ["Metro", "IGA"] } }] });
  });

  it("past weeks: shared rows not on this week's flyers", () => {
    expect(pastWhere("u1", scope).OR[1]).toEqual({
      shared: true,
      store: { in: ["Metro", "IGA"] },
      OR: [{ flyerId: null }, { flyerId: { notIn: ["f1", "f2"] } }],
    });
  });
});
