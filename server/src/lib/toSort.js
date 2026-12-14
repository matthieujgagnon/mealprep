// "To sort" (Flyers step 3, Matt, Dec 13 2026, mockup "Cookbook | Fair
// Prices and To Sort"): the flyer lines the rules can't read as one clear
// product, asked one at a time on the Admin page. Matt answers "Yes, right"
// or fixes the reading; the answer is kept in the product database
// (ProductMatch, by the line's name) for every account, so the same line
// next week sorts itself.
//
//   why       - "choice" (several products: "ketchup, mayonnaise or spread"),
//               "size-range" ("550-800 g"), "several-brands" ("Phoenicia or
//               Cedar"), from lib/products.js productOf
//   parts     - for a choice, the products it holds, each { en, fr, brand,
//               size }, read from the printed name (splitParts)
//   label fix - { en, fr, brand, size, form } over lib/dealNames.js dealLabel
import { brandsIn } from "./brands.js";
import { splitBilingual } from "./bilingual.js";
import { dealLabel } from "./dealNames.js";
import { matchKeyOf } from "./productGroups.js";
import { productOf } from "./products.js";

export const SORT_REASONS = ["choice", "size-range", "several-brands"];
export const FORMS = ["frozen", "canned", "prepared"];

// The size printed after each product in a choice tile ("KETCHUP HEINZ,
// 750 ML – 1 L MAYONNAISE HEINZ, 675 ML ..."): each product ends at its size.
const SIZE_END = /\d+(?:[.,]\d+)?\s*(?:(?:kg|g|ml|l)\s*)?(?:[-–]\s*\d+(?:[.,]\d+)?\s*)?(?:kg|g|ml|l|lb|lbs|un\.?)(?![\p{L}])/giu;

// The products a choice tile holds, or [] when it can't tell. First by
// printed sizes (each product ends at its size, and each piece must name
// something), else by "or" in the tidy name, both languages side by side,
// each with the tile's size.
export function splitParts(item, label) {
  const halves = splitBilingual(item);
  for (const text of [halves.fr, halves.en].filter(Boolean)) {
    const pieces = [];
    let last = 0;
    for (const m of text.matchAll(SIZE_END)) {
      const end = m.index + m[0].length;
      const piece = text.slice(last, end).replace(/^[\s,;]+/, "").trim();
      if (piece) pieces.push(piece);
      last = end;
    }
    const rest = text.slice(last).replace(/^[\s,;]+/, "").trim();
    const named = pieces.every((p) => /[\p{L}]{3,}/u.test(p.replace(SIZE_END, "")));
    if (pieces.length >= 2 && named && !/[\p{L}]{3,}/u.test(rest.replace(/\b(choix vari[ée]s?|selected varieties|assorted)\b/giu, ""))) {
      return pieces.map(asPart);
    }
  }
  if (!label) return [];
  const en = splitOr(label.en);
  const fr = splitOr(label.fr);
  if (en.length < 2) return [];
  const size = label.size?.en || null;
  return en.map((name, i) => ({ en: name, fr: fr.length === en.length ? fr[i] : name, brand: label.brand || null, size }));
}

const OR_WORDS = /\s*,\s*|\s+(?:ou|or)\s+/iu;
function splitOr(name) {
  if (!name || !/(?<![\p{L}])(ou|or)(?![\p{L}])/iu.test(name)) return [];
  const pieces = name.split(OR_WORDS).map((p) => p.trim()).filter((p) => /[\p{L}]{3,}/u.test(p));
  return pieces.map((p) => p.charAt(0).toUpperCase() + p.slice(1));
}

function asPart(text) {
  const label = dealLabel({ item: text, matchName: "" });
  return { en: label.en, fr: label.fr, brand: label.brand, size: label.size?.en || null };
}

// Why the rules can't read this line as one product, or null when they can.
export function whyUnsure(deal) {
  const p = productOf(deal, deal.productGroup || "");
  return p.key == null && SORT_REASONS.includes(p.why) ? p.why : null;
}

