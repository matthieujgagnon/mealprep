import { describe, expect, it } from "vitest";
import { t } from "../i18n/index.js";
import {
  KIND_TONES,
  adminTabFor,
  dayKind,
  eventWords,
  isAdminPath,
  isStatsAdminPath,
  isFeedbackAdminPath,
  limitReached,
  pageKey,
  pathForTab,
  parseAiLimit,
  sortPeople,
  journey,
  isAppStep,
  timeByPage,
  visitPath,
  visitReading,
  spanParts,
  firstWinOf,
} from "./admin.js";

describe("isAdminPath", () => {
  it("is /admin, with or without a trailing slash", () => {
    expect(isAdminPath("/admin")).toBe(true);
    expect(isAdminPath("/admin/")).toBe(true);
    expect(isAdminPath("/")).toBe(false);
    expect(isAdminPath("/administrator")).toBe(false);
    expect(isAdminPath("/reset-password")).toBe(false);
    expect(isAdminPath("")).toBe(false);
  });
});

describe("dayKind", () => {
  const now = new Date(2026, 9, 11, 9, 30);

  it("says today and yesterday by calendar day, not by 24 hours", () => {
    expect(dayKind(new Date(2026, 9, 11, 0, 5), now)).toBe("today");
    expect(dayKind(new Date(2026, 9, 10, 23, 55), now)).toBe("yesterday");
    expect(dayKind(new Date(2026, 9, 10, 0, 1), now)).toBe("yesterday");
    expect(dayKind(new Date(2026, 9, 9, 23, 59), now)).toBe("date");
  });

  it("reads dates sent as text, and is never without one", () => {
    expect(dayKind(new Date(2026, 9, 11, 8).toISOString(), now)).toBe("today");
    expect(dayKind("2026-09-22T12:00:00.000Z", now)).toBe("date");
    expect(dayKind(null, now)).toBe("never");
    expect(dayKind("not a date", now)).toBe("never");
  });
});

describe("parseAiLimit", () => {
  it("reads a whole number from 0 to the most allowed", () => {
    expect(parseAiLimit("0")).toBe(0);
    expect(parseAiLimit("10")).toBe(10);
    expect(parseAiLimit(" 25 ")).toBe(25);
    expect(parseAiLimit("1000")).toBe(1000);
  });

  it("refuses anything else", () => {
    for (const bad of ["", "  ", "-1", "2.5", "1e3", "ten", "1001", "10 readings", null, undefined]) expect(parseAiLimit(bad)).toBeNull();
    expect(parseAiLimit("51", 50)).toBeNull();
  });
});

describe("limitReached", () => {
  it("is reached at the limit and over it", () => {
    expect(limitReached(9, 10)).toBe(false);
    expect(limitReached(10, 10)).toBe(true);
    expect(limitReached(12, 10)).toBe(true);
  });

  it("is never marked when the limit is 0: reading is paused for everyone", () => {
    expect(limitReached(0, 0)).toBe(false);
    expect(limitReached(3, 0)).toBe(false);
  });
});

describe("the Database page", () => {
  it("is /admin/database, with or without a trailing slash", () => {
    expect(adminTabFor("/admin/database")).toBe("database");
    expect(adminTabFor("/admin/database/")).toBe("database");
    expect(pathForTab("database")).toBe("/admin/database");
  });
});

describe("the Stats page", () => {
  it("is /admin/stats, with or without a trailing slash", () => {
    expect(isStatsAdminPath("/admin/stats")).toBe(true);
    expect(isStatsAdminPath("/admin/stats/")).toBe(true);
    expect(isStatsAdminPath("/admin")).toBe(false);
    expect(adminTabFor("/admin/stats")).toBe("stats");
    expect(pathForTab("stats")).toBe("/admin/stats");
  });

  it("reads an event in plain words, and a route it doesn't know as it was stored", () => {
    expect(eventWords({ name: "api", detail: "POST /api/planner", props: { status: 201 } })).toEqual({ key: "admin.stats.event.mealPlanned", vars: {}, failed: false });
    expect(eventWords({ name: "api", detail: "POST /api/odd", props: { status: 500 } })).toEqual({ key: "admin.stats.event.api", vars: { route: "POST /api/odd" }, failed: true });
    expect(eventWords({ name: "screen_view", detail: "planner" }).vars.page).toEqual({ key: "app.nav.planner" });
    expect(eventWords({ name: "recipe_import_failed", detail: "fetch" }).vars.reason).toEqual({ key: "admin.stats.reason.fetch" });
    expect(eventWords({ name: "signup" }).key).toBe("admin.stats.event.signup");
    for (const name of ["signup", "login", "recipe_imported", "recipe_opened", "language_switched", "store_mode_opened", "cook_mode_opened", "app_opened", "zzz"]) {
      expect(t(eventWords({ name }).key, { name, page: "x", reason: "y", route: "z" })).not.toMatch(/^admin\.stats/);
    }
  });

  it("sorts highest first, names A to Z, and never-active people last", () => {
    const people = [
      { name: "b", lastActiveAt: null, mealsPlanned: 2 },
      { name: "a", lastActiveAt: "2026-11-20T00:00:00Z", mealsPlanned: 5 },
      { name: "c", lastActiveAt: "2026-11-28T00:00:00Z", mealsPlanned: 0 },
    ];
    expect(sortPeople(people, "mealsPlanned").map((p) => p.name)).toEqual(["a", "b", "c"]);
    expect(sortPeople(people, "lastActiveAt").map((p) => p.name)).toEqual(["c", "a", "b"]);
    expect(sortPeople(people, "name").map((p) => p.name)).toEqual(["a", "b", "c"]);
  });
});

