import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { fail } from "../lib/i18n.js";
import { upcomingWhere } from "../lib/upcomingMeals.js";
import { mondayKey, plannedDays, validKey } from "../lib/plannedDates.js";
import { entriesToCopy } from "../lib/copyWeek.js";
import { isMealItem } from "../lib/mealItem.js";
import { photoUrl, realPhoto } from "../lib/itemPhoto.js";
import { liftMark } from "../lib/examples.js";
import { recordUsage } from "../lib/usage.js";

export const plannerRouter = Router();

function serializeEntry(e) {
  return {
    ...e,
    recipe: {
      ...e.recipe,
      instructions: JSON.parse(e.recipe.instructions),
      photos: e.recipe.photos ? JSON.parse(e.recipe.photos) : [],
      tags: e.recipe.tags ? JSON.parse(e.recipe.tags) : [],
    },
  };
}

// A planned meal can only eat from an Inventory item that is a meal (a leftover or a
// prepared meal, lib/mealItem.js), never from an ingredient. The item may already
// have left Inventory (Undo puts it back with the same id), so a link to nothing is
// fine; a link to an item that is not a meal is not.
async function linksToNonMeal(userId, leftoverItemId) {
  if (typeof leftoverItemId !== "string") return false;
  const item = await prisma.pantryInventoryItem.findFirst({ where: { id: leftoverItemId, userId } });
  return !!item && !isMealItem(item);
}

// The photo a planned meal keeps a copy of when it is linked to an Inventory item: the
// item's own photo (null if it has none), or undefined when the item is not in
// Inventory (then whatever copy the entry has stays).
async function photoCopyFor(userId, leftoverItemId) {
  if (typeof leftoverItemId !== "string") return undefined;
  const item = await prisma.pantryInventoryItem.findFirst({ where: { id: leftoverItemId, userId }, select: { imageUrl: true } });
  return item ? realPhoto(item.imageUrl) : undefined;
}

// GET /api/planner?week=YYYY-MM-DD - one week's placements (Monday of that
// week), with recipe details included. `week` is required so the board only
// ever loads a single week at a time.
plannerRouter.get("/", async (req, res) => {
  const { week } = req.query;
  if (!week) {
    return res.status(400).json(fail(req, "required", { fields: "week (YYYY-MM-DD)" }));
  }
  const entries = await prisma.plannerEntry.findMany({
    where: { weekStart: week, userId: req.userId },
    include: { recipe: { include: { ingredients: true } } },
    orderBy: [{ dayOfWeek: "asc" }, { position: "asc" }],
  });
  res.json(entries.map(serializeEntry));
});

// GET /api/planner/upcoming?from=YYYY-MM-DD - every placement from that day
// onward, across all weeks, with recipe details included. The grocery list
// is built from this: one list for every planned meal that hasn't happened.
plannerRouter.get("/upcoming", async (req, res) => {
  const where = upcomingWhere(req.query.from);
  if (!where) return res.status(400).json(fail(req, "required", { fields: "from (YYYY-MM-DD)" }));
  const entries = await prisma.plannerEntry.findMany({
    where: { userId: req.userId, ...where },
    include: { recipe: { include: { ingredients: true } } },
    orderBy: [{ weekStart: "asc" }, { dayOfWeek: "asc" }, { position: "asc" }],
  });
  res.json(entries.map(serializeEntry));
});

