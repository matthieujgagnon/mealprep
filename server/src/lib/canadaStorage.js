import { readFileSync } from "fs";
import { buildFrenchReading } from "../../../client/src/lib/frenchReading.js";
import { builtInRowsOf, fold, parseTable } from "../../../client/src/lib/ingredientTable.js";

// How long foods keep, from Canadian lists: Health Canada's "Safe food handling for adults ages 60
// and over" (Open Government Licence - Canada) and the Canadian Produce Marketing Association's home
// storage guide, with Canada's Food Guide for frozen fruit and vegetables (up to 12 months). The
// numbers are in server/data/storage-canada.json, one line per group of foods:
//   names       what the food is called, in English and in the singular
//   fridge / freezer / pantry
//     [min, max] days; "package" = go by the date on the package; "no" = the list says not to keep it
//     there; null = no time at all; left out = the list says nothing (lib/foodkeeper.js may then use
//     the USDA's number)
//   home        where it is kept when nobody says (left out = the fridge)
//   tips        a tip key by place (`storageTip.*` in the client's i18n)
//   source      health-canada, cpma, both, or package (a pantry food: its package has the date). Where two lists disagree the shorter time is used.
// `madeInto`: words that say the food was made into something else (juice, chips, a spice), so the
// fresh food's times are not its times (a few are French, for words the names table doesn't have:
// they only ever mean no Canadian number). `otherFoods`: names that hold a listed food but are not it.
const DATA = JSON.parse(readFileSync(new URL("../../data/storage-canada.json", import.meta.url), "utf8"));
export const CANADIAN_FOODS = DATA.foods;

// A name in English words, singular. French is read from the one table of ingredient names
// (client/src/lib/ingredientDisplay.txt, through the matcher's own French reading), never from a list here.
const SECTIONS = parseTable(readFileSync(new URL("../../../client/src/lib/ingredientDisplay.txt", import.meta.url), "utf8"));
const DESCRIBING = SECTIONS["describing words"].map(({ cells }) => cells);
const LITTLE = new Set("a an and or of the to in for with on at de du des la le les l d un une au aux et ou en pour avec sur sans".split(" "));
const READING = buildFrenchReading(builtInRowsOf(SECTIONS), DESCRIBING, LITTLE);

const singular = (word) => {
  if (/ies$/.test(word) && word.length > 4) return word === "cookies" ? "cookie" : `${word.slice(0, -3)}y`;
  if (/(oes|ches|shes|xes|zes|sses)$/.test(word)) return word.slice(0, -2);
  return word.endsWith("s") && !/(ss|us|is)$/.test(word) && word.length > 3 ? word.slice(0, -1) : word;
};

// Words that never say which food it is: sizes, colours, cuts, how it is sold. (Dried, canned,
// cooked and smoked do: they keep for another time than the plain food.)
const KEEPS_DIFFERENTLY = new Set(["dried", "canned", "cooked", "smoked"]);
const PLAIN = new Set([
  ...DESCRIBING.map((cells) => singular(fold(cells[0]))),
  ...SECTIONS["prep words"].map(({ cells }) => singular(fold(cells[0]))),
  ..."pack package bag box bunch head jumbo mini baby family size club value natural extra each piece kg g lb ml l oz".split(" "),
].filter((word) => !KEEPS_DIFFERENTLY.has(word)));

// { words, french }: the name's English words, and whether some of it was French (French puts the
// food first, « yogourt aux fraises »; English puts it last, "strawberry yogurt").
export function readFood(name) {
  const text = fold(String(name || "").replace(/\([^)]*\)/g, " ")).replace(/['’]/g, " ");
  const swapped = READING.phraseRe
    ? text.replace(READING.phraseRe, (m) => ` ${READING.phraseMap.get(m.replace(/[- ]/g, "")) || m} `)
    : text;
  const words = [];
  for (const raw of swapped.split(/[^a-z0-9]+/)) {
    if (!raw || LITTLE.has(raw) || /^\d/.test(raw)) continue;
    const english = READING.words.get(raw) || READING.words.get(raw.replace(/[sx]$/, "")) || raw;
    words.push(...english.split(/[^a-z0-9]+/).filter(Boolean).map(singular));
  }
  // "Peppers" are vegetables; "pepper" is the spice.
  if (words.length === 1 && words[0] === "pepper" && /\bpeppers\b/.test(text)) words.unshift("bell");
  const same = text.split(/[^a-z0-9]+/).filter((w) => w && !LITTLE.has(w) && !/^\d/.test(w)).map(singular);
  return { words, french: same.join(" ") !== words.join(" ") };
}

export const isPlainWord = (word) => PLAIN.has(word);

const wordsOf = (name) => name.split(" ").map(singular);
const MADE_INTO = new Set(DATA.madeInto.map(singular));
// Longest names first, so "sweet potato" is never read as a potato.
const NAMES = [
  ...CANADIAN_FOODS.flatMap((food) => food.names.map((name) => ({ food, words: wordsOf(name) }))),
  ...DATA.otherFoods.map((name) => ({ food: null, words: wordsOf(name) })),
].sort((a, b) => b.words.length - a.words.length);

// The Canadian list's line for a name, or null.
export function canadianFood(name) {
  const { words, french } = readFood(name);
  const taken = words.map(() => null);
  const found = [];
  for (const entry of NAMES) {
    const size = entry.words.length;
    for (let at = 0; at + size <= words.length; at++) {
      if (taken.slice(at, at + size).some(Boolean) || !entry.words.every((w, i) => words[at + i] === w)) continue;
      for (let i = at; i < at + size; i++) taken[i] = entry;
      found.push({ at, food: entry.food });
    }
  }
  if (found.length === 0 || found.some((f) => !f.food)) return null;
  if (words.some((w, i) => !taken[i] && MADE_INTO.has(w))) return null;
  found.sort((a, b) => a.at - b.at);
  return (french ? found[0] : found[found.length - 1]).food;
}
