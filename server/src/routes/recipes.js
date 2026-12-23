import { Router } from "express";
import multer from "multer";
import { GoogleGenAI, ApiError } from "@google/genai";
import { prisma } from "../lib/prisma.js";
import { scrapeRecipe, recipeFromFile, parseIngredientText } from "../lib/scrapeRecipe.js";
import { MAX_RECIPE_PHOTOS, RECIPE_PHOTO_TYPES, RECIPE_PROMPT, RECIPE_SCHEMA, readRecipeAnswer } from "../lib/recipeFromPhotos.js";
import { aiLimitFailure, callGemini, takeAiUse } from "../lib/aiLimit.js";
import { estimateFridgeLifeDays } from "../lib/fridgeLife.js";
import { recordUsage } from "../lib/usage.js";
import { fail } from "../lib/i18n.js";
import { readPlate, plateKey } from "../lib/plates.js";
import { MEAL_SLOTS, readHiddenFromMakeable, readMealTypes, readPrepared, suggestForRecipe } from "../lib/mealTypes.js";

export const recipesRouter = Router();

// What a request says about a recipe's meal types, « Plat préparé » flag and « Masquer de
// Faisable » choice, as the columns to write (lib/mealTypes.js). A refusal comes back as
// { error } to answer with. The old single `mealSlot` column is kept as the first of the list,
// so nothing that read it breaks.
function readTypeFields(req) {
  const types = readMealTypes(req.body);
  if (!types.ok) {
    return { error: types.key === "mealTypeRequired" ? fail(req, "mealTypeRequired") : fail(req, "mustBeOneOf", { field: "mealSlots", options: MEAL_SLOTS.join(", ") }) };
  }
  const prepared = readPrepared(req.body.isPrepared);
  if (!prepared.ok) return { error: fail(req, "mustBeOneOf", { field: "isPrepared", options: "true, false" }) };
  const hidden = readHiddenFromMakeable(req.body.hiddenFromMakeable);
  if (!hidden.ok) return { error: fail(req, "mustBeOneOf", { field: "hiddenFromMakeable", options: "true, false" }) };
  return {
    data: {
      ...(types.value !== undefined && { mealSlots: types.value, mealSlot: types.value[0] }),
      ...(prepared.value !== undefined && { isPrepared: prepared.value }),
      ...(hidden.value !== undefined && { hiddenFromMakeable: hidden.value }),
    },
  };
}

