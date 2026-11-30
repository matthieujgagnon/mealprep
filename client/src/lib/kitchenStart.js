// "Fill my kitchen" (components/FirstOpen.jsx): the foods the picker offers, and the three
// freshness bands of its last screen.
//
// THE FOODS. One list per place a food is kept (fridge, freezer, pantry), the most common first.
// Each name is the English spelling the ingredient names table knows (lib/ingredientDisplay.txt),
// so the tile shows it in the language of the screen through `ingredientName` and it is never
// translated by hand; kitchenStart.test.js fails for a name the table does not know. The name
// saved to Inventory is this English one whatever the screen's language, as a bought grocery
// item's is (the matcher reads it best), and Inventory shows it in the language shown.

export const KITCHEN_PLACES = ["fridge", "freezer", "pantry"];

export const KITCHEN_FOODS = {
  fridge: [
    "milk", "eggs", "butter", "cheddar", "yogurt", "carrots", "onions", "lettuce",
    "tomatoes", "lemons", "broccoli", "chicken breasts", "ground beef", "bacon", "ham", "ketchup",
    "cream", "mozzarella", "parmesan", "sour cream", "garlic", "celery", "cucumber", "bell peppers",
    "mushrooms", "spinach", "zucchini", "apples", "limes", "sausages", "tofu", "mustard",
    "mayonnaise", "maple syrup", "jam", "feta",
  ],
  freezer: [
    "chicken thighs", "ground beef", "salmon", "shrimp", "frozen peas", "frozen corn", "frozen blueberries", "frozen spinach",
    "bread", "bacon", "sausages", "pork chops", "frozen strawberries", "tortillas", "butter", "chicken breasts",
  ],
  pantry: [
    "spaghetti", "rice", "flour", "sugar", "olive oil", "potatoes", "onions", "garlic",
    "rolled oats", "crushed tomatoes", "chickpeas", "chicken broth", "peanut butter", "honey", "soy sauce", "bread",
    "canned tuna", "lentils", "black beans", "brown sugar", "vegetable oil", "vinegar", "tomato paste", "coconut milk",
    "cornstarch", "almonds", "pasta", "baking powder", "salt", "black pepper",
  ],
};

// How many tiles show before "Show more".
export const KITCHEN_FIRST = 16;

// A picked food is one place and one name: the same food can be in the fridge and the freezer.
export const kitchenKey = (place, name) => `${place}:${name}`;

// The three bands of "How fresh is it?", soonest first. `days` is the use-by the app saves for a
// food the person MOVED into the band (a food left where the app put it keeps the app's own guess).
export const FRESH_BANDS = [
  { id: "first", max: 3, days: 2 },
  { id: "week", max: 7, days: 6 },
  { id: "keeps", max: Infinity, days: null },
];

// Which band a use-by `days` away falls in (no date at all: it keeps).
export function bandOf(days) {
  if (days == null || Number.isNaN(days)) return "keeps";
  return FRESH_BANDS.find((band) => days <= band.max).id;
}

// The band a picked food starts in: where the guess puts it; with no guess, a fridge food goes to
// "this week" (what is in a fridge is rarely good for long) and anything else keeps.
export function startBand(days, place) {
  if (days == null || Number.isNaN(days)) return place === "fridge" ? "week" : "keeps";
  return bandOf(days);
}

// The band after this one, for a tap: first -> week -> keeps -> first.
export function nextBand(id) {
  const at = FRESH_BANDS.findIndex((band) => band.id === id);
  return FRESH_BANDS[(at + 1) % FRESH_BANDS.length].id;
}

// The days until the use-by to save for a food: the app's guess while it sits in the band the
// guess put it in; else the band's own days, and for "keeps" the guess when it was already long,
// else what its place keeps by default (`fallback`: lib/inventoryForm.js fallbackDays).
export function daysToSave({ band, guessDays, fallback }) {
  if (bandOf(guessDays) === band && guessDays != null) return guessDays;
  const own = FRESH_BANDS.find((b) => b.id === band).days;
  return own ?? Math.max(fallback, 8);
}
