// Family vote: which people can't eat a recipe, from their diet tags (lib/family.js DIET_TAGS).
// The meat, fish and shellfish words are the app's one protein list (lib/proteins.js), so
// "fish sauce" or "chicken stock" never counts as fish or chicken here either.
import { PROTEINS, ingredientIsProtein } from "./proteins.js";
import { foldText } from "./flyerIngredients.js";

const protein = (id) => PROTEINS.find((p) => p.id === id);
const MEATS = ["chicken", "beef", "pork", "turkey", "lamb-veal", "fish", "seafood"].map(protein).filter(Boolean);

const SPICY = /\b(chil[ie]s?|chili flakes|jalapenos?|sriracha|cayenne|harissa|gochujang|sambal|chipotles?|habaneros?|hot sauce|sauce piquante|piments? forts?|flocons de piment|red pepper flakes|thai chil[ie]s?|piri[- ]piri|scotch bonnet)\b/;
const NUTS = /\b(peanuts?|arachides?|cacahuetes?|almonds?|amandes?|walnuts?|cashews?|cajous?|pecans?|pacanes?|pistachios?|pistaches?|hazelnuts?|noisettes?|pine nuts?|pignons?|nuts?)\b/;
const NOT_NUTS = /\b(coconut|noix de coco|nutmeg|muscade|butternut)\b/;
// French "noix" alone is a nut, unless it's coconut or nutmeg.
const NOIX = /\bnoix\b/;

function texts(recipe) {
  if (!recipe || recipe.isPlaceholder) return [];
  const names = (recipe.ingredients || []).map((i) => i?.name).filter(Boolean);
  return names.length > 0 ? names : [recipe.title, ...(recipe.tags || [])].filter(Boolean);
}

const usesAny = (recipe, list) => texts(recipe).some((t) => list.some((p) => ingredientIsProtein(t, p)));
const matches = (recipe, re, not) =>
  texts(recipe).some((t) => {
    const s = foldText(t);
    return re.test(s) && !(not && not.test(s));
  });

const CHECKS = {
  vegetarian: (r) => usesAny(r, MEATS),
  noShellfish: (r) => usesAny(r, [protein("seafood")]),
  noFish: (r) => usesAny(r, [protein("fish")]),
  noPork: (r) => usesAny(r, [protein("pork")]),
  noNuts: (r) => texts(r).some((t) => {
    const s = foldText(t);
    if (NOT_NUTS.test(s)) return false;
    return NUTS.test(s) || NOIX.test(s);
  }),
  noSpicy: (r) => matches(r, SPICY),
};

// Whether a recipe breaks one diet tag.
export function breaksDiet(recipe, tag) {
  return Boolean(CHECKS[tag]?.(recipe));
}

// The people who can't eat a recipe: [{ member, tag, days }]. With `day`, a tag that only holds
// on some days counts only on those days; without it (the ballot) only every-day tags count, so a
// "vegetarian on Mondays" kid doesn't flag every meat dish all week.
export function dietClashes(recipe, members, day = null) {
  const out = [];
  for (const member of members || []) {
    for (const { tag, days } of member.diets || []) {
      const holds = days.length === 0 || (day !== null && days.includes(day));
      if (holds && breaksDiet(recipe, tag)) out.push({ member, tag, days });
    }
  }
  return out;
}