// The scraper's English reasons, as messages in the reader's language.
const SCRAPE_REASONS = [
  [/took too long/, "scrape.timeout"],
  [/Couldn't reach this URL \((.*)\)/, "scrape.unreachable", (m) => ({ detail: m[1] })],
  [/Failed to fetch URL \(status (\d+)\)/, "scrape.status", (m) => ({ status: m[1] })],
  [/valid URL/, "scrape.invalidUrl"],
  [/Only http and https/, "scrape.httpOnly"],
  [/Couldn't resolve/, "scrape.unresolved"],
  [/can't be imported/, "scrape.blocked"],
  [/in this file/, "scrape.noDataFile"],
  [/^NO_STRUCTURED_DATA/, "scrape.noData"],
];

function scrapeErrorResponse(req, res, err) {
  const text = String(err.message);
  const reason = text.startsWith("NO_STRUCTURED_DATA") ? "noData" : text.startsWith("FETCH_FAILED") ? "fetch" : null;
  const needsManualEntry = reason != null;
  // A file that isn't .html/.htm/.json: the person's pick, not the server failing.
  if (text.startsWith("UNSUPPORTED_FILE")) return res.status(422).json(fail(req, "scrape.unsupportedFile", undefined, { needsManualEntry: false, reason: "file" }));
  for (const [re, key, vars] of SCRAPE_REASONS) {
    const m = re.exec(text);
    if (m) return res.status(needsManualEntry ? 422 : 502).json(fail(req, key, vars?.(m), { needsManualEntry, reason }));
  }
  return res.status(needsManualEntry ? 422 : 502).json({
    error: text.replace(/^(NO_STRUCTURED_DATA|FETCH_FAILED):\s*/, ""),
    needsManualEntry,
    reason,
  });
}

export function serializeRecipe(recipe) {
  return {
    ...recipe,
    instructions: JSON.parse(recipe.instructions),
    photos: recipe.photos ? JSON.parse(recipe.photos) : [],
    tags: recipe.tags ? JSON.parse(recipe.tags) : [],
    ingredients: recipe.ingredients?.sort((a, b) => a.position - b.position),
  };
}

// GET /api/recipes - list all saved recipes. position sorts first — every
// recipe defaults to position 0, so until something's actually been
// drag-reordered this falls through to createdAt desc (newest first), the
// same order the app has always shown.
recipesRouter.get("/", async (req, res) => {
  const recipes = await prisma.recipe.findMany({
    where: { userId: req.userId },
    include: { ingredients: true },
    orderBy: [{ position: "asc" }, { createdAt: "desc" }],
  });
  res.json(recipes.map(serializeRecipe));
});

// GET /api/recipes/:id
recipesRouter.get("/:id", async (req, res) => {
  const recipe = await prisma.recipe.findFirst({
    where: { id: req.params.id, userId: req.userId },
    include: { ingredients: true },
  });
  if (!recipe) return res.status(404).json(fail(req, "notFound.recipe"));
  res.json(serializeRecipe(recipe));
});

// POST /api/recipes/import { url } - scrape + save a recipe from a URL
recipesRouter.post("/import", async (req, res) => {
  const { url } = req.body;
  if (!url) return res.status(400).json(fail(req, "required", { fields: "url" }));
  let parsed;
  try {
    parsed = await scrapeRecipe(url);
  } catch (err) {
    return importFailed(req, res, err);
  }
  res.status(201).json(await saveImported(req, parsed));
});

// POST /api/recipes/import-file { fileName, text } - "Import from file": a saved recipe
// page (.html/.htm) or schema.org JSON (.json) the browser read as text
// (client/src/components/FilePicker.jsx). Read by the same parser as a link
// (lib/scrapeRecipe.js recipeFromFile -> recipeFromHtml) and saved the same way.
// Its larger body limit (a 2 MB file) is set in index.js.
export const MAX_RECIPE_FILE_CHARS = 2 * 1024 * 1024;
recipesRouter.post("/import-file", async (req, res) => {
  const { fileName, text } = req.body || {};
  if (typeof fileName !== "string" || typeof text !== "string" || !text) {
    return res.status(400).json(fail(req, "required", { fields: "fileName, text" }));
  }
  if (text.length > MAX_RECIPE_FILE_CHARS) return res.status(413).json(fail(req, "scrape.fileTooBig"));
  let parsed;
  try {
    parsed = await recipeFromFile(text, fileName);
  } catch (err) {
    return importFailed(req, res, err);
  }
  res.status(201).json(await saveImported(req, parsed));
});

// POST /api/recipes/from-photos (multipart `photos`, 1 to 4) - reads one recipe from photos of a
// cookbook page or screenshots, with Gemini (lib/recipeFromPhotos.js). It saves nothing and keeps
// no photo: the answer goes to the check screen (client/src/components/RecipePhotoImport.jsx), and
// "Save to Imported" there is POST / with inImported. One reading of the day's limit, however
// many photos. The browser shrinks them first, so the cap here is only a backstop.
const MAX_PHOTO_BYTES = 8 * 1024 * 1024;
const photoUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_PHOTO_BYTES, files: MAX_RECIPE_PHOTOS } }).array("photos", MAX_RECIPE_PHOTOS);

function readPhotos(req, res, next) {
  photoUpload(req, res, (err) => {
    if (!err) return next();
    if (!(err instanceof multer.MulterError)) return next(err);
    if (err.code === "LIMIT_FILE_SIZE") return res.status(413).json(fail(req, "recipePhotos.tooBig"));
    return res.status(400).json(fail(req, "recipePhotos.tooMany", { max: MAX_RECIPE_PHOTOS }));
  });
}

