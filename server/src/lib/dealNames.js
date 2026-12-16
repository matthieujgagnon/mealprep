// What a flyer line is called on screen (Matt, Dec 13 2026, mockup "Cookbook
// | Deal Names"): one name in each language, in sentence case, without the
// brand, the size or "sac de" glued in; the brand and the size as their own
// tags; whether the line is a choice of products ("roasted, mashed or
// fries"); and its form when it isn't the fresh food (frozen, canned,
// prepared), so the open card lists those apart.
//
//   dealLabel({ item, matchName }) ->
//     { en, fr, brand, size: { en, fr } | null, choice, form }
//
// The brand comes from the one brand list (lib/brands.js), the size from the
// same reading the price comparison uses (packageSize, packCount).
import { brandsIn, brandsMentioned } from "./brands.js";
import { fold, frenchToEnglish, looksFrench, splitBilingual } from "./bilingual.js";
import { caseWord, formatSize, implausiblePack, SIZE_RE } from "./dealTitle.js";

const NUM = String.raw`\d+(?:[.,]\d+)?`;
const UNIT = String.raw`kg|mg|g|gr|lbs?|oz|ml|l|litres?|liters?`;
const BAG = /(?<![\p{L}])(sac|bag)(?![\p{L}])/iu;
// Pack words that go with the size, not the name.
const PACK_WORDS = String.raw`sac\s+de|sac|bag|paquet\s+de|paquet|pqt\s+de|pqt|pack|format|boite\s+de|boîte\s+de|caisse\s+de|bte`;

// The size as a tag, written the way tidyDealTitle writes it (lib/dealTitle.js):
// "10 lb bag" / « Sac de 10 lb », "5 × 200 g", "600–800 g", "6-pack".
function sizeOf(text) {
  const t = String(text || "");
  const m = new RegExp(SIZE_RE.source, "iu").exec(t);
  if (!m) return null;
  const [, multi, from, to, unit] = m;
  // "16/100 g" is sixteen pots of 100 g, not a range from 16 to 100.
  const packs = to && !multi && /^\d{1,2}$/.test(from) && Number(from) >= 2 && /\d\s*\/\s*\d/.test(m[0]) && Number(to.replace(",", ".")) > Number(from);
  // "7/840 g" is a garbled line (dealTitle.js implausiblePack): no size tag
  // rather than a wrong one.
  if (to && !multi && /\d\s*\/\s*\d/.test(m[0]) && /^\d{1,2}$/.test(from) && implausiblePack(from, to, unit)) return null;
  const en = packs ? formatSize(from, to, null, unit) : formatSize(multi, from, to, unit);
  const fr = en.replace(/(\d)\.(\d)/g, "$1,$2").replace(/-pack$/, " un.");
  if (BAG.test(t) && !/pack$/.test(en)) return { en: `${en} bag`, fr: `Sac de ${fr}` };
  return { en, fr };
}

// Takes a brand's names out of one half of the name, whatever its case or
// accents (folding keeps one letter per letter, so positions line up).
function withoutBrands(text, brands) {
  let out = String(text || "").normalize("NFC");
  for (const brand of brands) {
    for (const name of [...brand.names].sort((a, b) => b.length - a.length)) {
      const folded = fold(out);
      if (folded.length !== out.length) break;
      const re = new RegExp(`(?<![a-z0-9'])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\.?(?![a-z0-9])`, "g");
      let m;
      const parts = [];
      let last = 0;
      while ((m = re.exec(folded))) {
        parts.push(out.slice(last, m.index));
        last = m.index + m[0].length;
      }
      if (parts.length) out = parts.join(" ") + out.slice(last);
    }
  }
  return out;
}

