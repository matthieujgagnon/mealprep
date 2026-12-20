// Home's "Getting started" card: four first steps that tick themselves from
// what the person has done. Only the person's own things count (an example
// row, `isExample`, or a placeholder recipe never ticks a step), so the card
// stays until the account is really in use.
import { isHintDismissed, dismissHint } from "./hints.js";

export const GETTING_STARTED_KEY = "getting-started";
const GROCERY_OPENED_PREFIX = "mealprep-grocery-opened";

// Where each step's Go button leads (the App tab id).
export const GETTING_STARTED_STEPS = [
  { id: "food", tab: "inventory" },
  { id: "recipes", tab: "collection" },
  { id: "plan", tab: "planner" },
  { id: "grocery", tab: "grocery" },
];

export const RECIPES_GOAL = 3;

export function ownRecipeCount(recipes = []) {
  return recipes.filter((r) => !r.isExample && !r.isPlaceholder).length;
}

// { food, recipes, plan, grocery } -> true when done.
export function gettingStartedDone({ pantryInventory = [], recipes = [], plannerEntries = [], groceryOpened = false }) {
  return {
    food: pantryInventory.some((item) => !item.isExample),
    recipes: ownRecipeCount(recipes) >= RECIPES_GOAL,
    // A "Nothing planned" marker is not a plan.
    plan: plannerEntries.some(
      (e) => !e.isExample && !e.recipe?.isExample && !(e.recipe?.isPlaceholder && e.recipe?.title === "No meal planned")
    ),
    grocery: Boolean(groceryOpened),
  };
}

export function allDone(done) {
  return GETTING_STARTED_STEPS.every((step) => done[step.id]);
}

export function hasOpenedGrocery(userId) {
  try {
    return localStorage.getItem(`${GROCERY_OPENED_PREFIX}-${userId}`) === "1";
  } catch {
    return false;
  }
}

export function markGroceryOpened(userId) {
  try {
    localStorage.setItem(`${GROCERY_OPENED_PREFIX}-${userId}`, "1");
  } catch {
    // best-effort, like the hint strips
  }
}

export const isGettingStartedHidden = (userId) => isHintDismissed(userId, GETTING_STARTED_KEY);
export const hideGettingStarted = (userId) => dismissHint(userId, GETTING_STARTED_KEY);
