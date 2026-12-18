import { beforeEach, describe, expect, it, vi } from "vitest";

const getRealDeals = vi.fn();
vi.mock("../api.js", () => ({ api: { getRealDeals: (...args) => getRealDeals(...args) } }));

// A browser's localStorage, fresh for each test.
let saved;
beforeEach(() => {
  saved = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (k) => (saved.has(k) ? saved.get(k) : null),
    setItem: (k, v) => saved.set(k, String(v)),
    removeItem: (k) => saved.delete(k),
  });
});

let store;
beforeEach(async () => {
  vi.resetModules();
  getRealDeals.mockReset();
  store = await import("./dealsStore.js");
});

describe("the shared flyer deals", () => {
  it("says a load worked: deals in, not failed", async () => {
    getRealDeals.mockResolvedValue([{ id: "a" }]);
    await store.loadDeals();
    expect(store.dealsState()).toEqual({ deals: [{ id: "a" }], loaded: true, failed: false });
  });

  it("says a load failed, and keeps the deals it already had", async () => {
    getRealDeals.mockResolvedValueOnce([{ id: "a" }]).mockRejectedValueOnce(new Error("offline"));
    await store.loadDeals();
    await store.refreshDeals();
    expect(store.dealsState()).toEqual({ deals: [{ id: "a" }], loaded: true, failed: true });
  });

  it("clears failed on the next good load, and when logging out", async () => {
    getRealDeals.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce([{ id: "b" }]);
    await store.loadDeals();
    expect(store.dealsState()).toEqual({ deals: [], loaded: true, failed: true });
    await store.refreshDeals();
    expect(store.dealsState()).toEqual({ deals: [{ id: "b" }], loaded: true, failed: false });
    store.clearDeals();
    expect(store.dealsState()).toEqual({ deals: [], loaded: false, failed: false });
  });
});

describe("the deals kept in this browser", () => {
  async function reopen() {
    vi.resetModules();
    return import("./dealsStore.js");
  }

  it("shows the last deals straight away after a reload, then loads the new ones", async () => {
    getRealDeals.mockResolvedValueOnce([{ id: "a" }]);
    await store.loadDeals();
    const again = await reopen();
    expect(again.dealsState()).toEqual({ deals: [{ id: "a" }], loaded: true, failed: false });
    getRealDeals.mockResolvedValueOnce([{ id: "b" }]);
    await again.loadDeals();
    expect(getRealDeals).toHaveBeenCalledTimes(2);
    expect(again.dealsState().deals).toEqual([{ id: "b" }]);
  });

  it("never shows a copy older than a week, and logging out removes it", async () => {
    saved.set("mealprep-deals", JSON.stringify({ at: Date.now() - 8 * 24 * 60 * 60 * 1000, deals: [{ id: "old" }] }));
    expect((await reopen()).dealsState()).toEqual({ deals: [], loaded: false, failed: false });

    getRealDeals.mockResolvedValueOnce([{ id: "a" }]);
    const fresh = await reopen();
    await fresh.loadDeals();
    fresh.clearDeals();
    expect(saved.has("mealprep-deals")).toBe(false);
    expect((await reopen()).dealsState().loaded).toBe(false);
  });
});