describe("the Feedback inbox's address", () => {
  it("is /admin/feedback, with or without a trailing slash, and not the Admin page", () => {
    expect(isFeedbackAdminPath("/admin/feedback")).toBe(true);
    expect(isFeedbackAdminPath("/admin/feedback/")).toBe(true);
    expect(isFeedbackAdminPath("/admin")).toBe(false);
    expect(isFeedbackAdminPath("/admin/feedback/x")).toBe(false);
    expect(isAdminPath("/admin/feedback")).toBe(false);
  });

  it("opens the page its address belongs to, and none for any other address", () => {
    expect(adminTabFor("/admin")).toBe("admin");
    expect(adminTabFor("/admin/")).toBe("admin");
    expect(adminTabFor("/admin/feedback")).toBe("feedbackInbox");
    expect(adminTabFor("/")).toBeNull();
    expect(adminTabFor("/reset-password")).toBeNull();
  });

  it("gives each page its address, and / to the rest", () => {
    expect(pathForTab("admin")).toBe("/admin");
    expect(pathForTab("feedbackInbox")).toBe("/admin/feedback");
    expect(pathForTab("home")).toBe("/");
    expect(pathForTab("help")).toBe("/");
    expect(adminTabFor(pathForTab("feedbackInbox"))).toBe("feedbackInbox");
  });
});

describe("how the inbox reads a stored page and kind", () => {
  it("has a title for each page the app can send, and none for one it doesn't know", () => {
    for (const page of ["home", "collection", "planner", "makeable", "grocery", "flyers", "inventory", "help", "admin", "database", "feedbackInbox"]) {
      expect(t(pageKey(page))).not.toBe(pageKey(page));
    }
    expect(pageKey("somewhere")).toBeNull();
    expect(pageKey("unknown")).toBeNull();
  });

  it("has a pill tone for each kind", () => {
    expect(Object.keys(KIND_TONES).sort()).toEqual(["idea", "other", "wrong"]);
  });
});

describe("the Feedback inbox's Archive words", () => {
  it("says how many 'Archive all done' moved, with French counting 0 and 1 as one", () => {
    expect(t("admin.feedback.archivedMany", { count: 1 }, "en")).toBe("1 archived.");
    expect(t("admin.feedback.archivedMany", { count: 3 }, "en")).toBe("3 archived.");
    expect(t("admin.feedback.archivedMany", { count: 1 }, "fr")).toBe("1 archivé.");
    expect(t("admin.feedback.archivedMany", { count: 3 }, "fr")).toBe("3 archivés.");
  });

  it("puts the count on the 'Archive all done' button and the Quebec French names on the tabs and buttons", () => {
    expect(t("admin.feedback.archiveAll", { count: 7 }, "en")).toBe("Archive all done (7)");
    expect(t("admin.feedback.archiveAll", { count: 7 }, "fr")).toBe("Archiver tous les traités (7)");
    expect(t("admin.feedback.tabInbox", undefined, "fr")).toBe("Boîte de réception");
    expect(t("admin.feedback.tabArchive", undefined, "fr")).toBe("Archives");
    expect(t("admin.feedback.back", undefined, "en")).toBe("Back to inbox");
  });
});