// The lines to sort from this week's deals: one per printed name, never one
// that was answered, the app's reading of each. `answered` is the Set of
// names already sorted; `storeOrder` puts the person's stores first.
export function toSortList(deals, answered, storeOrder = []) {
  const seen = new Set();
  const out = [];
  for (const deal of deals) {
    const key = matchKeyOf(deal);
    if (!key || seen.has(key) || answered.has(key)) continue;
    const unsure = whyUnsure(deal);
    if (!unsure) continue;
    seen.add(key);
    const label = deal.label || dealLabel(deal);
    // A tile that prints several products, each with its size, is a choice
    // whatever the rules tripped on first ("750 mL – 1 L" reads as a range).
    const parts = splitParts(deal.item, label);
    const why = parts.length >= 2 ? "choice" : unsure;
    out.push({
      key,
      id: deal.id,
      store: deal.store,
      item: deal.item,
      price: deal.price,
      imageUrl: deal.imageUrl || null,
      groupId: deal.productGroup || null,
      why,
      label,
      parts,
      brands: brandsIn(deal.item || "").map((b) => b.name),
    });
  }
  const rank = (store) => {
    const i = storeOrder.indexOf(store);
    return i === -1 ? storeOrder.length : i;
  };
  return out.sort((a, b) => rank(a.store) - rank(b.store) || SORT_REASONS.indexOf(a.why) - SORT_REASONS.indexOf(b.why));
}

const clean = (v, max = 80) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

// A fix as Matt sent it, checked: { en, fr, brand, size, form } with only
// the fields he set, or null when there's nothing to keep.
export function cleanLabelFix(fix) {
  if (!fix || typeof fix !== "object") return null;
  const out = {};
  for (const f of ["en", "fr", "brand", "size"]) {
    const v = clean(fix[f]);
    if (v) out[f] = v;
  }
  if (fix.form === null || fix.form === "fresh") out.form = null;
  else if (FORMS.includes(fix.form)) out.form = fix.form;
  return Object.keys(out).length ? out : null;
}

// A choice's products as Matt confirmed them, checked: [{ en, fr, brand,
// size }], 2 to 8 of them, or null.
export function cleanParts(parts) {
  if (!Array.isArray(parts)) return null;
  const list = parts
    .slice(0, 8)
    .map((p) => ({ en: clean(p?.en), fr: clean(p?.fr), brand: clean(p?.brand), size: clean(p?.size, 30) }))
    .filter((p) => p.en || p.fr);
  return list.length >= 2 ? list : null;
}

// The label a deal shows, with Matt's fix on top: his name in both
// languages when he gave only one, his brand and form, and his size as the
// size tag (French written with a decimal comma).
export function labelWithFix(label, fix) {
  if (!fix) return label;
  const out = { ...label };
  if (fix.en || fix.fr) {
    out.en = fix.en || fix.fr;
    out.fr = fix.fr || fix.en;
  }
  if (fix.brand !== undefined) out.brand = fix.brand;
  if (fix.size) out.size = { en: fix.size, fr: fix.size.replace(/(\d)\.(\d)/g, "$1,$2") };
  if ("form" in fix) out.form = fix.form;
  out.fixed = true;
  return out;
}

// A choice Matt split into its products: one deal per product, at the
// tile's price, each with its own name, so each gets its own card and its
// own history. Ids are the tile's id with "~n".
export function expandParts(deal, parts) {
  if (!parts?.length) return [deal];
  return parts.map((p, i) => {
    const name = p.en || p.fr;
    const item = p.fr && p.en && p.fr !== p.en ? `${p.fr} | ${p.en}` : name;
    const sized = p.size ? `${item}, ${p.size}` : item;
    return {
      ...deal,
      id: `${deal.id}~${i}`,
      partOf: deal.id,
      item: sized,
      matchName: name.toLowerCase(),
      label: { en: p.en || p.fr, fr: p.fr || p.en, brand: p.brand || null, size: p.size ? { en: p.size, fr: p.size.replace(/(\d)\.(\d)/g, "$1,$2") } : null, choice: false, form: deal.label?.form ?? null, fixed: true },
    };
  });
}
