import { describe, expect, it } from "vitest";
import { CLIENT_EVENTS, cleanClientDetail, cleanClientProps, cleanProps, insightSignals, routeLabel } from "./usage.js";

describe("usage events: what may be stored", () => {
  it("turns ids in a route into :id and drops the query", () => {
    expect(routeLabel("PATCH", "/api/recipes/clx3k9a8b0000qwerty12345?x=1")).toBe("PATCH /api/recipes/:id");
    expect(routeLabel("DELETE", "/api/planner/42")).toBe("DELETE /api/planner/:id");
    expect(routeLabel("POST", "/api/planner/copy-week")).toBe("POST /api/planner/copy-week");
  });

  it("keeps only numbers and yes/no from the browser, never text", () => {
    expect(cleanClientProps({ width: 390, standalone: false, search: "poulet au beurre", note: "hi" })).toEqual({ width: 390, standalone: false });
    expect(cleanClientProps({ q: "typed" })).toBeNull();
    expect(cleanClientProps("text")).toBeNull();
    expect(cleanClientProps([1, 2])).toBeNull();
  });

  it("keeps only known screens as the browser's detail", () => {
    expect(cleanClientDetail("planner")).toBe("planner");
    expect(cleanClientDetail("my secret recipe")).toBeNull();
    expect(cleanClientDetail(undefined)).toBeNull();
  });

  it("drops long strings and odd values from the server's own props", () => {
    expect(cleanProps({ status: 201, reason: "fetch", long: "x".repeat(41), bad: NaN, obj: { a: 1 } })).toEqual({ status: 201, reason: "fetch" });
  });

  it("lets the browser send only a short list of event names", () => {
    expect(CLIENT_EVENTS.has("screen_view")).toBe(true);
    expect(CLIENT_EVENTS.has("signup")).toBe(false);
    expect(CLIENT_EVENTS.has("api")).toBe(false);
  });
});

describe("the Stats page's What to work on", () => {
  const now = new Date("2026-11-29T12:00:00Z");
  const base = {
    totals: { users: 10, sharing: 8 },
    funnel: [
      { key: "signedUp", count: 10 },
      { key: "imported", count: 9 },
      { key: "planned", count: 8 },
      { key: "cooked", count: 7 },
      { key: "grocery", count: 7 },
    ],
    pages: [],
    sharers: [],
    importsOk: 10,
    importsFailed: 0,
    firstPlanHours: [],
    weekdays: [0, 0, 0, 0, 0, 0, 0],
    now,
  };
  const keys = (input) => insightSignals({ ...base, ...input }).map((i) => i.key);

  it("says all is well when nothing stands out", () => {
    expect(keys({})).toEqual(["allGood"]);
  });

  it("names the step where most new people stop, first", () => {
    const funnel = [
      { key: "signedUp", count: 10 },
      { key: "imported", count: 3 },
      { key: "planned", count: 2 },
      { key: "cooked", count: 2 },
      { key: "grocery", count: 2 },
    ];
    const [top] = insightSignals({ ...base, funnel });
    expect(top).toEqual({ key: "stopImported", level: 3, vars: { lost: 7, before: 10, percent: 70 } });
  });

  it("flags failing imports, a slow first plan, people not coming back, unused pages and the busiest day", () => {
    const old = "2026-11-01T00:00:00Z";
    const found = keys({
      importsOk: 3,
      importsFailed: 3,
      firstPlanHours: [50, 70, 90],
      sharers: [
        { signedUpAt: old, lastActiveAt: old },
        { signedUpAt: old, lastActiveAt: "2026-11-28T00:00:00Z" },
        { signedUpAt: old, lastActiveAt: null },
      ],
      pages: [{ page: "home", count: 15 }, { page: "planner", count: 10 }],
      weekdays: [1, 1, 1, 20, 1, 1, 1],
    });
    expect(found).toEqual(expect.arrayContaining(["importFails", "slowFirstPlan", "notComingBack", "unusedPages", "busyDay"]));
    expect(found).not.toContain("allGood");
    const busy = insightSignals({ ...base, weekdays: [1, 1, 1, 20, 1, 1, 1] }).find((i) => i.key === "busyDay");
    expect(busy.vars.day).toBe(3); // Thursday, Monday first
  });

  it("warns when few people are there or few share", () => {
    expect(keys({ totals: { users: 3, sharing: 1 } })).toEqual(expect.arrayContaining(["fewPeople", "fewSharing"]));
    expect(keys({ totals: { users: 0, sharing: 0 } })).toEqual(["noUsers"]);
  });
});
