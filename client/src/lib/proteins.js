// "What proteins are on sale this week": the Home dashboard's answer, one
// row per kind of meat or fish. Only plain, raw cuts count - a chicken pie,
// breaded fish sticks, sausages or deli meats aren't what you mean by
// "chicken's on sale". Tofu counts as a kind too. Each kind's best buy is its biggest real saving
// (see dealVerdict / dealSavings), then its lowest price per lb.
import { capitalize } from "./groceryList.js";
import { daysLeft, dealSavings, dealVerdict, foldText, frenchProductName, productText, splitBilingual, tilePrice } from "./flyerIngredients.js";
import { parseDateKey } from "./dates.js";
import { getLang, t } from "../i18n/index.js";
import { formatMoney, formatMonthDay, formatWeekday, localizePrice, perUnit } from "../i18n/format.js";

const TOFU = /\btofu\b/;

// One general protein per row on Home, however many specific items the flyers
// have under it. Each has two word lists:
//   re    what a flyer item's name says (whole words, English and French): any
//         of these puts that item under the general protein
//   terms what a recipe's ingredient names are checked for (a part of a word
//         counts; accents don't matter), see recipeUsesProtein below
export const PROTEINS = [
  {
    id: "chicken", get label() { return t("proteins.kinds.chicken"); }, emoji: "🍗",
    // breasts, thighs, drumsticks, wings, whole chicken, cornish hen...
    terms: ["chicken", "poulet", "drumstick", "pilon", "cornish hen"],
    re: /\b(chicken|poulet|cornish hens?|drumsticks?|pilons?|hauts? de cuisses?)\b/,
  },
  {
    id: "beef", get label() { return t("proteins.kinds.beef"); }, emoji: "🥩",
    // ground beef, steaks, roasts, brisket, stewing beef...
    terms: ["beef", "boeuf", "bœuf", "steak", "bifteck", "brisket", "sirloin", "ribeye", "striploin", "contre-filet", "faux-filet"],
    re: /\b(beef|boeuf|bifteck|steaks?|roasts?|roti|sirloin|surlonge|striploin|strip loin|contre-filet|ribeye|faux-filet|brisket|bavette|stewing)\b/,
  },
  {
    id: "pork", get label() { return t("proteins.kinds.pork"); }, emoji: "🐖",
    // pork chops, tenderloin, ground pork, ribs; bacon and ham count in recipes
    terms: ["pork", "porc", "bacon", "jambon", "pancetta", "prosciutto"],
    re: /\b(pork|porc)\b/,
  },
  {
    id: "fish", get label() { return t("proteins.kinds.fish"); }, emoji: "🐟",
    // salmon, cod, tilapia, trout, tuna, haddock, halibut...
    terms: [
      "fish", "poisson", "salmon", "saumon", "trout", "truite", "tilapia", "haddock", "halibut", "fletan", "flétan", "tuna", "thon",
      "cod", "morue", "pollock", "goberge", "mackerel", "maquereau", "sardine", "arctic char", "omble", "swordfish", "espadon", "snapper", "vivaneau",
    ],
    re: /\b(salmon|saumon|trout|truite|tilapia|cod|morue|haddock|aiglefin|sole|halibut|fletan|pollock|goberge|tuna|thon|basa|mackerel|maquereau|sardines?|arctic char|omble|steelhead|swordfish|espadon|snapper|vivaneau|fish|poissons?)\b/,
  },
  {
    id: "seafood", get label() { return t("proteins.kinds.seafood"); }, emoji: "🦐",
    // shrimp, scallops, mussels, lobster, crab, squid, oysters, clams...
    terms: [
      "shrimp", "prawn", "crevette", "scallop", "petoncle", "pétoncle", "mussel", "moule", "lobster", "homard", "crab", "crabe",
      "squid", "calmar", "calamari", "oyster", "huitre", "huître", "clam", "palourde",
    ],
    re: /\b(shrimps?|prawns?|crevettes?|scallops?|petoncles?|mussels?|moules|lobsters?|homards?|crabs?|crabes?|calamari|squid|calmars?|oysters?|huitres?|clams?|palourdes)\b/,
  },
  {
    id: "turkey", get label() { return t("proteins.kinds.turkey"); }, emoji: "🦃",
    terms: ["turkey", "dinde", "dindon"],
    re: /\b(turkey|dinde|dindon)\b/,
  },
  {
    id: "lamb-veal", get label() { return t("proteins.kinds.lamb-veal"); }, emoji: "🐑",
    terms: ["lamb", "agneau", "veal", "veau"],
    re: /\b(lamb|agneau|veal|veau)\b/,
  },
  { id: "tofu", get label() { return t("proteins.kinds.tofu"); }, emoji: "⬜", terms: ["tofu"], re: TOFU },
];