// GET /api/planner/dates?from=YYYY-MM-DD&to=YYYY-MM-DD - the days in that
// range (at most 400) that have a planned meal or note, each as
// { date: "YYYY-MM-DD", meals: [{ mealType, title, placeholder, photoUrl,
// isLeftover, prepared }] }. The Planner's month calendar (desktop and phone) draws three
// dashes under each day and shows the meals, with photos, in a preview card.
plannerRouter.get("/dates", async (req, res) => {
  const { from, to } = req.query;
  const first = validKey(from);
  const last = validKey(to);
  if (!first || !last || last < first || last - first > 400 * 86400000) {
    return res.status(400).json(fail(req, "required", { fields: "from, to (YYYY-MM-DD, at most 400 days apart)" }));
  }
  const entries = await prisma.plannerEntry.findMany({
    where: { userId: req.userId, weekStart: { gte: mondayKey(from), lte: to } },
    select: {
      weekStart: true,
      dayOfWeek: true,
      mealType: true,
      isLeftover: true,
      leftoverItemId: true,
      photoUrl: true,
      recipe: { select: { title: true, isPlaceholder: true, photoUrl: true } },
    },
  });
  // The Inventory meals the planned ones eat: they say "prepared meal", not "leftovers",
  // and give their photo live (the entry's own copy is only for when the item is gone).
  const linkedIds = [...new Set(entries.map((e) => e.leftoverItemId).filter(Boolean))];
  const linked = linkedIds.length
    ? await prisma.pantryInventoryItem.findMany({ where: { id: { in: linkedIds }, userId: req.userId }, select: { id: true, isPreparedMeal: true, imageUrl: true } })
    : [];
  res.json(plannedDays(entries, from, to, new Map(linked.map((i) => [i.id, i]))));
});

// POST /api/planner - place a recipe card onto a day + meal slot
// body: { recipeId, weekStart, dayOfWeek (0-6), mealType ("breakfast"|"lunch"|"dinner"), servings?, isLeftover?, alreadyHave?, position?,
//   cookedAt?, leftoverItemId?, photoUrl? } - the last three put a cooked meal or a planned leftover back as it was
//   (Undo), or place Inventory leftovers (the planned meal eats one of their portions); `photoUrl` is the copy of the
//   linked item's photo a planned meal keeps for when the item has left Inventory
plannerRouter.post("/", async (req, res) => {
  const { recipeId, weekStart, dayOfWeek, mealType, servings, isLeftover, alreadyHave, position, cookedAt, leftoverItemId } = req.body;
  let photo = photoUrl(req.body.photoUrl);
  if (photo === false) return res.status(400).json(fail(req, "imageUrlInvalid"));
  if (!recipeId || !weekStart || dayOfWeek === undefined || !mealType) {
    return res
      .status(400)
      .json(fail(req, "required", { fields: "recipeId, weekStart, dayOfWeek, mealType" }));
  }
  // Confirms the recipe being placed is actually this user's own before
  // creating a planner entry that points at it - otherwise a guessed or
  // leaked recipeId from another account could be placed on this planner.
  const recipe = await prisma.recipe.findFirst({ where: { id: recipeId, userId: req.userId } });
  if (!recipe) return res.status(404).json(fail(req, "notFound.recipe"));
  if (await linksToNonMeal(req.userId, leftoverItemId)) return res.status(400).json(fail(req, "notAMeal"));
  // Linked to an Inventory meal: keep a copy of its photo (an Undo that sends the copy it had keeps that one).
  if (photo === undefined || photo === null) photo = (await photoCopyFor(req.userId, leftoverItemId)) ?? photo;
  // Planning a recipe is the person's: an example recipe they plan themselves is theirs from now on
  // (lib/examples.js). The meal made here is not an example.
  await liftMark(prisma, req.userId, { recipeIds: [recipeId] });

  const entry = await prisma.plannerEntry.create({
    data: {
      userId: req.userId,
      recipeId,
      weekStart,
      dayOfWeek,
      mealType,
      servings: servings ?? null,
      isLeftover: isLeftover ?? false,
      alreadyHave: alreadyHave ?? false,
      position: position ?? 0,
      cookedAt: cookedAt ? new Date(cookedAt) : null,
      leftoverItemId: typeof leftoverItemId === "string" ? leftoverItemId : null,
      photoUrl: photo && photo !== "none" ? photo : null,
    },
    include: { recipe: { include: { ingredients: true } } },
  });
  res.status(201).json(serializeEntry(entry));
});

const BLANK_TITLE = "No meal planned";