recipesRouter.post("/from-photos", readPhotos, async (req, res) => {
  const files = req.files || [];
  if (files.length === 0) return res.status(400).json(fail(req, "recipePhotos.none"));
  if (files.some((f) => !RECIPE_PHOTO_TYPES.includes(f.mimetype))) return res.status(400).json(fail(req, "recipePhotos.type"));

  // Taken after the checks above, so a request that never reaches Gemini doesn't use one up.
  const use = await takeAiUse(req.userId);
  if (!use.ok) return res.status(429).json(aiLimitFailure(req, use));

  const failed = (status, body, detail = "other") => {
    recordUsage(req.userId, "recipe_import_failed", { detail });
    return res.status(status).json(body);
  };
  try {
    const client = new GoogleGenAI({});
    const response = await callGemini(use, () => client.models.generateContent({
      model: "gemini-3.6-flash",
      contents: [
        ...files.map((f) => ({ inlineData: { data: f.buffer.toString("base64"), mimeType: f.mimetype } })),
        RECIPE_PROMPT,
      ],
      config: { responseMimeType: "application/json", responseJsonSchema: RECIPE_SCHEMA },
    }));
    let answer = null;
    try {
      answer = JSON.parse(response.text);
    } catch {
      // Cut short or not JSON: the same as a page that couldn't be read.
    }
    const recipe = readRecipeAnswer(answer);
    if (!recipe) return failed(422, fail(req, "recipePhotos.unreadable"), "noData");
    res.json({ recipe });
  } catch (err) {
    if (err instanceof ApiError) {
      console.error("Gemini API error:", err.status, err.message);
      if (err.status === 401 || err.status === 403) return failed(502, fail(req, "geminiKey"));
      if (err.status === 429) return failed(429, fail(req, "geminiRate"));
      return failed(502, fail(req, "geminiError", { detail: err.message }));
    }
    console.error("Recipe photo reading failed:", err);
    return failed(500, fail(req, "recipePhotos.failed"));
  }
});

function importFailed(req, res, err) {
  // Why it failed, in one fixed word (lib/usage.js): never the link itself.
  const text = String(err.message);
  const reason = text.startsWith("NO_STRUCTURED_DATA") ? "noData" : text.startsWith("FETCH_FAILED") ? "fetch" : "other";
  recordUsage(req.userId, "recipe_import_failed", { detail: reason });
  return scrapeErrorResponse(req, res, err);
}

// Saves a read recipe to the person's Imported tab: the same save for a link and a file.
async function saveImported(req, parsed) {
  const recipe = await prisma.recipe.create({
    data: {
      userId: req.userId,
      title: parsed.title,
      sourceUrl: parsed.sourceUrl,
      photoUrl: parsed.photoUrl,
      photos: JSON.stringify(parsed.photos || []),
      inImported: true,
      baseServings: parsed.baseServings,
      prepTimeMinutes: parsed.prepTimeMinutes,
      cookTimeMinutes: parsed.cookTimeMinutes,
      fridgeLifeDays: estimateFridgeLifeDays(parsed.ingredients.map((i) => i.name)),
      instructions: JSON.stringify(parsed.instructions),
      ingredients: {
        create: parsed.ingredients.map((ing) => ({
          name: ing.name,
          quantity: ing.quantity,
          unit: ing.unit,
          notes: ing.notes || null,
          group: ing.group || null,
          position: ing.position,
        })),
      },
    },
    include: { ingredients: true },
  });
  recordUsage(req.userId, "recipe_imported", { props: { ingredients: recipe.ingredients.length } });
  return serializeRecipe(recipe);
}

// POST /api/recipes/scrape { url } - reads a recipe link without saving
// anything, for the editor's "Re-import" (which only fills fields that are
// still empty - that merge happens client-side).
recipesRouter.post("/scrape", async (req, res) => {
  const { url } = req.body;
  if (!url) return res.status(400).json(fail(req, "required", { fields: "url" }));
  try {
    const parsed = await scrapeRecipe(url);
    res.json({
      ...parsed,
      fridgeLifeDays: estimateFridgeLifeDays(parsed.ingredients.map((i) => i.name)),
    });
  } catch (err) {
    return scrapeErrorResponse(req, res, err);
  }
});

