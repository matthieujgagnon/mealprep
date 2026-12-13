// The small product group a flyer item belongs to, inside its aisle: raw
// shrimp, cooked shrimp, shrimp rings, breaded seafood, chicken parts,
// rotisserie chicken, rice, potatoes, fresh vegetables... Prices are only
// ever compared inside one group, so a $12.99 shrimp ring never becomes the
// usual price of a bag of raw shrimp, and a chicken pie never sets the
// price of chicken breasts.
//
// Each group also says which part of a plate it fills (Canada's Food Guide
// plate): "protein", "starch" (féculents: rice, pasta, potatoes, bread,
// grains) or "veg" (légumes), or null for everything else.
//
// The groups are a fixed list, read from the item's name in French and
// English, so the answer is free, instant and the same every week. What a
// name was sorted into is also kept in the database (ProductMatch, see
// lib/productMatches.js), where a person's fix always wins over these rules.

import { aisleFor } from "./dealAisle.js";

// Lowercase, no accents, "œ" as "oe", one space between words.
export function foldName(text) {
  return String(text || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/œ/g, "oe")
    .replace(/\s+/g, " ")
    .trim();
}

const SHRIMP = String.raw`(shrimps?|prawns?|crevettes?|crevettines?)`;
const CHICKEN = String.raw`(chicken|poulet|cornish hens?|poussin)`;
const BEEF = String.raw`(beef|boeuf|bifteck|veal|veau)`;
const PORK = String.raw`(pork|porc)`;
// Words that make meat, fish or seafood a prepared product: breaded,
// battered, coated, stuffed, cooked in a sauce...
const BREADED = String.raw`(breaded|battered|crusted|crispy|tempura|popcorn|coconut|panko|pane[es]?s?|enrobe[es]?s?|croustillant[es]?|nuggets?|croquettes?|fingers?|strips?|lanieres|bites|bouchees|fish ?(and|&) ?chips|fish sticks?|batonnets?)`;
const COOKED = String.raw`(cooked|cuite?s?|roasted|roti[es]?s?|rotisserie|bbq|barbecue|grilled|grille[es]?s?|fully cooked|precooked|precuite?s?)`;

const TURKEY = /(?<![a-z])(turkey|dinde|dindon)(?![a-z])/;
const HAM = /(?<![a-z])(ham|jambon|picnic)(?![a-z])/;
// A ham of 2.5 kg or more that doesn't say boneless is a whole ham.
function bigHam(t) {
  if (/(?<![a-z])(boneless|desosse[es]?s?)(?![a-z])/.test(t)) return false;
  const kg = /(\d+(?:[.,]\d+)?)\s*kg(?![a-z])/.exec(t);
  return Boolean(kg) && Number(kg[1].replace(",", ".")) >= 2.5;
}

const rx = (source) => new RegExp(String.raw`(?<![a-z])(?:${source})(?![a-z])`);
const has = (source) => rx(source);

// Checked in order: the first group whose `test` passes and whose `aisles`
// include the item's aisle wins, so the specific groups come first.
//   id     - stable, stored in the database; never rename one
//   part   - "protein" | "starch" | "veg" | null
//   aisles - the aisles (lib/dealAisle.js) the group can be found in
// Drumsticks are also an ice cream cone ("friandises glacées Drumsticks").
const ICE_TREAT = /(?<![a-z])(ice cream|glacees?|glaces?|friandises?|novelt(y|ies))(?![a-z])/;

