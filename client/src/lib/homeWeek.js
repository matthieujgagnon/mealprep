// Small rules behind Home's week strip, "To use" and Makeable now cards.

import { foodKey, recipeHave, recipeUsesItem } from "./inventoryMatch.js";
import { isMealItem } from "./mealItem.js";
import { isMakeableMeal } from "./mealSlots.js";

// Home's Makeable now card: every recipe next to your Inventory, with the same
// count as Makeable, the recipe card and the pop-out (lib/inventoryMatch.js
// recipeHave), leaving out the ones with nothing on hand. `ready` has nothing
// missing and `nearly` one or two; both follow the Makeable now rule (meals
// only unless pantry and sides are included). `results` also has the rest, for
// tonight's card ("You have 3 of 5").
export function makeableNow(recipes, kitchen, includeSides) {
  const results = recipes
    .filter((recipe) => !recipe.isPlaceholder)
    .map((recipe) => ({ recipe, ...recipeHave(recipe, kitchen) }))
    .filter((m) => m.totalCount > 0 && m.matchedCount > 0);
  const countable = results.filter((m) => isMakeableMeal(m.recipe, includeSides));
  return {
    results,
    ready: countable.filter((m) => m.missingCount === 0),
    nearly: countable.filter((m) => m.missingCount > 0 && m.missingCount <= 2),
  };
}

// The meal that is "on" right now, for the all-meals week strip: breakfast
// before 10, lunch before 15, supper after. (Planner meal types: the supper
// slot is "dinner".)
export function currentMealType(date = new Date()) {
  const hour = date.getHours();
  if (hour < 10) return "breakfast";
  if (hour < 15) return "lunch";
  return "dinner";
}

// "Use it up" lists everything that expires within this many days (a month),
// soonest first. The card scrolls inside itself when they don't all fit.
export const TO_USE_DAYS = 30;
// "Cook with these" searches recipes for just the soonest few, so a month of
// items doesn't make one long search.
export const TO_USE_COOK = 5;

// How urgent an item is: pink at three days or fewer, yellow up to a week,
// blue after that.
export function useTone(daysLeft) {
  return daysLeft <= 3 ? "pink" : daysLeft <= 7 ? "yellow" : "blue";
}

// The freshness bar: a week's scale, nearly full on the last day.
export function useBarPct(daysLeft) {
  return Math.max(8, Math.min(96, Math.round((1 - daysLeft / 7) * 100)));
}

// "N recipes use two or more of these" / "at least one", under Use it up: how many of
// your recipes use the foods about to expire, by the one matcher (French names and
// varieties count). A meal (a leftover, a prepared meal) is not an ingredient, so it
// is not counted; two items of one food count once.
export function useUpRecipeCounts(recipes, items) {
  const seen = new Set();
  const foods = (items || []).filter((item) => {
    if (isMealItem(item)) return false;
    const key = foodKey(item.name);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  let usesOne = 0;
  let usesTwo = 0;
  for (const recipe of recipes || []) {
    if (recipe.isPlaceholder) continue;
    const used = foods.filter((item) => recipeUsesItem(recipe, item.name)).length;
    if (used >= 1) usesOne += 1;
    if (used >= 2) usesTwo += 1;
  }
  return { usesOne, usesTwo };
}

// Meals about to expire (this many days or fewer) come first in "Use it up": a
// leftover or a prepared meal is ready to eat.
export const LEFTOVERS_FIRST_DAYS = 3;

// The items to show in "Use it up": meals about to expire first, then soonest
// first, only those not yet past their date and inside the window.
// { shown, soonest } (soonest is the few that "Cook with these" searches for:
// ingredients, not meals).
export function toUseItems(items, daysUntil) {
  const first = (i) => (isMealItem(i) && daysUntil(i.expiresAt) <= LEFTOVERS_FIRST_DAYS ? 1 : 0);
  const shown = (items || [])
    .filter((i) => i.expiresAt && daysUntil(i.expiresAt) >= 0 && daysUntil(i.expiresAt) <= TO_USE_DAYS)
    .sort((a, b) => first(b) - first(a) || new Date(a.expiresAt) - new Date(b.expiresAt));
  return { shown, soonest: shown.filter((i) => !isMealItem(i)).slice(0, TO_USE_COOK) };
}

// "Next week: 5 planned →", on Home's week strip and the Planner: when nothing is planned
// for the rest of this week after today but next week has meals (signing up on a Sunday puts
// most of the example week there, and anyone planning on a Sunday ends up the same way), so
// the planned week is one tap away instead of looking empty. `thisWeek` is this week's
// meals, `todayIndex` today (Monday = 0), `nextWeekCount` how many next week has. Resolves
// with the count to show, or 0 for no pill.
export function nextWeekNudge(thisWeek, todayIndex, nextWeekCount) {
  if (!(nextWeekCount > 0)) return 0;
  return (thisWeek || []).some((e) => e.dayOfWeek > todayIndex) ? 0 : nextWeekCount;
}
