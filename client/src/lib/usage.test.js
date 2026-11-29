import { afterEach, describe, expect, it, vi } from "vitest";
import { flushUsage, pendingUsage, setUsageSharing, track } from "./usage.js";

describe("track", () => {
  afterEach(() => {
    setUsageSharing(false);
    vi.restoreAllMocks();
  });

  it("keeps nothing while the person doesn't share their usage", () => {
    setUsageSharing(false);
    track("screen_view", "home");
    expect(pendingUsage()).toEqual([]);
  });

  it("queues events while sharing, and forgets them when sharing is switched off", () => {
    setUsageSharing(true);
    track("screen_view", "planner");
    expect(pendingUsage().map((e) => e.name)).toEqual(["screen_view"]);
    setUsageSharing(false);
    expect(pendingUsage()).toEqual([]);
  });

  it("never throws when sending fails", () => {
    setUsageSharing(true);
    vi.stubGlobal("fetch", () => {
      throw new Error("offline");
    });
    track("screen_view", "home");
    expect(() => flushUsage()).not.toThrow();
    expect(pendingUsage()).toEqual([]);
    vi.unstubAllGlobals();
  });
});