// Finds or creates the (per-user) placeholder recipe for a given title -
// same isPlaceholder mechanism the old Restaurant/YOLO/N-A cards used.
// Reused by both the plain blank marker and a custom note, so typing the
// same note twice (e.g. "Ordering food") lands on the same underlying
// recipe rather than piling up duplicates.
async function findOrCreatePlaceholderRecipe(userId, title) {
  let recipe = await prisma.recipe.findFirst({ where: { title, isPlaceholder: true, userId } });
  if (!recipe) {
    recipe = await prisma.recipe.create({
      data: {
        userId,
        title,
        isPlaceholder: true,
        inCookbook: false,
        inImported: false,
        instructions: JSON.stringify([]),
      },
    });
  }
  return recipe;
}

// POST /api/planner/blank { weekStart, dayOfWeek, mealType, note? } - mark a
// slot as intentionally empty (no meal planned), or, with a note, as a
// custom non-recipe placement ("sandwich", "ordering food", "at a
// friend's") - reads differently from "haven't gotten to this yet" either
// way. The note becomes the placeholder recipe's title (see
// findOrCreatePlaceholderRecipe above).
plannerRouter.post("/blank", async (req, res) => {
  const { weekStart, dayOfWeek, mealType, note } = req.body;
  if (!weekStart || dayOfWeek === undefined || !mealType) {
    return res.status(400).json(fail(req, "required", { fields: "weekStart, dayOfWeek, mealType" }));
  }

  const title = typeof note === "string" && note.trim() ? note.trim() : BLANK_TITLE;
  const blankRecipe = await findOrCreatePlaceholderRecipe(req.userId, title);

  const entry = await prisma.plannerEntry.create({
    data: { userId: req.userId, recipeId: blankRecipe.id, weekStart, dayOfWeek, mealType, position: 0 },
    include: { recipe: { include: { ingredients: true } } },
  });
  res.status(201).json(serializeEntry(entry));
});

// POST /api/planner/copy-week { fromWeekStart, toWeekStart } - copy last
// week's placements onto a week, into its EMPTY slots only (see
// lib/copyWeek.js): a slot that already has anything is left alone, so it is
// safe to press again. Leftover/already-have flags reset to false on the copy
// - both describe that specific week's fridge/pantry state, not the recipe
// itself. Responds { entries, createdIds }: the whole target week, and which
// of those entries this call made (what the toast's Undo removes).
plannerRouter.post("/copy-week", async (req, res) => {
  const { fromWeekStart, toWeekStart } = req.body;
  if (!fromWeekStart || !toWeekStart) {
    return res.status(400).json(fail(req, "required", { fields: "fromWeekStart, toWeekStart" }));
  }
  const [source, existingTarget] = await Promise.all([
    prisma.plannerEntry.findMany({ where: { weekStart: fromWeekStart, userId: req.userId } }),
    prisma.plannerEntry.findMany({ where: { weekStart: toWeekStart, userId: req.userId } }),
  ]);
  const toCreate = entriesToCopy(source, existingTarget);
  if (toCreate.length > 0) {
    // The copies are the person's own meals, so the recipes they plan again are theirs (lib/examples.js).
    await liftMark(prisma, req.userId, { recipeIds: toCreate.map((e) => e.recipeId) });
    await prisma.plannerEntry.createMany({
      data: toCreate.map((e) => ({
        userId: req.userId,
        weekStart: toWeekStart,
        dayOfWeek: e.dayOfWeek,
        mealType: e.mealType,
        recipeId: e.recipeId,
        servings: e.servings,
        isLeftover: false,
        alreadyHave: false,
        position: e.position,
      })),
    });
  }
  const entries = await prisma.plannerEntry.findMany({
    where: { weekStart: toWeekStart, userId: req.userId },
    include: { recipe: { include: { ingredients: true } } },
    orderBy: [{ dayOfWeek: "asc" }, { position: "asc" }],
  });
  const before = new Set(existingTarget.map((e) => e.id));
  res.status(201).json({
    entries: entries.map(serializeEntry),
    createdIds: entries.filter((e) => !before.has(e.id)).map((e) => e.id),
  });
});

