// Which product a flyer line is: one brand (or none) + its product group +
// its size + the words that name it. "Yogourt Activia | yogurt, 650 g" and
// "Yogourt Activia Danone | Danone Activia yogurt, 650 g" are the same
// product, Activia yogurt 650 g, at any store and in any week; Liberté
// yogurt 650 g is another product of the same kind.
//
// A line is left without a product when it can't be one product:
//   "several-brands" - "Cheddar Balderson ou Leerdammer Président"
//   "choice"         - "Red or green peppers", "tomates mélangées ou cerises"
//   "size-range"     - "170-280 g": several sizes on one tile
//   "no-words"       - nothing left once brand and size are taken out
// Those are for the "To sort" list later; every price still shows and is
// compared as before.
import { brandsIn, BRAND_WORDS } from "./brands.js";
import { packageSize, packCount, productWords } from "./priceCompare.js";

const fold = (text) =>
  String(text || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

const CHOICE = /(?<![a-z])(ou|or)(?![a-z])/;
const RANGE = /(?<![\d.,])(\d+(?:[.,]\d+)?)\s*(?:-|–|\/|à|to)\s*(\d+(?:[.,]\d+)?)\s*(kg|g|gr|ml|l|lbs?|un|ct)(?![a-z])/;
const num = (s) => Number(String(s).replace(",", "."));

// True for "170-280 g" or "650/750 g", not for "2-175 g" (two packs) or
// "12/355 ml" (twelve cans).
function hasSizeRange(text) {
  const m = RANGE.exec(fold(text));
  if (!m) return false;
  const [from, to] = [num(m[1]), num(m[2])];
  return !(Number.isInteger(from) && from >= 2 && from <= 24 && to >= from * 10);
}

function sizeKey(item, matchName) {
  const size = packageSize(item) || packageSize(matchName);
  if (size?.grams) return { key: `${Math.round(size.grams)}g`, grams: Math.round(size.grams) };
  if (size?.ml) return { key: `${Math.round(size.ml)}ml`, ml: Math.round(size.ml) };
  const count = packCount(item);
  if (count) return { key: `${count}ct`, count };
  return { key: "" };
}

// { key, brandId, groupId, grams?, ml?, count?, words } or { key: null, why }.
export function productOf(deal, groupId) {
  const item = deal.item || "";
  const brands = brandsIn(item);
  if (brands.length > 1) return { key: null, why: "several-brands" };
  const text = fold(`${item} ${deal.matchName || ""}`);
  if (CHOICE.test(text)) return { key: null, why: "choice" };
  if (hasSizeRange(item)) return { key: null, why: "size-range" };
  const words = productWords(deal.matchName || item).filter((w) => !BRAND_WORDS.has(w));
  if (words.length === 0) return { key: null, why: "no-words" };
  const brandId = brands[0]?.id ?? null;
  const size = sizeKey(item, deal.matchName);
  const { key: sk, ...amount } = size;
  return {
    key: `${brandId ?? "-"}|${groupId}|${sk}|${words.join(" ")}`,
    brandId,
    groupId,
    ...amount,
    words,
  };
}
