// A recipe read from photos, on its way through the check screen
// (components/RecipePhotoImport.jsx): what the server read as an editable draft, and the
// checked draft as what POST /api/recipes saves.
import { makeLocalId } from "./recipeForm.js";
import { formatRecipeTime } from "./mealSlots.js";
import { formatQuantity, parseQuantityInput, unitLabel } from "./units.js";

export const MAX_RECIPE_PHOTOS = 4; // the server's cap too (server/src/lib/recipeFromPhotos.js)
export const RECIPE_PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
export const RECIPE_PHOTO_EDGE = 2000; // px: small print stays readable, and a page is about 1 MB

export function emptyRow(group = null) {
  return { _id: makeLocalId(), quantity: "", unit: "", name: "", notes: "", group, unsure: false };
}

export function draftFromReading(recipe) {
  return {
    title: recipe.title || "",
    slots: [],
    servings: recipe.baseServings ? String(recipe.baseServings) : "",
    prep: formatRecipeTime(recipe.prepTimeMinutes) || "",
    cook: formatRecipeTime(recipe.cookTimeMinutes) || "",
    // What the page didn't say: its fields are dashed, with a line saying so.
    missing: [!recipe.baseServings && "servings", !recipe.prepTimeMinutes && "prep", !recipe.cookTimeMinutes && "cook"].filter(Boolean),
    rows: recipe.ingredients.map((ing) => ({
      _id: makeLocalId(),
      quantity: ing.quantity != null ? formatQuantity(ing.quantity) : "",
      unit: ing.unit || "",
      name: ing.name,
      notes: ing.notes || "",
      group: ing.group || null,
      unsure: ing.unsure === true,
    })),
    steps: recipe.instructions.map((text) => ({ _id: makeLocalId(), text })),
  };
}

// "2 cups", "3", "" : the amount in front of an ingredient.
export function rowAmount(row) {
  const quantity = parseQuantityInput(row.quantity);
  return [row.quantity.trim(), unitLabel(row.unit, quantity ?? 1)].filter(Boolean).join(" ");
}

// An amount typed as words can't be saved as a number: the row says so instead of losing it.
export function badAmount(row) {
  return row.quantity.trim() !== "" && parseQuantityInput(row.quantity) === null;
}

// "40", "40 min", "1 h", "1 h 15", "1h15", "1.5 h", "2 heures" -> minutes. Empty is null, and
// anything else is NaN.
export function parseMinutes(raw) {
  const text = String(raw ?? "").trim().toLowerCase().replace(/(\d),(\d)/g, "$1.$2");
  if (!text) return null;
  const m = /^(?:(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hours?|heures?)\s*)?(?:(\d+)\s*(?:m|min|mins|minutes?)?)?\.?$/.exec(text);
  if (!m) return NaN;
  return Math.round(Number(m[1] || 0) * 60 + Number(m[2] || 0)) || null;
}

export function parseServings(raw) {
  const text = String(raw ?? "").trim();
  if (!text) return null;
  const n = Number(text);
  return Number.isInteger(n) && n > 0 && n <= 100 ? n : NaN;
}

// What has to be fixed before saving: field names, and "row:<id>" for an ingredient.
export function draftProblems(draft) {
  const named = draft.rows.filter((r) => r.name.trim());
  return [
    !draft.title.trim() && "title",
    Number.isNaN(parseServings(draft.servings)) && "servings",
    Number.isNaN(parseMinutes(draft.prep)) && "prep",
    Number.isNaN(parseMinutes(draft.cook)) && "cook",
    named.length === 0 && "ingredients",
    ...named.filter(badAmount).map((r) => `row:${r._id}`),
  ].filter(Boolean);
}

export function payloadFromDraft(draft) {
  return {
    inImported: true,
    title: draft.title.trim(),
    // No type picked is allowed (the "sort your recipes" sheet asks later); an empty list is not.
    ...(draft.slots.length > 0 && { mealSlots: draft.slots }),
    baseServings: parseServings(draft.servings),
    prepTimeMinutes: parseMinutes(draft.prep),
    cookTimeMinutes: parseMinutes(draft.cook),
    ingredients: draft.rows
      .filter((r) => r.name.trim())
      .map((r, position) => ({
        name: r.name.trim(),
        quantity: parseQuantityInput(r.quantity),
        unit: r.unit || null,
        notes: r.notes.trim() || null,
        group: r.group,
        position,
      })),
    instructions: draft.steps.map((s) => s.text.replace(/\s+/g, " ").trim()).filter(Boolean),
  };
}
