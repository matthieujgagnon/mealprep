import { describe, expect, it } from "vitest";
import { countingFetch, weekTotals, TRACKER_WEEKS } from "./flippLog.js";

describe("Flipp tracker", () => {
  const now = new Date("2026-12-18T15:00:00Z"); // this flyer week began Thu Dec 17, 12:00 UTC

  it("adds requests up by flyer week, oldest first, last week included", () => {
    const weeks = weekTotals(
      [
        { at: "2026-12-17T13:00:00Z", kind: "import", calls: 900, itemPages: 880 },
        { at: "2026-12-18T09:00:00Z", kind: "stores", calls: 1, itemPages: 0 },
        { at: "2026-12-12T13:00:00Z", kind: "import", calls: 2750, itemPages: 2700, status: 403 },
        { at: "2026-09-01T13:00:00Z", kind: "import", calls: 5000 }, // too old
      ],
      now
    );
    expect(weeks).toHaveLength(TRACKER_WEEKS);
    expect(weeks.at(-1)).toEqual({ start: "2026-12-17T12:00:00.000Z", calls: 901, itemPages: 880, imports: 1, refused: 0 });
    expect(weeks.at(-2)).toMatchObject({ start: "2026-12-10T12:00:00.000Z", calls: 2750, imports: 1, refused: 1 });
    expect(weeks.reduce((n, w) => n + w.calls, 0)).toBe(3651);
  });

  it("counts what goes through a fetch", async () => {
    const counted = countingFetch(() => Promise.resolve("ok"));
    await counted.fetchImpl("a");
    await counted.fetchImpl("b");
    expect(counted.count()).toBe(2);
  });
});