// PUT /api/planner/:id/note { note? } - change what text a blank/custom
// placeholder card shows, by repointing the entry at a different (found or
// created) placeholder recipe - notes live on the placeholder Recipe's
// title, the same mechanism POST /blank uses, so no separate note column
// is needed. An empty/omitted note reverts to the plain "No meal planned"
// blank marker. Declared before PUT /:id below since it's a distinct,
// more specific path - registration order doesn't actually matter here
// (Express only routes a request to the pattern that matches its exact
// segment count), but this keeps the two /:id-shaped routes next to each
// other for readability.
plannerRouter.put("/:id/note", async (req, res) => {
  const { note } = req.body;
  const entry = await prisma.plannerEntry.findFirst({
    where: { id: req.params.id, userId: req.userId },
    include: { recipe: true },
  });
  if (!entry) return res.status(404).json(fail(req, "notFound.plannerEntry"));
  if (!entry.recipe.isPlaceholder) {
    return res.status(400).json(fail(req, "onlyNoteEditable"));
  }

  const title = typeof note === "string" && note.trim() ? note.trim() : BLANK_TITLE;
  const recipe = await findOrCreatePlaceholderRecipe(req.userId, title);

  const updated = await prisma.plannerEntry.update({
    where: { id: entry.id },
    data: { recipeId: recipe.id },
    include: { recipe: { include: { ingredients: true } } },
  });
  res.json(serializeEntry(updated));
});

// PUT /api/planner/:id - move a card (within or across weeks), change
// planned servings, toggle leftovers/already-have, mark it cooked (`cookedAt`,
// a date or null) or link it to Inventory leftovers (`leftoverItemId` or null);
// `photoUrl` keeps the copy of the linked item's photo (or null)
plannerRouter.put("/:id", async (req, res) => {
  const { weekStart, dayOfWeek, mealType, position, servings, isLeftover, alreadyHave, cookedAt, leftoverItemId } = req.body;
  let photo = photoUrl(req.body.photoUrl);
  if (photo === false) return res.status(400).json(fail(req, "imageUrlInvalid"));
  if (await linksToNonMeal(req.userId, leftoverItemId)) return res.status(400).json(fail(req, "notAMeal"));
  // Linking to an Inventory meal copies its photo (when the item is gone, the copy sent, if any, stays).
  if (photo === undefined) photo = await photoCopyFor(req.userId, leftoverItemId);
  const { count } = await prisma.plannerEntry.updateMany({
    where: { id: req.params.id, userId: req.userId },
    data: {
      ...(weekStart !== undefined && { weekStart }),
      ...(dayOfWeek !== undefined && { dayOfWeek }),
      ...(mealType !== undefined && { mealType }),
      ...(position !== undefined && { position }),
      ...(servings !== undefined && { servings }),
      ...(isLeftover !== undefined && { isLeftover }),
      ...(alreadyHave !== undefined && { alreadyHave }),
      ...(cookedAt !== undefined && { cookedAt: cookedAt ? new Date(cookedAt) : null }),
      ...(leftoverItemId !== undefined && { leftoverItemId: typeof leftoverItemId === "string" ? leftoverItemId : null }),
      ...(photo !== undefined && { photoUrl: photo === "none" ? null : photo }),
      // Moving or changing a planned meal is the person's: an example one is theirs from now on.
      isExample: false,
    },
  });
  if (count === 0) return res.status(404).json(fail(req, "notFound.plannerEntry"));
  // Cooking it is the person's too, and makes its recipe theirs (lib/examples.js).
  if (cookedAt) {
    await prisma.recipe.updateMany({
      where: { userId: req.userId, isExample: true, plannerEntries: { some: { id: req.params.id } } },
      data: { isExample: false },
    });
    // "I cooked this", for the Stats journey's first wins (lib/usage.js; only if they share their usage).
    recordUsage(req.userId, "meal_cooked");
  }

  const entry = await prisma.plannerEntry.findFirst({ where: { id: req.params.id, userId: req.userId } });
  res.json(entry);
});

// DELETE /api/planner/:id - remove a card from the planner
plannerRouter.delete("/:id", async (req, res) => {
  await prisma.plannerEntry.deleteMany({ where: { id: req.params.id, userId: req.userId } });
  res.status(204).send();
});