// Which of your recipes use a protein. One function, used by Home (the count in
// the bar) and by Recipes (the protein filter that "See them" opens), so the two
// always agree.
//
// It looks at each ingredient on its own, not at the recipe's text as a whole,
// and skips ingredients that only carry the protein's name as a flavour:
// "fish sauce" isn't fish, "chicken stock" isn't chicken. A recipe with no
// ingredients listed yet falls back to its title and tags.
const foldName = (text) =>
  foldText(text)
    .replace(/œ/g, "oe")
    .replace(/[’‘]/g, "'");

// Condiments, seasonings and stocks: the protein's name is in them, the protein
// isn't. Whole words or phrases, English and French, accents folded.
const SEASONING_RE = new RegExp(
  "(?:^|[^a-z])(?:" +
    [
      // sauces and pastes
      "fish sauce", "sauce (?:de |au |aux )?poissons?", "oyster sauce", "sauce (?:aux? |d')?huitres?", "anchov(?:y|ies) paste",
      "pate d'anchois", "shrimp paste", "pate de crevettes?", "clam juice", "jus de palourdes?", "clamato", "sauce", "salsa",
      // stocks, broths and the cubes and powders made from them
      "stocks?", "broths?", "bouillons?", "consomme", "fond", "fumet", "gravy", "demi-glace", "(?:chicken|poulet|beef|boeuf|fish|poisson|seafood) base",
      "(?:chicken|poulet|beef|boeuf|pork|porc|fish|poisson) (?:powder|poudre)", "(?:poudre|cubes?) (?:de |d')?(?:poulet|boeuf|poisson)", "oxo", "knorr",
      // seasonings and soups
      "seasonings?", "assaisonnements?", "spice mix", "rubs?", "(?:cream|creme) (?:of|de) (?:chicken|poulet)", "soups?", "soupes?",
      // not an animal at all
      "oyster mushrooms?", "pleurotes?",
    ].join("|") +
    ")(?![a-z])"
);

export function isSeasoningIngredient(name) {
  return SEASONING_RE.test(foldName(name));
}

// Whether one ingredient (or title, or tag) is that protein.
export function ingredientIsProtein(name, protein) {
  if (!name) return false;
  const text = foldName(name);
  if (SEASONING_RE.test(text)) return false;
  return protein.terms.some((term) => text.includes(foldName(term)));
}

export function recipeUsesProtein(recipe, protein) {
  if (!recipe || recipe.isPlaceholder) return false;
  const names = (recipe.ingredients || []).map((i) => i?.name).filter(Boolean);
  const texts = names.length > 0 ? names : [recipe.title, ...(recipe.tags || [])].filter(Boolean);
  return texts.some((text) => ingredientIsProtein(text, protein));
}

export function recipesUsingProtein(recipes, protein) {
  return (recipes || []).filter((r) => recipeUsesProtein(r, protein));
}

// Whether an ingredient or product name is tofu, whatever kind: firm,
// extra-firm, silken, "tofu ferme".
export function mentionsTofu(name) {
  return TOFU.test(foldText(name || ""));
}