// POST /api/recipes/suggest-types { recipes: [{ id?, title, ingredients: [{ name }] }] } - what
// the title and ingredients suggest for each: { suggestions: [{ id, slots, prepared }] }. Rules
// only, no AI (lib/mealTypes.js), and it changes nothing: the "sort your recipes" screen and the
// editor show it, and nothing is typed or tagged until the person says so.
recipesRouter.post("/suggest-types", (req, res) => {
  const { recipes } = req.body;
  if (!Array.isArray(recipes)) return res.status(400).json(fail(req, "mustBeArray", { field: "recipes" }));
  res.json({ suggestions: recipes.slice(0, 500).map((r) => ({ id: r?.id ?? null, ...suggestForRecipe({ title: r?.title, ingredients: Array.isArray(r?.ingredients) ? r.ingredients : [] }) })) });
});

// POST /api/recipes/parse-ingredients { text } - splits a pasted ingredient
// list into qty/unit/name/note rows with the importer's own parser.
recipesRouter.post("/parse-ingredients", async (req, res) => {
  const { text } = req.body;
  if (typeof text !== "string") return res.status(400).json(fail(req, "required", { fields: "text" }));
  res.json({ ingredients: parseIngredientText(text.slice(0, 20000)) });
});

// POST /api/recipes - manual entry (fallback when import fails, or add-your-own). With
// `inImported: true` it is a recipe read from photos, checked by the person: it goes to Imported
// instead of the Cookbook, with the same fridge life guess as the other imports.
recipesRouter.post("/", async (req, res) => {
  const { title, photoUrl, photos, notes, sourceUrl, baseServings, prepTimeMinutes, cookTimeMinutes, fridgeLifeDays, instructions, ingredients, tags, inImported } = req.body;
  const imported = inImported === true;

  if (!title || !Array.isArray(ingredients)) {
    return res.status(400).json(fail(req, "required", { fields: "title, ingredients[]" }));
  }
  const typeFields = readTypeFields(req);
  if (typeFields.error) return res.status(400).json(typeFields.error);

  const recipe = await prisma.recipe.create({
    data: {
      userId: req.userId,
      title,
      photoUrl: photoUrl || null,
      photos: JSON.stringify(photos || []),
      notes: notes || null,
      sourceUrl: sourceUrl || null,
      baseServings: baseServings || 4,
      inCookbook: !imported,
      inImported: imported,
      prepTimeMinutes: prepTimeMinutes || null,
      cookTimeMinutes: cookTimeMinutes || null,
      fridgeLifeDays: fridgeLifeDays || (imported ? estimateFridgeLifeDays(ingredients.map((i) => i.name)) : null),
      ...typeFields.data,
      instructions: JSON.stringify(instructions || []),
      ...(Array.isArray(tags) && { tags: JSON.stringify(tags) }),
      ingredients: {
        create: ingredients.map((ing, i) => ({
          name: ing.name,
          quantity: ing.quantity ?? null,
          unit: ing.unit ?? null,
          notes: ing.notes ?? null,
          group: ing.group ?? null,
          position: ing.position ?? i,
        })),
      },
    },
    include: { ingredients: true },
  });

  if (imported) recordUsage(req.userId, "recipe_imported", { props: { ingredients: recipe.ingredients.length } });
  res.status(201).json(serializeRecipe(recipe));
});

// POST /api/recipes/plate { title, mealType, parts: [{ name, kind }] } - the meal maker's plate
// (lib/plates.js): one protein, one starch and vegetables, saved as a recipe with `isPlate` and no
// steps, then planned like any recipe (the browser plans it next). The same foods made again are
// the same recipe: its title follows the language it was made in last, and the meal goes in its
// types. Making it is the person's own save, so an example's mark would come off (a plate never is one).
recipesRouter.post("/plate", async (req, res) => {
  const read = readPlate(req.body);
  if (!read.ok) return res.status(400).json(fail(req, read.key, read.vars));
  const { title, mealType, parts } = read.value;
  const key = plateKey(parts);
  const plates = await prisma.recipe.findMany({ where: { userId: req.userId, isPlate: true }, include: { ingredients: true } });
  const same = plates.find((r) => plateKey(r.ingredients) === key);
  if (same) {
    const mealSlots = same.mealSlots.includes(mealType) ? same.mealSlots : [...same.mealSlots, mealType];
    const recipe = await prisma.recipe.update({
      where: { id: same.id },
      data: { title, mealSlots, mealSlot: mealSlots[0], isExample: false },
      include: { ingredients: true },
    });
    return res.json(serializeRecipe(recipe));
  }
  const recipe = await prisma.recipe.create({
    data: {
      userId: req.userId,
      title,
      isPlate: true,
      inCookbook: false,
      inImported: false,
      baseServings: 4,
      mealSlots: [mealType],
      mealSlot: mealType,
      instructions: "[]",
      tags: JSON.stringify(["plate"]),
      ingredients: { create: parts.map((p, i) => ({ name: p.name, position: i })) },
    },
    include: { ingredients: true },
  });
  res.status(201).json(serializeRecipe(recipe));
});