const SIZE_ALL = new RegExp(
  String.raw`(?:(?:${PACK_WORDS})\s+)?(?:(?<![\d.,])\d{1,2}\s*[x×/]\s*)?${NUM}(?:\s*(?:-|–|\/|à|to)\s*${NUM})?\s*(?:${UNIT})(?![\p{L}\d])(?:\s+(?:${PACK_WORDS}))?`,
  "giu"
);
const COUNT_ALL = /(?:(?:sac|bag|paquet|pack)\s+(?:de\s+)?)?(?<![\d.,])\d{1,2}\s*(?:un|ct|count|pcs?)\b\.?(?:\s+(?:sac|bag|pack))?/giu;

// One half of a flyer name, cleaned: no brand, no size, no "sac de", no
// marks, sentence case. "POMMES DE TERRE RUSSET DÉLICES DU MARCHÉ, SAC DE
// 10 LB" -> "Pommes de terre russet".
export function cleanName(text, brands = []) {
  let t = withoutBrands(text, brands)
    .replace(/[®™©*]/g, " ")
    .replace(/\b(MD|MC)\b/g, " ")
    .replace(SIZE_ALL, " ")
    .replace(COUNT_ALL, " ")
    // a pack word left alone at the end: "…, bag", "…, sac de"
    .replace(new RegExp(String.raw`[,\s]+(?:${PACK_WORDS})\s*$`, "iu"), " ")
    .replace(/\s*,\s*(?=,|$)/g, " ")
    .replace(/\s+,/g, ",")
    .replace(/,\s*(?=(?:ou|or)\s)/giu, " ")
    .replace(/\(\s*\)/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s,.;:–-]+|[\s,.;:–-]+$/g, "")
    .trim();
  if (!t) return "";
  // Sentence case the way tidyDealTitle writes it: places and grades keep their capitals.
  t = t.split(" ").map(caseWord).join(" ");
  return t[0].toUpperCase() + t.slice(1);
}

const CHOICE = /(?<![\p{L}])(ou|or)(?![\p{L}])/iu;
const FROZEN = /(?<![a-z])(frozen|surgele\w*|congele\w*|fries|frites)(?![a-z])/;
const CANNED = /(?<![a-z])(canned|tins?|en conserve|conserves?)(?![a-z])/;
const PREPARED = /(?<![a-z])(roasted|mashed|cooked|parisian|salad|seasoned|marinated|breaded|rotie?s?|pilees?|cuite?s?|parisiennes?|salade|assaisonnee?s?|marinee?s?|panee?s?)(?![a-z])/;

// "frozen" | "canned" | "prepared" | null (the food itself).
// Brands that only sell their potatoes frozen.
const FROZEN_BRANDS = /(?<![a-z])(mccain|cavendish)(?![a-z])/;

export function formOf(deal) {
  const t = fold(`${deal.item || ""} ${deal.matchName || ""}`);
  if (FROZEN.test(t) || FROZEN_BRANDS.test(t)) return "frozen";
  if (CANNED.test(t)) return "canned";
  if (PREPARED.test(t)) return "prepared";
  return null;
}

export function dealLabel(deal) {
  const item = String(deal.item || "").normalize("NFC");
  const brands = brandsIn(item);
  const halves = splitBilingual(item);
  let fr = halves.fr;
  let en = halves.en;
  // A one-language line: French-only at Maxi ("PILONS DE POULET"), so its
  // English is the plain translation (or the import's English name).
  if (!fr && looksFrench(en)) {
    fr = en;
    en = frenchToEnglish(fr) || deal.matchName || fr;
  }
  // Every brand named comes out of the name, the maker too ("Danone Oîkos").
  const named = brandsMentioned(item);
  const enName = cleanName(en, named) || cleanName(deal.matchName || "", named);
  const frName = cleanName(fr || "", named) || enName;
  return {
    en: enName,
    fr: frName,
    brand: brands.length === 1 ? brands[0].name : null,
    size: sizeOf(item) || sizeOf(deal.matchName),
    choice: CHOICE.test(enName) || CHOICE.test(frName),
    form: formOf(deal),
  };
}
