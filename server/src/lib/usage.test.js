import { describe, expect, it } from "vitest";
import { CLIENT_EVENTS, cleanClientDetail, cleanClientProps, cleanProps, routeLabel } from "./usage.js";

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
