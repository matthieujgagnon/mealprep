// "What goes where" (components/BinNight.jsx): where a food and its packaging go. This is the ONE
// table for it, written by hand from public Quebec guidance, never asked of an AI:
//
//   Recycling: since January 1 2025 the list is the same everywhere in Quebec (quebec.ca, "Entrée en
//     vigueur du système modernisé de collecte sélective"; the items are named on Montreal's "Quoi
//     mettre dans le bac des matières recyclables"): every container, packaging and printed paper,
//     among them yogurt tubs, milk and juice cartons, cans, jars, glass bottles, egg cartons, bags
//     and wrap, and the foam tray under meat or fish. Containers emptied and rinsed, boxes flattened.
//   Deposit: aluminum drink cans and ready-to-drink plastic bottles (100 ml to 2 L) go back for the
//     deposit, not in the bin (same Montreal page). Cartons and glass stay in the bin until 2027.
//   Compost: food raw, cooked or mouldy, with meat, fish, bones, solid dairy, eggs, bread and pasta;
//     no liquids (soup, milk, juice, coffee) (Montreal's "Quoi déposer dans le bac brun"). Compost
//     rules are each town's own: some refuse meat or dairy, which is what a correction is for.
//
// A rule is a kind (what a correction is saved under), the words that name it, and where it goes.
// The words are read in English: a French name is read through the ingredient names table first
// (`ingredientName(name, "en")`), so no French word is listed here.
import { ingredientName } from "./ingredientDisplay.js";
import { isMealItem } from "./mealItem.js";

// The three bins a person has (and can correct a kind to). "sink" and "deposit" are not bins.
export const BINS = ["compost", "recycling", "garbage"];

// FOOD: first rule that matches wins. `words` are whole words or phrases in the English name;
// `categories` are the item's FoodKeeper category (server lib/foodkeeper.js CATEGORIES).
export const FOOD_RULES = [
  { kind: "other", to: "compost", words: ["peanut butter", "almond butter", "nut butter"] },
  { kind: "dairy", to: "compost", words: ["sour cream", "cream cheese", "ice cream", "yogurt", "cheese", "cheddar", "mozzarella", "parmesan", "feta", "ricotta", "butter"] },
  { kind: "liquid", to: "sink", words: ["milk", "cream", "juice", "broth", "stock", "soup", "oil", "vinegar", "wine", "beer", "soda", "pop", "cola", "water", "kombucha", "cider", "eggnog"], categories: ["Beverages"] },
  { kind: "meat", to: "compost", words: ["chicken", "beef", "pork", "turkey", "lamb", "veal", "ham", "bacon", "sausage", "steak", "fish", "salmon", "tuna", "cod", "shrimp", "seafood"], categories: ["Meat", "Poultry", "Seafood"] },
  { kind: "dairy", to: "compost", words: ["egg", "eggs"], categories: ["Dairy Products & Eggs"] },
  { kind: "produce", to: "compost", categories: ["Produce"] },
  { kind: "bakery", to: "compost", words: ["bread", "bagel", "bun", "tortilla", "pita", "pasta", "rice", "cereal"], categories: ["Baked Goods", "Grains, Beans & Pasta"] },
];
// A food no rule names is still food.
export const FOOD_DEFAULT = { kind: "other", to: "compost" };

// PACKAGING: first rule that matches wins; a food no rule names shows no packaging (loose
// vegetables, a leftover in its own dish). `rinse`: the label says so.
export const PACK_RULES = [
  { kind: "deposit", to: "deposit", words: ["soda", "pop", "cola", "beer", "water", "kombucha", "energy drink"] },
  { kind: "can", to: "recycling", rinse: true, words: ["canned", "tuna", "sardines", "tomato paste", "coconut milk", "condensed milk", "evaporated milk"] },
  { kind: "jar", to: "recycling", rinse: true, words: ["jam", "jelly", "peanut butter", "pickles", "pickle", "salsa", "mayonnaise", "mustard", "olives", "honey", "pasta sauce", "tomato sauce", "relish", "capers", "pesto"] },
  { kind: "bottle", to: "recycling", rinse: true, words: ["oil", "vinegar", "wine", "ketchup", "soy sauce", "dressing", "syrup"] },
  { kind: "tub", to: "recycling", rinse: true, words: ["yogurt", "sour cream", "cottage cheese", "cream cheese", "ice cream", "ricotta", "feta", "hummus", "margarine", "tofu"] },
  { kind: "carton", to: "recycling", rinse: true, words: ["milk", "cream", "juice", "broth", "stock", "soup", "eggnog"] },
  { kind: "eggCarton", to: "recycling", words: ["egg", "eggs"] },
  { kind: "tray", to: "recycling", words: ["chicken", "beef", "pork", "turkey", "lamb", "veal", "steak", "fish", "salmon", "cod", "shrimp", "sausage", "bacon", "ham"], categories: ["Meat", "Poultry", "Seafood"] },
  { kind: "bag", to: "recycling", words: ["bread", "bagel", "bun", "tortilla", "pita", "cheese", "cheddar", "mozzarella", "parmesan", "chips", "frozen", "spinach", "salad", "rice"], categories: ["Baked Goods", "Food Purchased Frozen"] },
  { kind: "box", to: "recycling", words: ["cereal", "crackers", "pasta", "cookies"], categories: ["Grains, Beans & Pasta"] },
];

const english = (name) => ` ${ingredientName(String(name || ""), "en").toLowerCase().replace(/[^a-z]+/g, " ").trim()} `;
// "eggs" for "egg", "tomatoes" for "tomato": a word also matches with s or es after it.
const names = (text, word) => text.includes(` ${word} `) || text.includes(` ${word}s `) || text.includes(` ${word}es `);
const ruleFor = (rules, text, category) =>
  rules.find((rule) => (rule.words || []).some((word) => names(text, word))) || rules.find((rule) => (rule.categories || []).includes(category));

// Where an item's parts go: the food, then its packaging when a rule names one.
//   [{ key, part: "food" | "pack", kind, to, usual, rinse }]
// `key` ("food:meat", "pack:tray") is what a correction is saved under; `fixes` ({ key: bin }) are
// the account's corrections, which win; `usual` is where the table sends it.
export function binParts(item, fixes = {}) {
  const meal = isMealItem(item);
  const text = english(item?.name);
  const food = (!meal && ruleFor(FOOD_RULES, text, item?.category)) || FOOD_DEFAULT;
  const pack = meal ? null : ruleFor(PACK_RULES, text, item?.category);
  const part = (which, rule) => {
    const key = `${which}:${rule.kind}`;
    return { key, part: which, kind: rule.kind, usual: rule.to, to: BINS.includes(fixes?.[key]) ? fixes[key] : rule.to, rinse: Boolean(rule.rinse) };
  };
  return pack ? [part("food", food), part("pack", pack)] : [part("food", food)];
}

// The corrections after a person says where a kind goes in their town: the usual bin takes the
// correction away.
export function withFix(fixes, part, bin) {
  const next = { ...(fixes || {}) };
  if (bin === part.usual) delete next[part.key];
  else next[part.key] = bin;
  return next;
}
