import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { setLang } from "../i18n/index.js";
import { EXPECTED_MAX_LENGTH, setCurrentPage } from "./feedback.js";
import {
  MAX_PROBLEMS,
  MAX_STEPS,
  clearTrail,
  labelKey,
  noteProblem,
  noteStep,
  openNow,
  readTrail,
  requestPath,
  resetTrailForTests,
  setOpenRecipe,
  trailForSend,
} from "./feedbackTrail.js";
import { labelText, openText, problemText, reportForClaude, stepText, timeline } from "./feedbackTrailText.js";

beforeEach(() => {
  resetTrailForTests();
  clearTrail();
  setLang("en");
  setCurrentPage("home");
});

describe("the limits match the server's", () => {
  const server = readFileSync(new URL("../../../server/src/lib/feedback.js", import.meta.url), "utf8");
  it("the same step, problem and expected limits", () => {
    expect(server).toContain(`export const TRAIL_MAX_STEPS = ${MAX_STEPS};`);
    expect(server).toContain(`export const TRAIL_MAX_PROBLEMS = ${MAX_PROBLEMS};`);
    expect(server).toContain(`export const EXPECTED_MAX_LENGTH = ${EXPECTED_MAX_LENGTH};`);
  });
});

describe("labelKey: a press keeps the app's own words, never a name", () => {
  it("finds a label in either language, with or without its leading mark", () => {
    expect(labelKey("+ Add item")).toBe("inventory.addItem");
    expect(labelKey("Add item")).toMatch(/^inventory\.addItem/);
    expect(labelKey("  Send\n feedback ")).toBe("feedback.menu");
    expect(labelKey("Envoyer un commentaire")).toBe("feedback.menu");
  });
  it("a label with a name in it keeps only its template's key", () => {
    expect(labelKey("Check off Bacon")).toBe("grocery.checkOff");
    expect(labelText("grocery.checkOff")).toBe("Check off …");
  });
  it("anything that isn't the app's words is nothing", () => {
    expect(labelKey("Tante Lucie's tourtière")).toBeNull();
    expect(labelKey("")).toBeNull();
    expect(labelKey("x".repeat(200))).toBeNull();
  });
});

describe("requestPath: a route with no ids and no query", () => {
  it.each([
    ["/grocery/items/ckabc123def456ghi789?x=1", "/grocery/items/:id"],
    ["/recipes/search?q=gâteau de maman", "/recipes/search"],
    ["/pantry/42", "/pantry/:id"],
    ["/recipes/Ma%20Recette", "/recipes/:id"],
    ["/admin/feedback", "/admin/feedback"],
    ["", "/"],
  ])("%s → %s", (path, route) => expect(requestPath(path)).toBe(route));
});

describe("the trail", () => {
  it("keeps the newest steps and problems, and one step for the same page twice", () => {
    noteStep({ kind: "page", page: "grocery" }, 1);
    noteStep({ kind: "page", page: "grocery" }, 2);
    for (let i = 0; i < MAX_STEPS + 3; i++) noteStep({ kind: "tap", key: null, page: "grocery" }, 10 + i);
    for (let i = 0; i < MAX_PROBLEMS + 2; i++) noteProblem({ kind: "crash", name: "TypeError" }, 100 + i);
    const t = readTrail();
    expect(t.steps).toHaveLength(MAX_STEPS);
    expect(t.steps.every((s) => s.kind === "tap")).toBe(true);
    expect(t.problems).toHaveLength(MAX_PROBLEMS);
    expect(t.problems[0]).toMatchObject({ kind: "crash", name: "TypeError", page: "home" });
  });

  it("sends only the parts left on, and what was open", () => {
    noteStep({ kind: "page", page: "planner" }, 1);
    noteProblem({ kind: "request", method: "POST", path: "/grocery/items", status: 500 }, 2);
    setOpenRecipe("ck1");
    const opened = openNow(null);
    expect(opened).toEqual({ page: "home", dialogs: [], recipeId: "ck1" });
    expect(Object.keys(trailForSend({ steps: true, problems: false, open: false }, opened))).toEqual(["steps"]);
    expect(trailForSend({}, opened)).toEqual({ steps: readTrail().steps, problems: readTrail().problems, open: opened });
  });

  it("starts fresh once a feedback is sent", () => {
    noteStep({ kind: "page", page: "planner" }, 1);
    clearTrail();
    expect(readTrail()).toEqual({ steps: [], problems: [] });
  });
});

describe("how the trail reads", () => {
  it("steps, problems and what was open, in English and French", () => {
    expect(stepText({ kind: "page", page: "grocery" })).toBe("Opened Grocery");
    expect(stepText({ kind: "tap", key: "inventory.addItem" })).toBe("Pressed “+ Add item”");
    expect(stepText({ kind: "tap", key: null })).toBe("Pressed a button");
    expect(stepText({ kind: "recipe", id: "a" })).toBe("Opened a recipe card");
    expect(stepText({ kind: "recipe", id: "a" }, { a: "Chicken curry" })).toBe("Opened the recipe “Chicken curry”");
    expect(problemText({ kind: "request", method: "POST", path: "/grocery/items", status: 500 })).toBe("POST /grocery/items failed · the server answered 500");
    expect(problemText({ kind: "request", method: "GET", path: "/pantry", status: 0 })).toBe("GET /pantry got no answer (offline?)");
    expect(problemText({ kind: "slow", method: "GET", path: "/flyers", ms: 9400 })).toBe("GET /flyers took 9 s");
    expect(problemText({ kind: "crash", name: "TypeError" })).toBe("The app stopped (TypeError)");
    expect(openText({ page: "grocery", dialogs: ["inventory.addItem"], recipeId: null })).toBe("Grocery · + Add item");
    setLang("fr");
    expect(stepText({ kind: "tap", key: "inventory.addItem" })).toMatch(/^A appuyé sur « .+ »$/);
  });

  it("puts steps and problems in one list, oldest first", () => {
    const rows = timeline({ steps: [{ kind: "page", page: "home", at: 3 }], problems: [{ kind: "crash", name: "Error", at: 1 }] });
    expect(rows.map((r) => r.problem)).toEqual([true, false]);
  });

  it("Copy for Claude has the words, the details and every line", () => {
    const text = reportForClaude(
      {
        kind: "wrong",
        email: "a@example.com",
        createdAt: "2026-12-18T15:43:00.000Z",
        page: "grocery",
        locale: "fr",
        device: "phone",
        screen: "390x844",
        browser: "Safari 18 on iOS",
        appVersion: "abc",
        message: "It doesn't add",
        expected: "Milk on my list",
        trail: { steps: [{ kind: "page", page: "grocery", at: "2026-12-18T15:42:00.000Z" }], problems: [{ kind: "request", method: "POST", path: "/grocery/items", status: 500, at: "2026-12-18T15:42:30.000Z" }], open: { page: "grocery", dialogs: [], recipeId: null } },
      },
      {}
    );
    expect(text).toContain("Message: It doesn't add");
    expect(text).toContain("Expected: Milk on my list");
    expect(text).toContain("15:42:00 UTC Opened Grocery");
    expect(text).toContain("PROBLEM POST /grocery/items failed");
    expect(text).toContain("Open when sent: Grocery");
  });
});
