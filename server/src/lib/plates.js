// The meal maker's plates (« Composer un repas », client components/MealMaker.jsx): a protein,
// a starch and vegetables picked on their own, saved as a recipe with `isPlate` so the Planner,
// the grocery list and the Inventory matcher treat it like any other meal.

export const PLATE_KINDS = ["protein", "starch", "veg"];
// The planner's meals a plate can go in (the slot it was made from).
export const PLATE_MEALS = ["breakfast", "lunch", "dinner"];
const MAX_PARTS = 12;
const MAX_NAME = 80;
const MAX_TITLE = 160;

// What POST /api/recipes/plate was sent, checked. { ok: true, value: { title, mealType, parts } }
// or { ok: false, key } (an i18n key for `fail`). A plate needs one protein, one starch and at
// least one vegetable (Matt, Dec 1 2026: as many vegetables as he likes).
export function readPlate(body) {
  const { title, mealType, parts } = body || {};
  if (typeof title !== "string" || !title.trim() || !Array.isArray(parts)) return { ok: false, key: "required", vars: { fields: "title, mealType, parts[]" } };
  if (!PLATE_MEALS.includes(mealType)) return { ok: false, key: "mustBeOneOf", vars: { field: "mealType", options: PLATE_MEALS.join(", ") } };
  if (parts.length > MAX_PARTS) return { ok: false, key: "mustBeOneOf", vars: { field: "parts", options: `1-${MAX_PARTS}` } };
  const clean = [];
  for (const part of parts) {
    const name = typeof part?.name === "string" ? part.name.trim().slice(0, MAX_NAME) : "";
    if (!name || !PLATE_KINDS.includes(part?.kind)) return { ok: false, key: "mustBeOneOf", vars: { field: "parts[].kind", options: PLATE_KINDS.join(", ") } };
    if (!clean.some((p) => plateKey([p]) === plateKey([{ name }]))) clean.push({ name, kind: part.kind });
  }
  const count = (kind) => clean.filter((p) => p.kind === kind).length;
  if (count("protein") !== 1 || count("starch") !== 1 || count("veg") < 1) {
    return { ok: false, key: "required", vars: { fields: "parts[]: 1 protein, 1 starch, 1+ veg" } };
  }
  // Protein, starch, then the vegetables, as the plate is read out.
  const order = (p) => PLATE_KINDS.indexOf(p.kind);
  clean.sort((a, b) => order(a) - order(b));
  return { ok: true, value: { title: title.trim().slice(0, MAX_TITLE), mealType, parts: clean } };
}

// One key per set of foods, whatever the order or case: the same plate made twice is one recipe.
export function plateKey(parts) {
  return parts
    .map((p) => String(p.name).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim())
    .sort()
    .join("|");
}
