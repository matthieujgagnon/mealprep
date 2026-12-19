import { dict } from "../i18n/index.js";
import { getCurrentPage } from "./feedback.js";

// The last few minutes of this visit, so a feedback says WHAT happened and not only
// where (Matt, Dec 18 2026). Kept in this browser tab only (sessionStorage, gone
// when the tab closes) and sent only with a feedback, when the person presses Send;
// the Feedback form lists it and has a switch to leave each part out.
//
//  - steps:    the pages opened, the buttons pressed, the recipe cards opened
//  - problems: a request the server refused or that never arrived, a crash, a load
//              slower than SLOW_MS
//  - open:     at Send, the pop-ups that were open and the recipe card on screen
//
// Never what anyone typed. A button is kept by the i18n KEY of its label
// ("grocery.addItem"), only when the label is one of the app's own words
// (labelKey); a label holding a name ("Check off Bacon") keeps only the words
// around the name, and a label that isn't the app's words keeps nothing. A request
// keeps its method, its route with every id as ":id" and no query (requestPath),
// and its status. A crash keeps the error's name, never its text. A recipe is kept
// by its id; only the admin Feedback inbox shows its title.
// The server checks all of it again (server/src/lib/feedback.js cleanTrail).

export const MAX_STEPS = 15;
export const MAX_PROBLEMS = 5;
export const SLOW_MS = 8000;
const STORAGE_KEY = "mealprep-feedback-trail";

const empty = () => ({ steps: [], problems: [] });
let trail = null;
let openRecipeId = null;

function store() {
  try {
    return typeof sessionStorage !== "undefined" ? sessionStorage : null;
  } catch {
    return null;
  }
}

function load() {
  if (trail) return trail;
  trail = empty();
  try {
    const saved = JSON.parse(store()?.getItem(STORAGE_KEY) || "null");
    if (saved && Array.isArray(saved.steps) && Array.isArray(saved.problems)) trail = { steps: saved.steps.slice(-MAX_STEPS), problems: saved.problems.slice(-MAX_PROBLEMS) };
  } catch {
    // a broken copy: start again
  }
  return trail;
}

function save() {
  try {
    store()?.setItem(STORAGE_KEY, JSON.stringify(trail));
  } catch {
    // no room or no storage: the trail still lives in memory
  }
}

// One step: { kind: "page", page } | { kind: "tap", key, page } | { kind: "recipe", id }.
export function noteStep(step, now = Date.now()) {
  const t = load();
  const last = t.steps[t.steps.length - 1];
  // The same page twice in a row (a re-render, StrictMode) is one step.
  if (step.kind === "page" && last?.kind === "page" && last.page === step.page) return;
  t.steps = [...t.steps, { ...step, at: now }].slice(-MAX_STEPS);
  save();
}

// One problem: { kind: "request", method, path, status } | { kind: "slow", method, path, ms }
// | { kind: "crash", name }.
export function noteProblem(problem, now = Date.now()) {
  const t = load();
  t.problems = [...t.problems, { ...problem, page: getCurrentPage(), at: now }].slice(-MAX_PROBLEMS);
  save();
}

export function readTrail() {
  const t = load();
  return { steps: [...t.steps], problems: [...t.problems] };
}

// After a feedback is sent, the next one starts fresh.
export function clearTrail() {
  trail = empty();
  save();
}

export function resetTrailForTests() {
  trail = null;
  openRecipeId = null;
}

// App.jsx says which recipe card is open (null when none), for "what was open".
export function setOpenRecipe(id) {
  openRecipeId = typeof id === "string" && id ? id : null;
}