// Prepared or processed: not a plain cut of meat or fish.
const NOT_RAW = new RegExp(
  "\\b(" +
    [
      "cooked", "cuite?s?", "precooked", "roasted", "rotisserie", "hot", "chaud", "smoked", "fumee?s?", "breaded", "panee?s?", "battered",
      "pie", "pies", "pate", "pates", "tourtiere", "burgers?", "patties", "nuggets?", "croquettes?", "fingers?", "sticks?", "batonnets", "popcorn", "bites?",
      "mock", "simili", "sausages?", "saucisses?", "saucisson", "wieners?", "hot dogs?", "ham", "jambon", "bacon", "deli", "charcuteries?",
      "sliced meats?", "viandes? tranchees?", "salami", "pepperoni", "prosciutto", "lasagna", "lasagne", "pizza", "dinners?", "combos?",
      "platters?", "plateaux?", "soups?", "soupes?", "sauces?", "broth", "bouillon", "gravy", "salads?", "salades?", "sandwich(?:es)?",
      "wraps?", "spread", "canned", "conserve", "flaked", "pouch", "sushi", "wellington", "stuffed", "farcie?s?", "kebabs?", "souvlaki",
      "dumplings?", "noodles?", "pet",
      // Party food and ready dishes, not something to cook a meal from (Matt, Dec 17 2026: a shrimp ring isn't a meal).
      "rings?", "couronnes?", "anneaux?", "cocktail", "fried", "frite?s?", "general tao", "meatballs?", "boulettes", "poke", "cat", "dog", "chien", "chat", "treats?", "gateries", "jerky", "pogo", "rillettes", "creton", "shaved", "emincee?s?", "cold cuts",
    ].join("|") +
    ")\\b"
);

// Tofu is judged on its own: smoked, marinated, pouched or crispy tofu is
// still tofu you can cook with. Only a made dish with tofu in it (a soup, a
// salad, dumplings) or a look-alike is left out.
const TOFU_DISH = new RegExp(
  "\\b(" +
    [
      "soups?", "soupes?", "salads?", "salades?", "sandwich(?:es)?", "wraps?", "dumplings?", "noodles?", "nouilles", "sauces?",
      "sushi", "spread", "pet", "cat", "dog", "chien", "chat", "treats?", "burgers?", "nuggets?",
    ].join("|") +
    ")\\b"
);

export function proteinOf(deal) {
  if (!deal) return null;
  // "bœuf" is "boeuf" here: the ligature isn't an accent, so folding keeps it.
  const text = foldText(`${deal.matchName || ""} ${deal.item || ""}`).replace(/œ/g, "oe");
  if (TOFU.test(text)) return TOFU_DISH.test(text) ? null : PROTEINS.find((p) => p.id === "tofu");
  // Meat and fish are in the meat and seafood aisles; tofu is wherever the
  // store keeps it (produce, dairy, deli), so its aisle doesn't rule it out.
  const meatAisle = !deal.aisle || deal.aisle === "meat" || deal.aisle === "seafood";
  if (!meatAisle) return null;
  if (NOT_RAW.test(text)) return null;
  // The first kind the name says: "pork and beef meatballs" isn't both.
  let best = null;
  for (const p of PROTEINS) {
    const m = p.re.exec(text);
    if (m && (best == null || m.index < best.index)) best = { protein: p, index: m.index };
  }
  return best?.protein ?? null;
}

const VERDICT_RANK = { "stock-up": 3, buy: 2, fair: 1, unknown: 0, skip: -1 };

// The display name: the product without brand or pack words.
export function proteinName(deal) {
  return capitalize(productText(deal) || String(deal.matchName || deal.item || "").toLowerCase());
}