export const PRODUCT_GROUPS = [
  // ---- Fish & seafood -------------------------------------------------------
  {
    id: "shrimp-ring", part: "protein", aisles: ["seafood", "frozen", "deli"],
    test: (t) => has(SHRIMP).test(t) && /(?<![a-z])(ring|anneau|couronne|platter|plateau|cocktail)(?![a-z])/.test(t),
  },
  { id: "shrimp-breaded", part: "protein", aisles: ["seafood", "frozen", "deli"], test: (t) => has(SHRIMP).test(t) && has(BREADED).test(t) },
  { id: "shrimp-cooked", part: "protein", aisles: ["seafood", "frozen", "deli"], test: (t) => has(SHRIMP).test(t) && has(COOKED).test(t) },
  { id: "shrimp-raw", part: "protein", aisles: ["seafood", "frozen"], test: (t) => has(SHRIMP).test(t) },
  {
    id: "fish-breaded", part: "protein", aisles: ["seafood", "frozen"],
    test: (t) => has(BREADED).test(t) || /(?<![a-z])(high liner|blue water)(?![a-z])/.test(t),
  },
  {
    id: "fish-smoked", part: "protein", aisles: ["seafood", "deli"],
    // In the deli, only smoked fish: smoked ham or turkey is meat.
    test: (t, aisle) =>
      /(?<![a-z])(smoked|fume[es]?s?|lox|gravlax)(?![a-z])/.test(t) &&
      (aisle === "seafood" || /(?<![a-z])(salmon|saumon|trout|truite|mackerel|maquereau|herring|hareng|fish|poissons?|lox|gravlax|sturgeon|esturgeon|char|omble|tuna|thon)(?![a-z])/.test(t)),
  },
  {
    id: "fish-canned", part: "protein", aisles: ["seafood", "pantry"],
    test: (t) => /(?<![a-z])(canned|can|cans|tin|en conserve|conserves?|flaked|emiette|solid white|chunk light|pale|sardines?|anchov(y|ies)|anchois|clover leaf|rio mare|ocean'?s?)(?![a-z])/.test(t),
  },
  {
    id: "shellfish", part: "protein", aisles: ["seafood", "frozen"],
    test: (t) => /(?<![a-z])(mussels?|moules?|scallops?|petoncles?|lobsters?|homards?|crabs?|crabes?|clams?|palourdes?|oysters?|huitres?|squid|calmars?|calamari|octopus|pieuvres?|seafood mix|fruits de mer)(?![a-z])/.test(t),
  },
  {
    id: "fish", part: "protein", aisles: ["seafood", "frozen"],
    test: (t, aisle) => aisle === "seafood" || /(?<![a-z])(fish|poissons?|salmon|saumon|cod|morue|tilapia|haddock|aiglefin|sole|halibut|fletan|pollock|goberge|trout|truite|basa|tuna|thon|mackerel|maquereau|swordfish|espadon|char|omble)(?![a-z])/.test(t),
  },

  // ---- Meat & poultry -------------------------------------------------------
  // Sliced deli meats first (ham has its own deli group below): sliced
  // turkey breast or roast beef is a cold cut, never raw turkey or a roast.
  {
    id: "cold-cuts", part: "protein", aisles: ["meat", "deli"],
    test: (t) =>
      !HAM.test(t) &&
      /(?<![a-z])(sliced|shaved|thin sliced|tranche[es]?s?|en tranches|cold cuts|viandes? froides?|charcuteries?|smoked meat|viande fumee|pastrami|salami|pepperoni|prosciutto|bologna|baloney|mortadelle|mortadella|capicollo|cappicola|roast beef|rosbif|deli)(?![a-z])/.test(t),
  },
  { id: "chicken-breaded", part: "protein", aisles: ["meat", "frozen", "deli"], test: (t) => has(CHICKEN).test(t) && (has(BREADED).test(t) || /(?<![a-z])(burgers?|kievs?|cordon bleu)(?![a-z])/.test(t)) },
  { id: "chicken-cooked", part: "protein", aisles: ["meat", "deli", "frozen"], test: (t) => has(CHICKEN).test(t) && has(COOKED).test(t) },
  { id: "chicken-wings", part: "protein", aisles: ["meat", "frozen"], test: (t) => has(CHICKEN).test(t) && /(?<![a-z])(wings?|ailes?|ailerons?)(?![a-z])/.test(t) },
  { id: "chicken-ground", part: "protein", aisles: ["meat", "frozen"], test: (t) => has(CHICKEN).test(t) && /(?<![a-z])(ground|hache)(?![a-z])/.test(t) },
  { id: "chicken-whole", part: "protein", aisles: ["meat", "frozen"], test: (t) => has(CHICKEN).test(t) && /(?<![a-z])(whole|entiers?|cornish hens?|poussins?)(?![a-z])/.test(t) },
  { id: "chicken-parts", part: "protein", aisles: ["meat", "frozen"], test: (t) => has(CHICKEN).test(t) || (/(?<![a-z])(drumsticks?|pilons?|hauts? de cuisses?)(?![a-z])/.test(t) && !ICE_TREAT.test(t)) },
  { id: "turkey-ground", part: "protein", aisles: ["meat", "frozen"], test: (t) => TURKEY.test(t) && /(?<![a-z])(ground|hachee?s?)(?![a-z])/.test(t) },
  { id: "turkey-whole", part: "protein", aisles: ["meat", "frozen"], test: (t) => TURKEY.test(t) && /(?<![a-z])(whole|entieres?|young|grade a|catégorie a|categorie a)(?![a-z])/.test(t) && !/(?<![a-z])(breasts?|poitrines?|thighs?|cuisses?|drumsticks?|pilons?)(?![a-z])/.test(t) },
  { id: "turkey", part: "protein", aisles: ["meat", "frozen"], test: (t) => TURKEY.test(t) },
  { id: "bacon", part: "protein", aisles: ["meat", "deli"], test: (t) => /(?<![a-z])(bacon|lardons?|pancetta)(?![a-z])/.test(t) },
  { id: "sausages", part: "protein", aisles: ["meat", "deli", "frozen"], test: (t) => /(?<![a-z])(sausages?|saucisses?|saucissons?|chorizo|merguez|wieners?|hot dogs?|kielbasa)(?![a-z])/.test(t) },
  // Ham by form: a ham steak, sliced deli ham, a bone-in whole ham and a
  // boneless ham are four products with four prices per lb.
  { id: "ham-steak", part: "protein", aisles: ["meat", "deli"], test: (t) => HAM.test(t) && /(?<![a-z])(steaks?|tranche)(?![a-z])/.test(t) },
  {
    id: "ham-deli", part: "protein", aisles: ["meat", "deli"],
    test: (t) => HAM.test(t) && /(?<![a-z])(sliced|shaved|thin|deli|tranches|tranche[es]?s?|en tranches|mince[es]?s?|hache[es]?s?|chopped|cuit|cooked|charcutier|black forest|foret noire|toupie|sandwich)(?![a-z])/.test(t),
  },
  {
    id: "ham-whole", part: "protein", aisles: ["meat", "deli"],
    test: (t) => HAM.test(t) && (/(?<![a-z])(bone.?in|avec os|whole|entiers?|shank|jarrets?|picnic|spiral|spirale|toupie)(?![a-z])/.test(t) && !/(?<![a-z])(boneless|desosse[es]?s?)(?![a-z])/.test(t) || bigHam(t)),
  },
  { id: "ham-boneless", part: "protein", aisles: ["meat", "deli"], test: (t) => HAM.test(t) },
  { id: "beef-ground", part: "protein", aisles: ["meat", "frozen"], test: (t) => /(?<![a-z])(ground|hache)(?![a-z])/.test(t) && !has(PORK).test(t) && !/(?<![a-z])(turkey|dinde|lamb|agneau)(?![a-z])/.test(t) },
  { id: "beef-steak", part: "protein", aisles: ["meat", "frozen"], test: (t) => has(BEEF).test(t) && /(?<![a-z])(steaks?|biftecks?|sirloin|surlonge|striploin|contre-filet|ribeye|faux-filet|t-bone|tenderloin|filet mignon|bavette|flank)(?![a-z])/.test(t) || /(?<![a-z])(steaks?|biftecks?)(?![a-z])/.test(t) && !has(PORK).test(t) },
  { id: "beef-roast", part: "protein", aisles: ["meat", "frozen"], test: (t) => has(BEEF).test(t) && /(?<![a-z])(roasts?|roti|rotis|brisket|pointe de poitrine|blade|palette)(?![a-z])/.test(t) },
  { id: "beef-stew", part: "protein", aisles: ["meat", "frozen"], test: (t) => has(BEEF).test(t) && /(?<![a-z])(stewing|stew|cubes?|a bouillir|a ragout)(?![a-z])/.test(t) },
  { id: "pork-ribs", part: "protein", aisles: ["meat", "frozen"], test: (t) => /(?<![a-z])(ribs?|cotes levees)(?![a-z])/.test(t) },
  { id: "pork-chops", part: "protein", aisles: ["meat", "frozen"], test: (t) => has(PORK).test(t) && /(?<![a-z])(chops?|cotelettes?)(?![a-z])/.test(t) },
  { id: "pork-roast", part: "protein", aisles: ["meat", "frozen"], test: (t) => has(PORK).test(t) && /(?<![a-z])(roasts?|roti|loin|longe|tenderloin|filet|shoulder|epaule|soc|butt)(?![a-z])/.test(t) },
  { id: "pork-ground", part: "protein", aisles: ["meat", "frozen"], test: (t) => has(PORK).test(t) && /(?<![a-z])(ground|hache)(?![a-z])/.test(t) },
  { id: "pork", part: "protein", aisles: ["meat", "frozen"], test: (t) => has(PORK).test(t) },
  { id: "beef", part: "protein", aisles: ["meat", "frozen"], test: (t) => has(BEEF).test(t) },
  { id: "lamb", part: "protein", aisles: ["meat", "frozen"], test: (t) => /(?<![a-z])(lamb|agneau)(?![a-z])/.test(t) },
  { id: "tofu", part: "protein", aisles: ["meat", "deli", "produce", "dairy", "pantry", "other"], test: (t) => /(?<![a-z])(tofu|tempeh)(?![a-z])/.test(t) },
  { id: "meat", part: "protein", aisles: ["meat"], test: () => true },

  // ---- Starch (féculents) -----------------------------------------------------
  { id: "fries", part: "starch", aisles: ["frozen"], test: (t) => /(?<![a-z])(fries|frites|hash browns?|galettes de pommes de terre|tater tots|superfries)(?![a-z])/.test(t) },
  { id: "potatoes", part: "starch", aisles: ["produce", "frozen"], test: (t) => /(?<![a-z])(potato(es)?|patates?|pommes de terre|sweet potato(es)?|patates douces|yams?)(?![a-z])/.test(t) },
  { id: "rice", part: "starch", aisles: ["pantry"], test: (t) => /(?<![a-z])(rice|riz|basmati|jasmine|jasmin)(?![a-z])/.test(t) && !/(?<![a-z])(vinegar|vinaigre|cakes?|galettes|crackers?|noodles?|nouilles|paper|milk|boisson)(?![a-z])/.test(t) },
  { id: "pasta", part: "starch", aisles: ["pantry"], test: (t) => /(?<![a-z])(pasta|pates|spaghett?i|spaghettini|macaroni|penne|fusilli|rotini|linguine|fettuccine|lasagna noodles|egg noodles|noodles?|nouilles|vermicelles?|orzo|gnocchi)(?![a-z])/.test(t) && !/(?<![a-z])(sauces?|soupe?s?)(?![a-z])/.test(t) },
  { id: "grains", part: "starch", aisles: ["pantry"], test: (t) => /(?<![a-z])(quinoa|couscous|bulgur|boulghour|barley|orge|farro|polenta|semoule)(?![a-z])/.test(t) },
  { id: "bread", part: "starch", aisles: ["bakery"], test: (t) => /(?<![a-z])(bread|pain|pains|bagels?|baguettes?|buns?|kaisers?|tortillas?|wraps?|pitas?|naan|english muffins?|ciabatta)(?![a-z])/.test(t) },

  // ---- Vegetables (légumes) ---------------------------------------------------
  {
    id: "veg-frozen", part: "veg", aisles: ["frozen"],
    test: (t) => /(?<![a-z])(vegetables?|legumes|peas|pois|corn|mais|broccoli|brocoli|spinach|epinards|green beans|haricots|edamame|stir.?fry|mixed veg|macedoine|cauliflower|chou-fleur|carrots?|carottes?)(?![a-z])/.test(t),
  },
  {
    id: "fruit", part: null, aisles: ["produce"],
    test: (t) => /(?<![a-z])(apples?|pommes|bananas?|bananes?|oranges?|clementines?|mandarins?|mandarines?|lemons?|citrons?|limes?|grapes?|raisins|berries|fraises?|strawberr(y|ies)|blueberr(y|ies)|bleuets?|raspberr(y|ies)|framboises?|blackberr(y|ies)|mures|melons?|cantaloupes?|watermelons?|pasteques?|pears?|poires?|peach(es)?|peches?|nectarines?|plums?|prunes?|cherr(y|ies)|cerises?|kiwis?|mangoes?|mangues?|pineapples?|ananas|grapefruits?|pamplemousses?|pomegranates?|grenades?|papayas?|figs?|figues|cranberr(y|ies)|canneberges)(?![a-z])/.test(t) && !/(?<![a-z])(pommes de terre)(?![a-z])/.test(t),
  },
  { id: "veg", part: "veg", aisles: ["produce"], test: () => true },
];

const BY_ID = new Map(PRODUCT_GROUPS.map((g) => [g.id, g]));

export function productGroup(id) {
  return BY_ID.get(id) || null;
}

// The group for a deal: its aisle's own id when no finer group fits ("dairy",
// "pantry", "other"...), so every item has one.
export function productGroupFor(deal) {
  const aisle = deal.aisle || aisleFor(deal);
  const text = foldName(`${deal.item || ""} ${deal.matchName || ""}`);
  for (const group of PRODUCT_GROUPS) {
    if (group.aisles.includes(aisle) && group.test(text, aisle)) return group.id;
  }
  return aisle;
}

// Which part of a plate a group fills, or null.
export function plateKindOf(groupId) {
  return BY_ID.get(groupId)?.part ?? null;
}

// The name a deal is kept under in the product database: its flyer name,
// folded.
export const matchKeyOf = (deal) => foldName(deal.item).slice(0, 300);

// The group for a deal: a person's fix first (name -> group, from
// lib/productMatches.js loadProductFixes), then the rules.
export function groupWithFixes(deal, fixes) {
  return fixes?.get(matchKeyOf(deal)) || productGroupFor(deal);
}