describe("a person's journey on the Stats page", () => {
  const at = (min) => new Date(Date.UTC(2026, 10, 20, 12, 0) + min * 60_000).toISOString();
  const ev = (min, name, detail = null, props = null) => ({ id: `${min}-${name}`, name, detail, props, createdAt: at(min) });

  it("splits events into visits after 30 quiet minutes, newest visit first", () => {
    const j = journey([ev(0, "signup"), ev(1, "screen_view", "home"), ev(90, "login"), ev(91, "screen_view", "planner")]);
    expect(j.visits).toHaveLength(2);
    expect(j.visits[0].steps.map((s) => s.event.name)).toEqual(["login", "screen_view"]);
    expect(j.visits[1].duration).toBe(60_000);
  });

  it("marks pauses of 3 minutes or more, the gap before each step, and where they stopped", () => {
    const j = journey([ev(0, "screen_view", "home"), ev(1, "screen_view", "planner"), ev(6, "screen_view", "collection")]);
    const steps = j.visits[0].steps;
    expect(steps.map((s) => s.gap)).toEqual([null, 60_000, 300_000]);
    expect(steps.map((s) => s.pause)).toEqual([false, false, true]);
    expect(j.pauses).toBe(1);
    expect(j.stoppedAt).toBe(new Date(at(6)).getTime());
    expect(steps.map((s) => Boolean(s.stopped))).toEqual([false, false, true]);
  });

  it("finds each first win once, with the time since sign-up, and lists the ones still missing", () => {
    const j = journey(
      [
        ev(5, "recipe_imported"),
        ev(10, "api", "POST /api/planner", { status: 201 }),
        ev(12, "api", "POST /api/planner", { status: 201 }),
        ev(20, "api", "POST /api/planner", { status: 500 }),
      ],
      at(0)
    );
    expect(j.wins.map((w) => [w.key, w.afterSignup])).toEqual([
      ["imported", 5 * 60_000],
      ["planned", 10 * 60_000],
    ]);
    expect(j.missing).toEqual(["recipeSaved", "cooked", "grocery"]);
    expect(firstWinOf({ name: "api", detail: "POST /api/planner", props: { status: 400 } })).toBeNull();
    expect(firstWinOf({ name: "meal_cooked" })).toBe("cooked");
  });

  it("is empty for someone with no events", () => {
    expect(journey([])).toEqual({ visits: [], wins: [], missing: ["imported", "recipeSaved", "planned", "cooked", "grocery"], stoppedAt: null, pauses: 0, hidden: 0 });
  });

  const sec = (s, name, detail = null, props = null) => ({ id: `${s}-${name}-${detail}`, name, detail, props, createdAt: new Date(Date.UTC(2026, 10, 20, 12, 0) + s * 1000).toISOString() });

  it("leaves out what the app does on its own, and puts signing up first", () => {
    expect(isAppStep({ name: "app_opened" })).toBe(true);
    expect(isAppStep({ name: "api", detail: "POST /api/deals/aisles" })).toBe(true);
    expect(isAppStep({ name: "api", detail: "POST /api/pantry-inventory/leftovers/settle" })).toBe(true);
    expect(isAppStep({ name: "api", detail: "POST /api/pantry-inventory" })).toBe(false);
    const j = journey([sec(0, "screen_view", "home"), sec(0, "app_opened"), sec(1, "signup"), sec(2, "api", "POST /api/pantry-inventory/prepared-recipes/settle", { status: 200 })]);
    expect(j.hidden).toBe(2);
    expect(j.visits[0].steps.map((s) => s.event.name)).toEqual(["signup", "screen_view"]);
  });

  it("folds quick page-hopping into one group and marks the longest stop", () => {
    const pages = ["collection", "planner", "makeable", "grocery", "flyers"];
    const j = journey([sec(0, "signup"), sec(1, "screen_view", "home"), ...pages.map((page, i) => sec(46 + i, "screen_view", page)), sec(60, "screen_view", "inventory")]);
    const items = visitPath(j.visits[0]);
    expect(items.map((item) => item.kind)).toEqual(["stop", "stop", "group", "stop", "stop"]);
    expect(items[1].longest).toBe(true);
    expect(items[2].steps).toHaveLength(4);
    expect(timeByPage(j.visits[0])[0]).toEqual({ page: "home", ms: 45_000 });
    expect(visitReading(j.visits[0], items)).toBeNull();
    const tour = journey([sec(0, "screen_view", "home"), ...pages.map((page, i) => sec(10 + i, "screen_view", page)), sec(15, "screen_view", "home")]);
    expect(visitReading(tour.visits[0])).toEqual({ key: "tour", count: 5 });
  });

  it("keeps a first win and a pause out of a group, and reads the pause first", () => {
    const j = journey([sec(0, "screen_view", "home"), sec(1, "screen_view", "collection"), sec(2, "recipe_imported"), sec(3, "screen_view", "planner"), sec(4, "screen_view", "home"), sec(600, "screen_view", "planner")]);
    const items = visitPath(j.visits[0]);
    expect(items.every((item) => item.kind === "stop")).toBe(true);
    expect(items[items.length - 1].pauseBefore).toBe(true);
    expect(visitReading(j.visits[0]).key).toBe("paused");
  });

  it("says a length of time in the unit that reads best", () => {
    expect(spanParts(30_000)).toEqual({ unit: "sec", count: 30 });
    expect(spanParts(5 * 60_000)).toEqual({ unit: "min", count: 5 });
    expect(spanParts(3 * 3_600_000)).toEqual({ unit: "hour", count: 3 });
    expect(spanParts(72 * 3_600_000)).toEqual({ unit: "day", count: 3 });
  });
});
