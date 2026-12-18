// The Flyers page shows one card per ingredient, not one row per flyer
// item: "Bananas" with Metro's, Super C's and Maxi's prices side by side.
// This turns a week of flyer rows (GET /api/deals) into those ingredients
// (Riso Flyers v4 handoff): the English half of a bilingual name, without
// brand, size or filler words, decides which ingredient a product is.
import { canonicalize, capitalize } from "./groceryList.js";
import { splitBilingual } from "./bilingual.js";
import { daysBetween, quebecDay } from "./quebecDay.js";
import { dict, getLang, locale, t } from "../i18n/index.js";
import { formatDayRange, localizePrice } from "../i18n/format.js";

export { splitBilingual };

// Store and national brands, as they start a product name.
const BRANDS = [
  "president's choice", "presidents choice", "pc", "no name", "sans nom", "selection", "irresistibles", "irresistible",
  "compliments", "our finest", "great value", "kirkland signature", "kirkland", "maple leaf", "olymel", "lafleur",
  "schneiders", "lactantia", "natrel", "quebon", "oikos", "danone", "activia", "liberte", "iogo", "yoplait", "kraft",
  "heinz", "barilla", "catelli", "tropicana", "oasis", "del monte", "dole", "mccain", "kelloggs", "kellogg's",
  "christie", "dempsters", "dempster's", "villaggio", "bonduelle", "green giant", "clover leaf", "hellmanns",
  "hellmann's", "black diamond", "cracker barrel", "saputo", "armstrong", "campbells", "campbell's", "philadelphia",
  "becel", "sealtest", "tostitos", "doritos", "lays", "lay's", "ruffles", "quaker", "st-hubert", "black label",
  "blue menu", "mieux-etre", "mieux-être", "belsoy", "bubly", "lindt", "boreale", "boréale", "nestle", "nestlé",
  "general mills", "post", "ben's original", "uncle ben's", "dare", "leclerc", "vachon", "ziggy's",
  "prix club", "porc nagano", "benny & co.", "benny & co", "rachel's", "c'est pret! a cuire", "c'est pret!", "ricardo", "la cage",
  "high liner", "seaquest", "marina del rey", "maple leaf prime", "natural selections", "exceldor", "fontaine sante",
  "famille fontaine", "8 acres", "stefano", "lesters", "paysan", "gusta", "swanson", "blue water", "dalisa", "foppen",
  "ocean pier", "mastro", "papille", "pogo", "pc menu bleu", "menu bleu", "pc blue menu", "gaspesien", "irresistible artisan",
  "metrogo!", "metrogo", "unisoya", "ferme des voltigeurs", "mere michel", "hygrade", "furca", "plaisirs gastronomiques",
  "sterling silver", "l. fortin", "secret gourmand", "la boucanerie", "fumoirs gosselin", "cook's", "arahova", "mamzells",
  "delices du marche", "farmer's market", "market cuts", "coupes du marche", "grizzly", "catch of the day", "prise du jour", "naturally imperfect", "odd looking", "compliments", "selection",
];
// Longest first, so "maple leaf prime" goes before "maple leaf" can.
const BRAND_RE = new RegExp(
  `(^|\\s)(${[...BRANDS].sort((a, b) => b.length - a.length).map((b) => b.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?=\\s|$)`,
  "g"
);

// Words that describe the pack or the grade, not the ingredient.
const FILLER = new Set([
  "fresh", "organic", "large", "jumbo", "small", "medium", "mini", "premium", "select", "selected", "assorted",
  "variety", "varieties", "value", "family", "club", "pack", "package", "bag", "box", "tray", "each", "bonus",
  "boneless", "skinless", "extra", "lean", "regular", "original", "classic", "new", "imported", "product", "of",
  "mixed", "organic", "halal", "econo", "economic", "format",
]);

const SIZE_WORD = /^(\d+([.,]\d+)?)(g|kg|ml|l|lb|lbs|oz|ct|pk|x)?$/;

// French words that dress up a product name without naming it, dropped
// from the ends of the French name ("Fraises fraîches" -> "Fraises").
const FILLER_FR = new Set([
  "frais", "fraiche", "fraiches", "biologique", "biologiques", "bio", "format", "familial", "economique", "paquet",
  "sac", "boite", "gros", "grosse", "assortis", "assorties", "varies", "variees", "selectionnes", "selectionnees",
  "produit", "de", "du", "des", "d", "a", "au", "aux", "et", "ou", "en",
]);
// A unit on its own, after its number ("1 lb", "500 g", "12 un.").
const UNIT_WORD = /^(g|kg|ml|l|lb|lbs|oz|ct|pk|un\.?|unites?)$/;
const foldWord = (w) => w.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9'%.-]/g, "");