// One entry per kind with something on this week's flyers, in PROTEINS
// order: { protein, best, onSale (the kind's items that are really on
// sale, best first), all (every item, best first) }. `best` is null when
// none is priced.
const rank = (d) => {
  const v = dealVerdict(d);
  const s = dealSavings(d);
  const per = tilePrice(d);
  return {
    verdict: VERDICT_RANK[v?.key] ?? 0,
    pct: s?.pct ?? 0,
    perLb: per?.basis === "lb" ? per.price : Infinity,
  };
};

// Best buy first: the surest verdict, then the biggest saving, then the
// lowest price per lb.
export function compareProteinDeals(a, b) {
  const ra = rank(a);
  const rb = rank(b);
  return rb.verdict - ra.verdict || rb.pct - ra.pct || ra.perLb - rb.perLb;
}

export function proteinsOnSale(deals) {
  const byKind = new Map();
  for (const d of deals || []) {
    if (d.unitPrice == null) continue;
    const p = proteinOf(d);
    if (!p) continue;
    if (!byKind.has(p.id)) byKind.set(p.id, []);
    byKind.get(p.id).push(d);
  }
  return PROTEINS.filter((p) => byKind.has(p.id)).map((protein) => {
    const all = [...byKind.get(protein.id)].sort(compareProteinDeals);
    const onSale = all.filter((d) => dealSavings(d));
    return { protein, best: onSale[0] || null, onSale, all };
  });
}

// The order of the rows on Home (Matt's design). PROTEINS keeps its own order
// for Recipes' protein filter; this is only how the card lists them.
export const PROTEIN_CARD_ORDER = ["chicken", "seafood", "fish", "beef", "pork", "tofu", "turkey", "lamb-veal"];

// How big a deal's saving reads on its pill ("50% off"): the number the
// cards compare when they pick the Best deal, so two pills that read the
// same are a tie.
const shownPct = (deal) => Math.round((dealSavings(deal)?.pct ?? 0) * 100);

// Home's list: a row for each kind that has something to show this week, in
// PROTEIN_CARD_ORDER. A kind with nothing on the flyers, or only prices not
// worth it, has no row at all. `status` says what each has:
//   deal   - something really on sale (`best`, with `onSale` the others)
//   unsure - on a flyer, but nothing to say if it's a good price (tofu has
//            no Quebec average and flyers rarely print a regular price)
// `products` is what opens under a row: the real sales for a deal, the
// priced items we can't judge yet for an unsure kind, best first.
// `bestDeal` is true on one row: the deal whose best buy has the biggest
// real saving (the sale % on its pill), then the lowest price per lb.
export function proteinRows(deals) {
  const found = new Map(proteinsOnSale(deals).map((k) => [k.protein.id, k]));
  const rows = [];
  for (const id of PROTEIN_CARD_ORDER) {
    const protein = PROTEINS.find((p) => p.id === id);
    const k = found.get(id);
    if (k?.best) {
      rows.push({ protein, status: "deal", best: k.best, onSale: k.onSale, products: k.onSale, all: k.all, bestDeal: false });
      continue;
    }
    const unsure = (k?.all || []).filter((d) => dealVerdict(d)?.key === "unknown");
    if (unsure.length > 0) {
      rows.push({ protein, status: "unsure", best: unsure[0], onSale: [], products: unsure, all: k.all, bestDeal: false });
    }
  }
  let winner = null;
  for (const row of rows) {
    if (row.status !== "deal") continue;
    const pct = shownPct(row.best);
    const perLb = rank(row.best).perLb;
    if (!winner || pct > winner.pct || (pct === winner.pct && perLb < winner.perLb)) winner = { row, pct, perLb };
  }
  if (winner) winner.row.bestDeal = true;
  return rows;
}