// PUT /api/recipes/reorder { orderedIds: [id1, id2, ...] } - sets each
// recipe's position to its index in the given order. Registered before
// PUT /:id so "reorder" isn't swallowed as a recipe id.
recipesRouter.put("/reorder", async (req, res) => {
  const { orderedIds } = req.body;
  if (!Array.isArray(orderedIds)) {
    return res.status(400).json(fail(req, "required", { fields: "orderedIds[]" }));
  }
  await prisma.$transaction(
    orderedIds.map((id, position) =>
      prisma.recipe.updateMany({ where: { id, userId: req.userId }, data: { position } })
    )
  );
  res.status(204).send();
});

// PUT /api/recipes/:id - edit a recipe (title, servings, ingredients, instructions)
recipesRouter.put("/:id", async (req, res) => {
  const { title, photoUrl, photos, notes, sourceUrl, baseServings, prepTimeMinutes, cookTimeMinutes, fridgeLifeDays, instructions, ingredients, inCookbook, inImported, tags, categoryId, sharedSeen, onShelf } = req.body;
  const typeFields = readTypeFields(req);
  if (typeFields.error) return res.status(400).json(typeFields.error);

  const { count } = await prisma.recipe.updateMany({
    where: { id: req.params.id, userId: req.userId },
    data: {
      ...(title !== undefined && { title }),
      ...(photoUrl !== undefined && { photoUrl }),
      ...(photos !== undefined && { photos: JSON.stringify(photos) }),
      ...(notes !== undefined && { notes: notes || null }),
      ...(sourceUrl !== undefined && { sourceUrl: sourceUrl || null }),
      ...(baseServings !== undefined && { baseServings }),
      ...(prepTimeMinutes !== undefined && { prepTimeMinutes }),
      ...(cookTimeMinutes !== undefined && { cookTimeMinutes }),
      ...(fridgeLifeDays !== undefined && { fridgeLifeDays }),
      ...(inCookbook !== undefined && { inCookbook }),
      ...(inImported !== undefined && { inImported }),
      ...(tags !== undefined && { tags: JSON.stringify(tags) }),
      ...(categoryId !== undefined && { categoryId }),
      // A friend's recipe stops being New once its card is opened (lib/sharing.js).
      ...(sharedSeen === true && { sharedSeen: true }),
      // A shelf copy kept after cooking ("Did you like it?"): it joins the Recipes page.
      ...(onShelf === false && { onShelf: false }),
      ...typeFields.data,
      ...(instructions !== undefined && { instructions: JSON.stringify(instructions) }),
      // Any save of a recipe is the person's: an example they edit is theirs from now on
      // (lib/examples.js). Reordering (PUT /reorder above) is not an edit and leaves the mark.
      isExample: false,
    },
  });
  if (count === 0) return res.status(404).json(fail(req, "notFound.recipe"));

  if (Array.isArray(ingredients)) {
    await prisma.ingredient.deleteMany({ where: { recipeId: req.params.id } });
    await prisma.ingredient.createMany({
      data: ingredients.map((ing, i) => ({
        recipeId: req.params.id,
        name: ing.name,
        quantity: ing.quantity ?? null,
        unit: ing.unit ?? null,
        notes: ing.notes ?? null,
        group: ing.group ?? null,
        position: ing.position ?? i,
      })),
    });
  }

  const recipe = await prisma.recipe.findFirst({
    where: { id: req.params.id, userId: req.userId },
    include: { ingredients: true },
  });
  res.json(serializeRecipe(recipe));
});

// DELETE /api/recipes/:id
recipesRouter.delete("/:id", async (req, res) => {
  await prisma.recipe.deleteMany({ where: { id: req.params.id, userId: req.userId } });
  res.status(204).send();
});