// A request's route with no ids and no query: "/grocery/items/ck9x…?q=lait" →
// "/grocery/items/:id". A part that is a number, a long code (cuid, uuid) or not a
// plain lower-case word is ":id", so nothing a person typed can be in it.
export function requestPath(path) {
  const bare = String(path ?? "").split(/[?#]/)[0];
  const parts = bare
    .split("/")
    .filter(Boolean)
    .slice(0, 6)
    .map((part) => (/^[a-z][a-z-]{0,29}$/.test(part) ? part : ":id"));
  return `/${parts.join("/")}`;
}

// The app's own words, both languages, by text: { exact: Map(text → key), templates:
// [{ re, key }] } for the labels with a {name} in them. Built once, on first use.
let words = null;
function appWords() {
  if (words) return words;
  const exact = new Map();
  const templates = [];
  const walk = (node, path) => {
    if (typeof node === "string") {
      const text = clean(node);
      if (!text || text.length > 80) return;
      // A plural ({ one, other }) counts as its own key.
      const key = path.replace(/\.(one|other|few|many|zero|two)$/, "");
      if (/\{\w+\}/.test(text)) {
        const parts = text.split(/\{\w+\}/);
        // "{count} / {max}", "{a} and {b}": too little of ours to tell what was pressed.
        if (parts.join("").replace(/[^\p{L}]/gu, "").length < 5) return;
        const re = new RegExp(`^${parts.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("(.{1,60}?)")}$`, "u");
        templates.push({ re, key });
      } else if (!exact.has(text)) exact.set(text, key);
      return;
    }
    if (node && typeof node === "object") for (const [k, v] of Object.entries(node)) walk(v, path ? `${path}.${k}` : k);
  };
  walk(dict("fr"), "");
  walk(dict("en"), "");
  words = { exact, templates };
  return words;
}

function clean(text) {
  return String(text ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

// The i18n key of a label when it is the app's own words, else null.
export function labelKey(label) {
  const text = clean(label);
  if (!text || text.length > 120) return null;
  const { exact, templates } = appWords();
  // A leading or trailing mark ("+ Add item", "✓ Done", "Next →") is not a word.
  const bare = text.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}?!.…]+$/gu, "");
  const hit = exact.get(text) ?? exact.get(bare);
  if (hit) return hit;
  for (const { re, key } of templates) if (re.test(text) || re.test(bare)) return key;
  return null;
}

const PRESSABLE =
  'button, a[href], summary, input[type="checkbox"], input[type="radio"], [role="button"], [role="checkbox"], [role="radio"], [role="tab"], [role="switch"], [role="menuitem"], [role="option"]';

const OPENS_FEEDBACK = new Set(["feedback.menu", "feedback.reportProblem"]);

// The label a press would be read out with: its aria-label, else its words.
function labelOf(el) {
  return el.getAttribute("aria-label") || el.labels?.[0]?.textContent || el.textContent || "";
}

// Starts listening for presses and crashes the page itself reports. Returns a stop.
export function startTrail(doc = typeof document !== "undefined" ? document : null, win = typeof window !== "undefined" ? window : null) {
  if (!doc || !win) return () => {};
  const onClick = (e) => {
    const el = e.target?.closest?.(PRESSABLE);
    // The Feedback form's own buttons are not part of what happened.
    if (!el || el.closest(".riso-feedback-layer")) return;
    const key = labelKey(labelOf(el));
    // Opening the form itself is not part of what happened.
    if (OPENS_FEEDBACK.has(key)) return;
    noteStep({ kind: "tap", key, page: getCurrentPage() });
  };
  const onError = (e) => noteProblem({ kind: "crash", name: errorName(e?.error) });
  const onRejection = (e) => {
    // A refused request is already noted by api.js; this is anything else.
    if (e?.reason && typeof e.reason.status === "number") return;
    noteProblem({ kind: "crash", name: errorName(e?.reason) });
  };
  doc.addEventListener("click", onClick, true);
  win.addEventListener("error", onError);
  win.addEventListener("unhandledrejection", onRejection);
  return () => {
    doc.removeEventListener("click", onClick, true);
    win.removeEventListener("error", onError);
    win.removeEventListener("unhandledrejection", onRejection);
  };
}

function errorName(error) {
  const name = String(error?.name ?? "");
  return /^[A-Za-z][A-Za-z0-9_$.-]{0,59}$/.test(name) ? name : "Error";
}

// What was open when the form opened: the pop-ups (by their label's key, the Feedback
// form left out) and the recipe card.
export function openNow(doc = typeof document !== "undefined" ? document : null) {
  const dialogs = [];
  if (doc) {
    for (const el of doc.querySelectorAll('[role="dialog"][aria-label], [role="alertdialog"][aria-label]')) {
      if (el.closest(".riso-feedback-layer")) continue;
      const key = labelKey(el.getAttribute("aria-label"));
      if (key && !dialogs.includes(key)) dialogs.push(key);
    }
  }
  return { page: getCurrentPage(), dialogs: dialogs.slice(0, 5), recipeId: openRecipeId };
}

// What goes with a feedback, given the form's three switches.
export function trailForSend({ steps = true, problems = true, open = true } = {}, opened = openNow()) {
  const t = readTrail();
  const out = {};
  if (steps) out.steps = t.steps;
  if (problems) out.problems = t.problems;
  if (open) out.open = opened;
  return out;
}