// The words and numbers a product shows on its card, in the app's language.
// A value the flyers don't really give us is null, and the card leaves it out.
//   name          what it is called, and what goes on the grocery list: in
//                 French the French half of the flyer's name when it gives
//                 one (the Flyers page does the same), else the product's name
//   english       the product's name in English: an item put on the list under
//                 it (before the language changed) still counts as on the list
//   amount, unit  the price, per lb / per L / each (the flyer's own text when
//                 it couldn't be read)
//   off           "50% off"; null when the item isn't a real sale
//   regular       the flyer's regular price on the same footing as the price
//   ends          today, tomorrow, the weekday, or the date after that
//   qc            Quebec's average (Statistics Canada): { text, good }
export function proteinProduct(deal) {
  const p = tilePrice(deal);
  const saving = dealSavings(deal);
  const english = proteinName(deal);
  const french = getLang() === "fr" ? frenchProductName(splitBilingual(deal.item).fr) : null;
  return {
    name: french || english,
    english,
    store: deal.store,
    amount: p ? formatMoney(p.price) : localizePrice(deal.price),
    unit: p ? perUnit(p.basis) : "",
    off: saving ? t("proteins.offPct", { pct: shownPct(deal) }) : null,
    regular: deal.regularPrice && p && deal.unitPrice ? `${formatMoney(deal.regularPrice * (p.price / deal.unitPrice))}${perUnit(p.basis)}` : null,
    ends: endsText(deal.validUntil),
    qc: quebecText(deal),
  };
}

// "today", "tomorrow", then the weekday for the rest of the week, then the
// date. Nothing when the flyer prints no end or it has already ended.
function endsText(validUntil) {
  if (!validUntil) return null;
  const key = String(validUntil).slice(0, 10);
  const days = daysLeft(key);
  if (days == null || days < 0) return null;
  if (days === 0) return t("proteins.endsToday");
  if (days === 1) return t("proteins.endsTomorrow");
  const date = parseDateKey(key);
  return days <= 6 ? formatWeekday(date) : formatMonthDay(date);
}

// How the price sits against Quebec's average, when a matching product has
// one: "−45%", "+12%" or "near average". Green only for the good side.
function quebecText(deal) {
  const pct = deal.baseline?.pct;
  if (pct == null) return null;
  if (pct <= -1) return { text: t("proteins.qcLess", { pct: Math.abs(pct) }), good: true };
  if (pct >= 1) return { text: t("proteins.qcMore", { pct }), good: false };
  return { text: t("proteins.qcNear"), good: false };
}

// The cuts inside a kind, so its pop-up shows breasts together, thighs
// together, and so on (Matt, Dec 17 2026). The first cut whose words the
// name has wins, so the narrower ones come first ("hauts de cuisses" are
// thighs before "cuisses" are legs). A product that names none is "other".
const CUTS = {
  chicken: [
    ["tenders", /\b(tenders?|strips?|lanieres?|aiguillettes?)\b/],
    ["wings", /\b(wings?|ailes?|ailerons?)\b/],
    ["drumsticks", /\b(drumsticks?|pilons?)\b/],
    ["thighs", /\b(thighs?|hauts? de cuisses?)\b/],
    ["legs", /\b(legs?|cuisses?)\b/],
    ["breasts", /\b(breasts?|poitrines?|escalopes?|cutlets?)\b/],
    ["ground", /\b(ground|hache?e?s?)\b/],
    ["whole", /\b(whole|entiers?|cornish|poussins?|poulet de grain|grain-? ?fed chicken)\b/],
  ],
  beef: [
    ["ground", /\b(ground|hache?e?s?)\b/],
    ["stew", /\b(stew(ing)?|ragout|cubes?)\b/],
    ["roasts", /\b(roasts?|roti|rotis|filet mignon|tenderloin)\b/],
    ["steaks", /\b(steaks?|bifteck|bavette|flap|faux-filet|ribeye|sirloin|surlonge|pinwheels?|rosettes?)\b/],
  ],
  pork: [
    ["ground", /\b(ground|hache?e?s?)\b/],
    ["chops", /\b(chops?|cotelettes?)\b/],
    ["tenderloin", /\b(tenderloins?|filets? de porc)\b/],
    ["ribs", /\b(ribs?|cotes?)\b/],
    ["roasts", /\b(roasts?|roti|rotis|shoulder|epaule|loin|longe|picnic|hocks?|jarrets?|osso buco)\b/],
  ],
  fish: [
    ["salmon", /\b(salmon|saumon)\b/],
    ["trout", /\b(trout|truite|steelhead|arctic char|omble)\b/],
    ["tilapia", /\b(tilapia)\b/],
    ["cod", /\b(cod|morue|haddock|aiglefin|pollock|goberge|sole)\b/],
    ["tuna", /\b(tuna|thon)\b/],
  ],
  seafood: [
    ["shrimp", /\b(shrimps?|prawns?|crevettes?)\b/],
    ["scallops", /\b(scallops?|petoncles?)\b/],
    ["mussels", /\b(mussels?|moules)\b/],
    ["lobster", /\b(lobsters?|homards?|crabs?|crabes?)\b/],
  ],
  turkey: [
    ["ground", /\b(ground|hache?e?s?)\b/],
    ["breasts", /\b(breasts?|poitrines?)\b/],
    ["whole", /\b(whole|entiers?|young turkey|jeune dindon)\b/],
  ],
  "lamb-veal": [
    ["lamb", /\b(lamb|agneau)\b/],
    ["veal", /\b(veal|veau)\b/],
  ],
};