// The French half of a product name as a card title: "Poitrines de poulet
// désossées Maple Leaf, 500 g" -> "Poitrines de poulet désossées". Brands,
// sizes and the pack go; the words keep their accents.
export function frenchProductName(text) {
  if (!text) return null;
  const raw = String(text).normalize("NFC").split(/[,([]/)[0].replace(/[®™*]/g, " ");
  // Flyers that shout ("BŒUF HACHÉ") go to lower case; others keep their
  // capitals ("saumon de l'Atlantique").
  const base = raw === raw.toUpperCase() ? raw.toLowerCase() : raw;
  // Folding keeps one letter per precomposed letter, so a brand found in the
  // folded text sits at the same place in the real one.
  const folded = base.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  let kept = base;
  if (folded.length === base.length) {
    const chars = base.split("");
    for (const m of folded.matchAll(BRAND_RE)) {
      const start = m.index + m[1].length;
      for (let i = start; i < start + m[2].length; i++) chars[i] = " ";
    }
    kept = chars.join("");
  }
  const words = kept.split(/\s+/).filter((w) => w && !SIZE_WORD.test(foldWord(w)) && !UNIT_WORD.test(foldWord(w)));
  while (words.length && FILLER_FR.has(foldWord(words[0]))) words.shift();
  while (words.length && FILLER_FR.has(foldWord(words[words.length - 1]))) words.pop();
  const name = words.join(" ").trim();
  return name ? name[0].toUpperCase() + name.slice(1) : null;
}

// A deal's name in the language shown, as the server cleaned it (one
// language, sentence case, no brand or size: server/src/lib/dealNames.js),
// or the flyer's own half for a deal without one.
export function dealName(deal) {
  const label = deal?.label;
  if (label) return (getLang() === "fr" ? label.fr : label.en) || label.en || label.fr;
  const halves = splitBilingual(deal?.item || "");
  return (getLang() === "fr" && halves.fr) || halves.en;
}

// Its size as a tag ("10 lb bag", « Sac de 10 lb »), or null.
export function dealSize(deal) {
  const size = deal?.label?.size;
  return size ? (getLang() === "fr" ? size.fr : size.en) : null;
}

// The brand a flyer product carries, as the flyer writes it ("Maple Leaf
// bacon, 375 g" -> "Maple Leaf"), or null. Flyer rows have no brand field of
// their own, so it's read from the name against the known brands above. A
// brand in capitals or all lower case is written in the usual capitals.
export function brandOf(deal) {
  // Punctuation becomes a space (same length), so "Maple Leaf, 500 g" reads
  // as a brand followed by a space.
  const raw = String(deal?.item || "").normalize("NFC").replace(/[®™*,()[\]]/g, " ");
  if (!raw.trim()) return null;
  const folded = raw.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const m = folded.matchAll(BRAND_RE).next().value;
  if (!m) return null;
  const start = m.index + m[1].length;
  // Folding keeps one letter per precomposed letter, so the brand sits at the
  // same place in the real text (and keeps its accents).
  let brand = folded.length === raw.length ? raw.slice(start, start + m[2].length) : m[2];
  if (brand === brand.toUpperCase() || brand === brand.toLowerCase()) {
    brand = brand
      .toLowerCase()
      .split(" ")
      .map((w) => (w.length <= 2 ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1)))
      .join(" ");
  }
  return brand.trim() || null;
}

// The words that name the product: "Maple Leaf bacon, 375 g" -> "bacon".
export function productText(deal) {
  const { en } = splitBilingual(deal.matchName || deal.item);
  return en
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .split(/[,([]/)[0]
    // "chicken tournedos with bacon" is chicken tournedos.
    .split(/\s(?:with|avec)\s/)[0]
    .replace(/[®™*]/g, "")
    .replace(BRAND_RE, " ")
    .split(/\s+/)
    .map((w) => w.replace(/[^a-z0-9'%.-]/g, ""))
    .filter((w) => w && !FILLER.has(w) && !SIZE_WORD.test(w))
    .join(" ")
    .trim();
}

// Words the grocery list drops ("cooked chicken" is chicken to buy for a
// recipe) but that make another product on a flyer: hot cooked chicken
// isn't raw chicken, chicken breast strips aren't breasts.
const KEEP_WORDS = new Set(["cooked", "roasted", "strip", "strips"]);

export function ingredientKeyOf(deal) {
  const text = productText(deal);
  const core = canonicalize(text).core;
  if (!core) return text || String(deal.item || "").toLowerCase();
  if (!text.split(" ").some((w) => KEEP_WORDS.has(w))) return core;
  // Back in the name's own order: "chicken breast strips" -> "chicken
  // breast strip", "hot cooked chicken" -> "hot cooked chicken".
  const coreWords = core.split(" ");
  const ordered = [];
  for (const w of text.split(" ")) {
    if (KEEP_WORDS.has(w)) ordered.push(w.replace(/s$/, ""));
    else {
      const one = canonicalize(w).core;
      if (one && coreWords.includes(one) && !ordered.includes(one)) ordered.push(one);
    }
  }
  return ordered.join(" ") || core;
}

// Products whose last word isn't the ingredient: peanut butter isn't
// butter, ice cream isn't cream.
const COMPOUNDS = new Set([
  "peanut butter", "almond butter", "apple butter", "ice cream", "sour cream", "cream cheese", "whipped cream",
  "green onion", "spring onion", "sweet potato", "coconut milk", "almond milk", "oat milk", "soy milk", "rice milk",
  "chocolate milk", "hot dog", "corn dog", "ground beef", "ground pork", "ground chicken", "ground turkey",
  "fish stick", "potato chip", "corn chip", "tortilla chip", "chocolate chip", "maple syrup", "pancake syrup",
  "soy sauce", "hot sauce", "tomato sauce", "pasta sauce", "fish sauce", "bell pepper", "chili pepper",
  "black pepper", "egg noodle", "rice noodle", "rice cake", "fruit cake", "cup cake", "pound cake",
  "orange juice", "apple juice", "grape juice", "cranberry juice", "lemon juice", "lime juice", "tomato juice",
  "cider vinegar", "wine vinegar", "olive oil", "canola oil", "vegetable oil", "coconut oil", "sesame oil",
]);

function isCompound(key) {
  const words = key.split(" ");
  for (let i = 0; i < words.length - 1; i++) {
    if (COMPOUNDS.has(`${words[i]} ${words[i + 1]}`)) return true;
  }
  return false;
}

// Foods that make another product of whatever follows them: pizza
// bagels aren't bagels, chicken burgers aren't burgers.
const FOOD_WORDS = new Set([
  "pizza", "chicken", "beef", "pork", "turkey", "veal", "ham", "fish", "salmon", "tuna", "shrimp", "egg",
  "potato", "cheese", "chocolate", "cookie", "cake", "pie", "ice", "apple", "banana", "carrot", "pumpkin",
]);

// Words that make another product of the food after them: mock chicken,
// hot cooked chicken and boiling chicken aren't chicken to roast.
const NO_MERGE = new Set([
  "mock", "cooked", "hot", "roasted", "rotisserie", "breaded", "battered", "smoked", "marinated", "seasoned", "boiling",
  "stuffed", "precooked", "plant-based", "plant", "vegan", "meatless", "crispy", "fried", "pulled", "bbq", "glazed",
]);

// "maple bacon" joins "bacon" when plain bacon is on the flyers too; a
// compound ("peanut butter"), a food before it ("pizza bagel") or a
// prepared form ("mock chicken") never joins its last word.
function mergeTarget(key, keys) {
  if (isCompound(key)) return key;
  const words = key.split(" ");
  for (let i = 1; i < words.length; i++) {
    if (FOOD_WORDS.has(words[i - 1]) || NO_MERGE.has(words[i - 1])) return key;
    const tail = words.slice(i).join(" ");
    if (keys.has(tail)) return tail;
  }
  return key;
}

const MAX_GAP_RATIO = 3;

const STORE_ORDER_FALLBACK = (a, b) => a.localeCompare(b);

// A deal's price as the tiles compare it: per lb / per L when the size is
// known, else per item. null when the flyer price couldn't be read.
// A price per lb, per kg or per 100 g is a weight price; per L or per 100
// mL a volume price. Two prices of one kind are ranked per gram or per mL,
// so a pack per 100 g and meat per lb still sort together.
const BASIS_SIZE = { lb: ["weight", 453.592], kg: ["weight", 1000], "100g": ["weight", 100], L: ["volume", 1000], "100mL": ["volume", 100] };
export function basisKind(basis) {
  return BASIS_SIZE[basis]?.[0] || basis || null;
}
export function perGramOrMl(p) {
  const size = BASIS_SIZE[p?.basis];
  return size ? p.price / size[1] : p?.price;
}

export function tilePrice(deal) {
  const price = deal.comparePrice ?? deal.unitPrice;
  const basis = deal.compareBasis || deal.unitBasis;
  if (price == null || !basis) return null;
  return { price, basis };
}

// How much a deal saves, from the best evidence it has: the flyer's own
// regular price ("Reg. $6.99", "save $1"), a price at least 10% under
// Quebec's average (Statistics Canada), or this week's price against its
// usual price (the middle of its past weeks, GET /api/deals usualPrice) -
// never against the highest week, which made every sale look bigger. { pct: 0-1, why, basis:
// "regular" | "quebec" | "usual" | "off" } or null; an amount-off
// tile with no price ("$3.00 off") still counts as on sale, with no pct.
export function dealSavings(deal) {
  if (!deal) return null;
  if (deal.unitPrice == null && / off$/.test(deal.price || "")) return { pct: null, why: localizePrice(deal.price), basis: "off" };
  const options = [];
  if (deal.regularPrice > deal.unitPrice && deal.unitPrice != null) {
    options.push({ pct: (deal.regularPrice - deal.unitPrice) / deal.regularPrice, why: t("deals.whyRegular"), basis: "regular" });
  }
  if (deal.baseline?.pct != null && deal.baseline.pct <= -10) {
    options.push({ pct: -deal.baseline.pct / 100, why: t("deals.whyQuebec"), basis: "quebec" });
  }
  const cur = deal.comparePrice ?? deal.unitPrice;
  if (deal.rangeSource !== "quebec" && deal.usualPrice > cur && cur != null) {
    options.push({ pct: (deal.usualPrice - cur) / deal.usualPrice, why: t("deals.whyUsual"), basis: "usual" });
  }
  const best = options.sort((a, b) => b.pct - a.pct)[0];
  return best && best.pct >= 0.05 ? { pct: Math.min(best.pct, 0.95), why: best.why, basis: best.basis } : null;
}

// "41% off the regular price" / "41 % de rabais sur le prix régulier";
// "$3.00 off" when the flyer gives only the amount.
export function savingText(saving) {
  if (!saving) return "";
  return saving.pct != null ? t("deals.savingPct", { pct: Math.round(saving.pct * 100), why: saving.why }) : saving.why;
}

const upperFirst = (text) => (text ? text[0].toUpperCase() + text.slice(1) : text);

// Would I buy it? A plain answer for a flyer item, from the same signals
// the cards show: its real saving (dealSavings), where it sits in its own
// 6-month range, Quebec's average, and whether it freezes.
//   stock-up - at its 6-month low with a real saving, or 25%+ off: buy extra
//   buy      - a real saving: worth buying if you'll use it
//   fair     - a normal price: only if you need it this week
//   skip     - pricier than usual: wait for a sale
//   unknown  - nothing to compare it with yet
export function dealVerdict(deal) {
  if (!deal) return null;
  // Points offers and free-with-purchase items have no price to judge.
  if (deal.unitPrice == null && deal.price && !/ off$/.test(deal.price)) {
    const reason = /^points/i.test(deal.price)
      ? t("deals.reasonPoints")
      : /^free/i.test(deal.price)
        ? t("deals.reasonFree")
        : t("deals.reasonWorth");
    return { key: "unknown", label: t("deals.verdictNotPrice"), reason };
  }
  const saving = dealSavings(deal);
  const pos = rangePosition(deal);
  const vsQuebec = deal.baseline?.pct;
  const pctText = savingText(saving);
  const freezes = deal.freezeTip ? t("deals.andFreezes") : "";
  const low = isSixMonthLow(deal);
  if (saving && (low || (saving.pct != null && saving.pct >= 0.25))) {
    const why = low ? t("deals.lowest6") : upperFirst(pctText);
    return { key: "stock-up", label: t("deals.verdictStockUp"), reason: `${why}${freezes}.` };
  }
  if (saving) return { key: "buy", label: t("deals.verdictBuy"), reason: `${upperFirst(pctText)}.` };
  if ((pos != null && pos >= 0.6) || (vsQuebec != null && vsQuebec >= 10)) {
    return {
      key: "skip",
      label: t("deals.verdictSkip"),
      reason: vsQuebec != null && vsQuebec >= 10 ? t("deals.overQuebec", { pct: vsQuebec }) : t("deals.pricier"),
    };
  }
  const known = pos != null || vsQuebec != null || deal.regularPrice != null || deal.sixMonthHigh != null;
  if (!known) return { key: "unknown", label: t("deals.verdictCantTell"), reason: t("deals.noPast") };
  return { key: "fair", label: t("deals.verdictFair"), reason: t("deals.normal") };
}

// "per lb" / "la lb" under a price.
// How a comparison basis is written after a price: "$0.40/100 g".
// Packaged food is priced per 100 g or per 100 mL, like a shelf tag
// (server lib/priceCompare.js comparablePrice).
export function basisText(basis) {
  if (basis === "100g") return "100 g";
  if (basis === "100mL") return "100 mL";
  return basis;
}

// A deal's price on the same footing as its range: per 100 g / per lb when
// the package size is known, else its own unit price.
export const comparePriceOf = (deal) => deal.comparePrice ?? deal.unitPrice;
export const compareBasisOf = (deal) => deal.compareBasis || deal.unitBasis;

// Is this the very same product (same brand, name and size), only at
// another store or in another week? Read from the tidy name the server
// gives (dealName / dealSize) and the brand in the flyer text.
export function sameProduct(a, b) {
  const key = (d) => [brandOf(d), dealName(d), dealSize(d)].map((x) => foldText(x).trim()).join("|");
  return key(a) === key(b);
}

function compareWith(price, cur) {
  const diff = (price - cur) / cur;
  if (Math.abs(diff) < 0.03) return { kind: "same" };
  if (diff < 0) return { kind: "less", pct: Math.round(-diff * 100) };
  if (price / cur >= 1.5) return { kind: "more", times: Math.round((price / cur) * 10) / 10 };
  return { kind: "more", pct: Math.round(diff * 100) };
}

// The deal card's "Also on sale", in two lists, each cheapest first:
// `same`, the very same product at other stores (with the open deal in it,
// isThis, so you see where it ranks; empty when no other store has it), and
// `other`, other products of the same kind, cheapest per 100 g (or per
// lb...) first. Each row says how it compares with the open deal:
// { kind: "less" | "more" | "same", pct, times }, or null when the two can't
// be compared. The same product compares on its price even when sold each;
// other products only per 100 g / per lb, never "each" (any size), and those
// go last, by their price.
export function alsoOnSaleRows(deal, others = []) {
  const cur = comparePriceOf(deal);
  const basis = compareBasisOf(deal);
  const same = [];
  const other = [];
  for (const d of others) {
    const price = comparePriceOf(d);
    const footing = price != null && cur != null && cur > 0 && compareBasisOf(d) === basis;
    if (sameProduct(d, deal)) {
      const own = footing ? [price, cur] : d.unitPrice != null && deal.unitPrice > 0 ? [d.unitPrice, deal.unitPrice] : null;
      same.push({ deal: d, isThis: false, comparable: !!own, compare: own ? compareWith(...own) : null });
    } else {
      const ok = footing && basis !== "each";
      other.push({ deal: d, isThis: false, comparable: ok, compare: ok ? compareWith(price, cur) : null });
    }
  }
  const byPrice = (key) => (a, b) => key(a) - key(b) || (a.deal.unitPrice ?? Infinity) - (b.deal.unitPrice ?? Infinity);
  other.sort(byPrice((r) => (r.comparable ? comparePriceOf(r.deal) : Infinity)));
  if (same.length) same.push({ deal, isThis: true, comparable: true, compare: null });
  same.sort(byPrice((r) => r.deal.unitPrice ?? Infinity));
  return { same, other };
}

export function unitLabel(basis) {
  if (basis === "100g") return t("deals.per100g");
  if (basis === "100mL") return t("deals.per100ml");
  if (basis === "lb") return t("deals.perLb");
  if (basis === "L") return t("deals.perL");
  if (basis === "kg") return t("deals.perKg");
  return t("deals.perEach");
}

// "Lowest in 6 months": at or under every earlier week's price, with at
// least 6 earlier weeks to go on. With fewer weeks it's only "still
// learning", however low it is.
export const MIN_WEEKS_FOR_LOW = 6;
export function isSixMonthLow(deal) {
  if (!deal || deal.isNew || deal.rangeSource === "quebec" || deal.pastLow == null) return false;
  const cur = deal.comparePrice ?? deal.unitPrice;
  return cur != null && (deal.pastWeeks ?? 0) >= MIN_WEEKS_FOR_LOW && cur <= deal.pastLow;
}

// Where a deal sits in its own 6-month range: 0 = the low, 1 = the high.
// null without a real range (new item, or only Quebec's average).
export function rangePosition(deal) {
  if (!deal || deal.isNew || deal.sixMonthLow == null || deal.sixMonthHigh == null) return null;
  if (deal.rangeSource === "quebec") return null;
  const cur = deal.comparePrice ?? deal.unitPrice;
  if (cur == null) return null;
  const { sixMonthLow: low, sixMonthHigh: high } = deal;
  if (high <= low) return null;
  return Math.max(0, Math.min(1, (cur - low) / (high - low)));
}

// Days from today to the "2026-10-15" day a flyer ends (null without one), in
// Quebec days like every other count of days left (lib/quebecDay.js).
export function daysLeft(validUntil, today = new Date()) {
  const key = String(validUntil || "");
  return /^\d{4}-\d{2}-\d{2}$/.test(key) ? daysBetween(quebecDay(today), key) : null;
}

// Every ingredient on this week's flyers. `store` keeps only that store's
// prices (an ingredient it doesn't carry disappears). Each ingredient:
//   key, name, sub, aisle, freeze, endsIn, photoDeal,
//   variants  - every product, cheapest first (for the open card),
//   tiles     - each store's cheapest product, in `storeOrder`,
//   lo, hi, gap, best (the cheapest product), t (its range position),
//   saving    - the best real saving this week { deal, pct, why }, or null;
//   onSale    - whether any product is really on sale (see dealSavings);
//   score     - the "Best deal" rank: the biggest saving first.
// Which plate part a flyer item is, for Flyers' kind chips: "protein",
// "starch" or "veg" from its product group (server lib/productGroups.js
// plateKind), "fruit" for fruit, else "other".
export const DEAL_KINDS = ["protein", "starch", "veg", "fruit", "other"];
export function dealKind(deal) {
  if (deal?.plateKind) return deal.plateKind;
  return deal?.productGroup === "fruit" ? "fruit" : "other";
}

// A card split by product group (see buildIngredients) is named after the
// group in both languages (flyers.groupName.<id>, the server's group ids in
// lib/productGroups.js), or null when the group has no name.
function groupName(id) {
  const en = dict("en").flyers?.groupName?.[id];
  return en ? { en, fr: dict("fr").flyers?.groupName?.[id] || en } : null;
}

// The name of a frozen, canned or prepared card: its product's own name, with
// the form added when that name is only the food's ("Potatoes" -> "Canned
// potatoes" / « Pommes de terre en conserve »).
function formCardName(label, form, baseKey) {
  const plain = (text) => canonicalize(String(text || "")).core === baseKey;
  // Sold by the L or the lb is no form of its own: the product's name says it.
  if (form === "volume" || form === "weight") return { en: label.en, fr: label.fr || label.en };
  // A choice keeps its own words, which name the choices.
  if (form.startsWith("choice-")) {
    const en = OR_EN.test(label.en) ? label.en : t("flyers.card.formCard.choice", { name: label.en }, "en");
    const fr = OR_FR.test(label.fr || "") ? label.fr : t("flyers.card.formCard.choice", { name: label.fr || label.en }, "fr");
    return { en, fr };
  }
  const lower = (text) => String(text || "").replace(/^\p{Lu}(?!\p{Lu})/u, (c) => c.toLowerCase());
  const en = plain(label.en) ? t(`flyers.card.formCard.${form}`, { name: lower(label.en) }, "en") : label.en;
  const fr = plain(label.en) || plain(label.fr) ? t(`flyers.card.formCard.${form}`, { name: label.fr }, "fr") : label.fr;
  return { en, fr };
}

const OR_EN = /(?<![\p{L}])or(?![\p{L}])/iu;
const OR_FR = /(?<![\p{L}])ou(?![\p{L}])/iu;
const mixedChoice = (label) => !!label?.choice && (OR_EN.test(label.en || "") || OR_FR.test(label.fr || ""));

// The label a split card is named after: the first one that says more than
// the food's plain name ("Drinkable yogurt" over "Yogurt").
function cardLabel(members, baseKey) {
  const labels = members.map((m) => m.deal.label).filter(Boolean);
  return labels.find((l) => canonicalize(String(l.en || "")).core !== baseKey) || labels[0];
}

export function buildIngredients(deals, { store = null, storeOrder = [], today = new Date() } = {}) {
  const rows = (deals || []).filter((d) => !store || d.store === store);
  const keyed = rows.map((d) => ({ deal: d, key: ingredientKeyOf(d) }));
  const keys = new Set(keyed.map((k) => k.key));
  const groups = new Map();
  for (const { deal, key } of keyed) {
    const target = mergeTarget(key, keys);
    if (!groups.has(target)) groups.set(target, []);
    groups.get(target).push({ deal, own: key === target });
  }
  // One card is one product: when the products under one name fall in
  // different product groups (server lib/productGroups.js: a bone-in whole
  // ham, a boneless ham and sliced deli ham are all "smoked ham"), each group
  // gets its own card, named after the group, so prices are only compared
  // between the same kind of product.
  for (const [target, members] of [...groups]) {
    const ids = new Set(members.map((m) => m.deal.productGroup || ""));
    if (ids.size < 2) continue;
    groups.delete(target);
    for (const id of ids) {
      groups.set(`${target}#${id}`, members.filter((m) => (m.deal.productGroup || "") === id).map((m) => ({ ...m, groupName: id })));
    }
  }

  // Only the same form is compared (Matt, Dec 13 2026: frozen bars aren't a
  // tub of ice cream, fries aren't potatoes): frozen, canned and prepared
  // products (server lib/dealNames.js `label.form`) get their own card, which
  // the fresh one links to under "Other kinds on sale". A fresh fruit or
  // vegetable mostly priced per lb that is sold by the L is in a can or a jar.
  for (const [target, members] of [...groups]) {
    const bases = new Map();
    for (const m of members) {
      const b = basisKind(tilePrice(m.deal)?.basis);
      if (b) bases.set(b, (bases.get(b) || 0) + 1);
    }
    const main = [...bases.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    // Only for fresh produce: drinkable yogurt by the mL next to tubs by the
    // gram is not a can.
    const produce = members.filter((m) => m.deal.aisle === "produce").length * 2 > members.length;
    // Anything else sold by the L next to the same food by the lb is another
    // product too (drinkable yogurt next to tubs), and the other way round.
    const formOf = (d) => {
      // A line that names other foods too ("ice cream or novelties") is
      // several products, so it is never ranked against one: its own card.
      if (mixedChoice(d.label)) return `choice-${d.id}`;
      if (d.label?.form) return d.label.form;
      const kind = basisKind(tilePrice(d)?.basis);
      if (main === "weight" && kind === "volume") return produce ? "canned" : "volume";
      if (main === "volume" && kind === "weight") return "weight";
      return "fresh";
    };
    const forms = new Set(members.map((m) => formOf(m.deal)));
    if (forms.size < 2) continue;
    groups.delete(target);
    for (const form of forms) {
      const key = form === "fresh" ? target : `${target}#${form}`;
      groups.set(key, members.filter((m) => formOf(m.deal) === form).map((m) => ({ ...m, form: form === "fresh" ? null : form })));
    }
  }

  const orderOf = (s) => {
    const i = storeOrder.indexOf(s);
    return i === -1 ? storeOrder.length : i;
  };

  const result = [];
  for (const [key, members] of groups) {
    const all = members.map((m) => m.deal);
    // Compare prices only within the basis most products use (per lb vs
    // per item can't be ranked against each other).
    const most = (list) => {
      const count = new Map();
      for (const x of list) if (x) count.set(x, (count.get(x) || 0) + 1);
      return [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || null;
    };
    const mainKind = most(all.map((d) => basisKind(tilePrice(d)?.basis)));
    // The basis the card's heading names ("cheapest per lb first"): the one
    // every ranked product uses, or none when they mix lb and 100 g.
    // A deal whose price couldn't be read ("Free with purchase") has no
    // tile price and is never ranked; a card of only those has no basis.
    const ranked = mainKind ? all.filter((d) => basisKind(tilePrice(d)?.basis) === mainKind) : [];
    const mainBasis = ranked.length && new Set(ranked.map((d) => tilePrice(d).basis)).size === 1 ? tilePrice(ranked[0]).basis : mainKind === "each" ? "each" : null;
    const priceOf = (d) => {
      const p = tilePrice(d);
      return p && basisKind(p.basis) === mainKind ? perGramOrMl(p) : Infinity;
    };
    const variants = [...all].sort((a, b) => priceOf(a) - priceOf(b) || String(a.item).localeCompare(String(b.item)));

    const byStore = new Map();
    for (const d of variants) if (!byStore.has(d.store)) byStore.set(d.store, d);
    const tiles = [...byStore.values()].sort((a, b) => orderOf(a.store) - orderOf(b.store) || STORE_ORDER_FALLBACK(a.store, b.store));

    // lo and hi in the card's own unit ($/lb, $/100 g) when it has one.
    const unitSize = BASIS_SIZE[mainBasis]?.[1] || 1;
    const comparable = tiles.map(priceOf).filter((p) => p !== Infinity).map((p) => Math.round(p * unitSize * 100) / 100);
    const lo = comparable.length ? Math.min(...comparable) : null;
    const hi = comparable.length ? Math.max(...comparable) : null;
    // One store 3× another's price isn't a store gap, it's two different
    // products sharing a card (a 24-can case and a single tall can, a 2 kg
    // tub and yogurt tubes), so it doesn't count as one.
    const gap = comparable.length > 1 && hi > 0 && hi <= lo * MAX_GAP_RATIO ? (hi - lo) / hi : 0;
    const best = variants[0];
    const pos = rangePosition(best);

    // Named after a product that is exactly this ingredient when there is
    // one ("Bananas"), in its own words rather than the singular key.
    const own = members.find((m) => m.own)?.deal || best;
    const ownWords = productText(own);
    const baseKey = key.split("#")[0];
    const splitGroup = members[0].groupName;
    // A card split by product group is named after its group ("Boneless
    // ham") when the group has a name, else after its cheapest product.
    const groupLabel = splitGroup ? groupName(splitGroup) : null;
    // A frozen, canned or prepared card is named after its own product
    // ("Parisian potatoes"), with the form added when its name doesn't say it
    // ("Canned potatoes"), so it never reads like the fresh card.
    const form = members[0].form;
    const formLabel = form && best.label
      ? formCardName(cardLabel(members, baseKey), form, baseKey)
      : members.length === 1 && mixedChoice(best.label)
        ? formCardName(best.label, `choice-${best.id}`, baseKey)
        : null;
    const name = formLabel
      ? formLabel.en
      : groupLabel
      ? groupLabel.en
      : splitGroup != null
        ? capitalize(ownWords)
        : capitalize(canonicalize(ownWords).core === baseKey ? ownWords : baseKey);
    // The French name from whichever store's product has one.
    const fr = all.map((d) => splitBilingual(d.item).fr).find(Boolean);
    const { en } = splitBilingual(own.item);
    const sub = fr || (en && en.toLowerCase() !== name.toLowerCase() ? en : null);
    // The card's title in French: the French half of the product's own name
    // when the flyer gives one.
    const frOwn = splitBilingual(own.item).fr;
    const frName = formLabel ? formLabel.fr : groupLabel ? groupLabel.fr : frenchProductName(frOwn || fr);

    const endsList = all.map((d) => daysLeft(d.validUntil, today)).filter((n) => n != null && n >= 0);
    const freezeDeal = all.find((d) => d.freezeTip);
    const aisleCount = new Map();
    for (const d of all) aisleCount.set(d.aisle || "other", (aisleCount.get(d.aisle || "other") || 0) + 1);

    // The best real saving among this ingredient's products this week.
    const saving = all
      .map((d) => ({ deal: d, ...dealSavings(d) }))
      .filter((x) => x.why)
      .sort((a, b) => (b.pct ?? 0) - (a.pct ?? 0))[0] || null;

    result.push({
      key,
      name,
      sub,
      frName,
      aisle: [...aisleCount.entries()].sort((a, b) => b[1] - a[1])[0][0],
      freeze: freezeDeal
        ? freezeDeal.freezeRange
          ? formatDayRange(freezeDeal.freezeRange.min, freezeDeal.freezeRange.max)
          : freezeDeal.freezeTip.replace(/^Freezes\s+/i, "").replace(/\.$/, "")
        : null,
      endsIn: endsList.length ? Math.min(...endsList) : null,
      photoDeal: variants.find((d) => d.imageUrl) || best,
      variants,
      tiles,
      mainBasis,
      lo,
      hi,
      gap,
      best,
      t: pos,
      low: isSixMonthLow(best),
      kind: dealKind(best),
      saving,
      onSale: !!saving,
      // "Best deal": the biggest real saving first, then a low spot in its
      // 6-month range and the gap between stores.
      score: (saving?.pct ?? (saving ? 0.1 : 0)) + (pos == null ? gap * 0.2 : (1 - pos) * 0.15 + gap * 0.1),
      search: foldText(`${name} ${sub || ""} ${all.map((d) => `${d.item} ${d.matchName || ""}`).join(" ")}`),
    });
  }
  return result;
}

// What an ingredient card is called on screen: in French its French name
// (with the English one under it), in English as before (with the French
// one under it).
export function ingredientNames(g, lang = getLang()) {
  if (lang === "fr" && g.frName) {
    return { name: g.frName, sub: g.frName.toLowerCase() !== g.name.toLowerCase() ? g.name : null };
  }
  return { name: g.name, sub: g.sub };
}

const byName = (a, b) => ingredientNames(a).name.localeCompare(ingredientNames(b).name, locale());

export function foldText(text) {
  return String(text || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

export const RANKS = {
  best: { get label() { return t("deals.rankBest"); }, sort: (a, b) => b.score - a.score || byName(a, b) },
  gap: { get label() { return t("deals.rankGap"); }, sort: (a, b) => b.gap - a.gap || byName(a, b) },
  cheapest: { get label() { return t("deals.rankCheapest"); }, sort: (a, b) => (a.lo ?? Infinity) - (b.lo ?? Infinity) || byName(a, b) },
  az: { get label() { return t("deals.rankAz"); }, sort: byName },
};

// The groups each "Slice by" makes, in display order: { id, name, items }
// (the id stays put when the language changes; the name is shown).
export function sliceIngredients(list, slice, aisles) {
  let order;
  let keyOf;
  let nameOf;
  if (slice === "ends") {
    order = ["ends2", "endsWeek", "later"];
    keyOf = (g) => (g.endsIn != null && g.endsIn <= 2 ? order[0] : g.endsIn != null && g.endsIn <= 7 ? order[1] : order[2]);
    nameOf = (id) => t({ ends2: "deals.sliceEnds2", endsWeek: "deals.sliceEndsWeek", later: "deals.sliceLater" }[id]);
  } else if (slice === "freeze") {
    order = ["freezes", "fresh"];
    keyOf = (g) => (g.freeze ? order[0] : order[1]);
    nameOf = (id) => t(id === "freezes" ? "deals.sliceFreezes" : "deals.sliceFresh");
  } else {
    order = aisles.map((a) => a.id);
    const known = new Set(order);
    keyOf = (g) => (known.has(g.aisle) ? g.aisle : "other");
    nameOf = (id) => t(`aisles.${id}`);
  }
  const map = new Map();
  for (const g of list) {
    const k = keyOf(g);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(g);
  }
  return order.filter((id) => map.has(id)).map((id) => ({ id, name: nameOf(id), items: map.get(id) }));
}