export function cutOf(deal, kindId) {
  const text = foldText(`${deal?.matchName || ""} ${deal?.item || ""}`).replace(/œ/g, "oe");
  for (const [id, re] of CUTS[kindId] || []) if (re.test(text)) return id;
  return "other";
}

// A kind's products by cut: [{ id, label, products }], each cut where its
// best product is in the list given (best first), "other" last. One cut, or a
// kind we don't split (tofu), is one section with no label.
export function proteinCuts(products, kindId) {
  const byCut = new Map();
  for (const deal of products || []) {
    const id = cutOf(deal, kindId);
    if (!byCut.has(id)) byCut.set(id, []);
    byCut.get(id).push(deal);
  }
  if (byCut.size <= 1) return [{ id: "all", label: null, products: [...(products || [])] }];
  const cuts = [...byCut.entries()].map(([id, list]) => ({ id, label: t(`proteins.cuts.${id}`), products: list }));
  return [...cuts.filter((c) => c.id !== "other"), ...cuts.filter((c) => c.id === "other")];
}

// Home's card (Matt's pick B, Dec 13 2026): the three biggest savings as
// pictures, then every other kind as a chip. `picks` are rows with a real
// sale, the biggest saving first (the sale % on its pill, then the lowest
// price per lb), at most three; the first is the row marked bestDeal. `rest`
// is every other row (sales that didn't make the three, and kinds we can't
// judge yet), in PROTEIN_CARD_ORDER.
export function proteinPicks(rows, count = 3) {
  const deals = (rows || []).filter((r) => r.status === "deal");
  const picks = [...deals]
    .sort((a, b) => shownPct(b.best) - shownPct(a.best) || rank(a.best).perLb - rank(b.best).perLb)
    .slice(0, count);
  const rest = (rows || []).filter((r) => !picks.includes(r));
  return { picks, rest };
}

// The lowest price a kind has this week, for its chip ("from $2.49/lb"):
// only among its products priced the same way as its best buy, so a pack
// price is never compared with a price per lb.
export function lowestProteinPrice(row) {
  const basis = tilePrice(row.best)?.basis;
  let low = null;
  for (const d of row.products) {
    const p = tilePrice(d);
    if (!p || p.basis !== basis) continue;
    if (!low || p.price < low.price) low = p;
  }
  return low ? `${formatMoney(low.price)}${perUnit(low.basis)}` : localizePrice(row.best.price);
}
