import { beforeEach, describe, expect, it } from "vitest";
import { comparablePrice } from "./priceCompare.js";
import {
  categorize,
  clearFlyerListCache,
  clearItemDetailCache,
  fetchFlippDeals,
  listFlippStores,
  needsDetails,
  nextFlyerStart,
  merchantMatches,
  normalizeFlippItem,
  parseFlippPrice,
  readFlyerItems,
  readFlyerList,
  regularPriceFor,
  toMatchName,
} from "./flipp.js";

// The flyer-list and item-page memories last a flyer week; each test starts clean.
beforeEach(() => {
  clearFlyerListCache();
  clearItemDetailCache();
});

// Shaped like Flipp's own responses (flyer list, then a flyer's items),
// including the banner and unpriced tiles a real flyer carries.
const FLYERS = {
  flyers: [
    { id: 101, merchant: "Metro", merchant_id: 1, valid_from: "2026-09-24T00:00:00-04:00", valid_to: "2026-09-30T23:59:59-04:00", categories: ["Groceries"] },
    { id: 102, merchant: "Super C", valid_to: "2026-09-30T23:59:59-04:00", categories: "Groceries, Pharmacy" },
    { id: 103, merchant: "Canadian Tire", categories: ["Hardware", "Home"] },
    { id: 104, merchant: "IGA", categories: [] },
  ],
};
const ITEMS = {
  101: {
    items: [
      { id: 1, name: "Boneless Skinless Chicken Breasts", price: "4.49", post_price_text: "/lb", cutout_image_url: "https://f.wishabi.net/c1.jpg", valid_to: "2026-09-30T23:59:59-04:00" },
      { id: 2, name: "Barilla Pasta, 900 g", pre_price_text: "2/", price: "5.00" },
      { id: 3, name: "Save on back to school", price: "" },
      { id: 4, name: "Atlantic Salmon Fillets", price: "19.82", post_price_text: "/kg" },
      { id: 1, name: "Boneless Skinless Chicken Breasts", price: "4.49", post_price_text: "/lb" },
    ],
  },
  102: [{ name: "Milk 2%, 4 L", price: "6.29", clean_image_url: "https://f.wishabi.net/m.jpg" }],
};

function fakeFetch(url) {
  const u = new URL(url);
  let body;
  if (u.pathname.endsWith("/flipp/flyers")) body = FLYERS;
  else body = ITEMS[u.pathname.split("/").pop()] ?? { items: [] };
  return Promise.resolve({ ok: true, json: () => Promise.resolve(body) });
}

describe("Flipp responses", () => {
  it("reads the flyer list in either shape", () => {
    expect(readFlyerList(FLYERS).map((f) => f.merchant)).toEqual(["Metro", "Super C", "Canadian Tire", "IGA"]);
    expect(readFlyerList(FLYERS.flyers)).toHaveLength(4);
    expect(readFlyerList(null)).toEqual([]);
    expect(readFlyerList(FLYERS)[1].categories).toEqual(["Groceries", "Pharmacy"]);
  });

  it("reads items under items, flyer_items or a bare array", () => {
    expect(readFlyerItems({ items: [1] })).toEqual([1]);
    expect(readFlyerItems({ flyer_items: [1, 2] })).toEqual([1, 2]);
    expect(readFlyerItems([3])).toEqual([3]);
    expect(readFlyerItems({})).toEqual([]);
  });
});

describe("parseFlippPrice", () => {
  it("keeps per-lb prices per lb", () => {
    expect(parseFlippPrice({ price: "4.49", post_price_text: "/lb" })).toEqual({ price: "$4.49/lb", unitPrice: 4.49, unitBasis: "lb" });
  });

  it("converts per-kg and per-100 g to per lb", () => {
    expect(parseFlippPrice({ price: "9.90", post_price_text: "/kg" })).toEqual({ price: "$9.90/kg", unitPrice: 4.49, unitBasis: "lb" });
    expect(parseFlippPrice({ price: "1.29", post_price_text: "/100 g" })).toEqual({ price: "$1.29/100 g", unitPrice: 5.85, unitBasis: "lb" });
  });

  it("reduces a multi-buy to one each price", () => {
    expect(parseFlippPrice({ pre_price_text: "2/", price: "7.00" })).toEqual({ price: "2/$7.00", unitPrice: 3.5, unitBasis: "each" });
    expect(parseFlippPrice({ pre_price_text: "3 for", price: "10" })).toEqual({ price: "3/$10.00", unitPrice: 3.33, unitBasis: "each" });
  });

  it("reads per-litre and each prices, and rejects unpriced tiles", () => {
    expect(parseFlippPrice({ price: "2.49", post_price_text: "L" })).toMatchObject({ unitPrice: 2.49, unitBasis: "L" });
    expect(parseFlippPrice({ current_price: 3.99 })).toEqual({ price: "$3.99", unitPrice: 3.99, unitBasis: "each" });
    expect(parseFlippPrice({ price: "", sale_story: "Save 30%" })).toBe(null);
    expect(parseFlippPrice({ price: "0" })).toBe(null);
  });

  it("finds the unit however the flyer words it", () => {
    // A per-lb price with its per-kg figure after it is per lb, not each.
    expect(parseFlippPrice({ price: "0.99", post_price_text: "/lb 2.18/kg" })).toEqual({ price: "$0.99/lb", unitPrice: 0.99, unitBasis: "lb" });
    expect(parseFlippPrice({ price: "0.99", post_price_text: "lb." })).toMatchObject({ unitBasis: "lb" });
    expect(parseFlippPrice({ price: "0.99", post_price_text: "per lb" })).toMatchObject({ unitBasis: "lb" });
    expect(parseFlippPrice({ price: "0.99", post_price_text: "la lb" })).toMatchObject({ unitBasis: "lb" });
    expect(parseFlippPrice({ price: "2.18", post_price_text: "/ kg" })).toMatchObject({ unitPrice: 0.99, unitBasis: "lb" });
    expect(parseFlippPrice({ price: "5.99", post_price_text: "ea." })).toEqual({ price: "$5.99", unitPrice: 5.99, unitBasis: "each" });
    expect(parseFlippPrice({ price: "5.99", post_price_text: "ch." })).toMatchObject({ unitBasis: "each" });
    expect(parseFlippPrice({ price: "4.99", post_price_text: "avec carte" })).toMatchObject({ unitBasis: "each" });
  });

  it("puts a pack size from the description on the name", () => {
    const bag = normalizeFlippItem({ name: "McIntosh Apples", price: "5.99", description: "3 lb bag, product of Quebec" }, { merchant: "Metro" });
    expect(bag.item).toBe("McIntosh Apples, 3 lb bag");
    expect(bag.unitBasis).toBe("each");
    const loose = normalizeFlippItem({ name: "McIntosh Apples", price: "0.99", post_price_text: "/lb 2.18/kg" }, { merchant: "Super C" });
    expect(loose).toMatchObject({ item: "McIntosh Apples", unitPrice: 0.99, unitBasis: "lb" });
    // Already sized: left alone.
    expect(normalizeFlippItem({ name: "Butter 454 g", price: "4.99", description: "1 lb" }, { merchant: "Metro" }).item).toBe("Butter 454 g");
  });

  it("reads a per-lb price from the description when the price fields have no unit", () => {
    // Maxi's Cortland apples: a bare 0.99, the weight only in the description.
    const maxi = { name: "Pommes Cortland", price: "0.99", description: "Produit du Québec, cat. Extra. 2,18/kg. Prix rég.: 1,69$/lb-3,73$/kg" };
    expect(parseFlippPrice(maxi)).toEqual({ price: "$0.99/lb", unitPrice: 0.99, unitBasis: "lb" });
    expect(normalizeFlippItem(maxi, { merchant: "Maxi" })).toMatchObject({ unitPrice: 0.99, unitBasis: "lb", regularPrice: 1.69 });
    // The per-kg figure alone, or the same price per lb, is enough.
    expect(parseFlippPrice({ price: "0.99", sale_story: "$2.18/kg" })).toMatchObject({ unitBasis: "lb" });
    expect(parseFlippPrice({ price: "1.99", description: "1,99 $/lb" })).toMatchObject({ unitBasis: "lb" });
    // A regular price per lb with no pack size: still per lb.
    expect(parseFlippPrice({ price: "0.99", description: "Reg. 1.69/lb" })).toMatchObject({ unitBasis: "lb" });
    // A bag whose text quotes a per-lb regular price stays each.
    expect(parseFlippPrice({ name: "Apples", price: "5.99", description: "3 lb bag. Reg. 2.49/lb" })).toMatchObject({ unitBasis: "each" });
    // A per-kg figure that isn't this price says nothing about it.
    expect(parseFlippPrice({ price: "5.99", description: "Ground beef 8.80/kg" })).toMatchObject({ unitBasis: "each" });
    // Multi-buys are each.
    expect(parseFlippPrice({ price: "5", pre_price_text: "2/", description: "2,18/kg" })).toMatchObject({ unitBasis: "each" });
  });

  it("names a French bag size", () => {
    const sac = normalizeFlippItem({ name: "Pommes Honeycrisp", price: "5.99", description: "Sac de 3 lb" }, { merchant: "Super C" });
    expect(sac).toMatchObject({ item: "Pommes Honeycrisp, 3 lb bag", unitBasis: "each" });
  });
});

describe("names and categories", () => {
  it("strips sizes, alternatives and trailing detail for matching", () => {
    expect(toMatchName("Barilla Pasta, 900 g")).toBe("barilla pasta");
    expect(toMatchName("Red or Green Peppers")).toBe("green peppers");
    expect(toMatchName("Pork Loin Chops or Roast")).toBe("pork loin chops");
    expect(toMatchName("Lean Ground Beef (Family Pack) 1.5 kg")).toBe("lean ground beef");
  });

  it("matches by the English name: the English half, the product after a variety list, French-only names translated", () => {
    expect(toMatchName("pommes Cortland, McIntosh, Lobo | apples, 4 lb bag")).toBe("apples");
    expect(toMatchName("POMMES MCINTOSH, SPARTAN, LOBO OU CORTLAND | MCINTOSH, SPARTAN, LOBO OR CORTLAND APPLES")).toBe("cortland apples");
    expect(toMatchName("CORTLAND, MCINTOSH OR SPARTAN APPLES")).toBe("spartan apples");
    expect(toMatchName("ANANAS, PRODUIT DU COSTA RICA OU CANTALOUP | PINEAPPLE, PRODUCT OF COSTA RICA OR CANTALOUPE")).toBe("pineapple");
    expect(toMatchName("POMMES CORTLAND OU MCINTOSH")).toBe("apples");
    expect(toMatchName("BŒUF HACHÉ MAIGRE")).toBe("lean ground beef");
    expect(toMatchName("POITRINES DE POULET EXCELDOR, 2 UN.")).toBe("chicken breasts");
    expect(toMatchName("HAUTS DE CUISSES DE POULET FRAIS DÉSOSSÉS")).toBe("fresh boneless chicken thighs");
    expect(toMatchName("CRÈME GLACÉE PREMIUM OU YOGOURT GLACÉ CHAPMAN'S, 2 L")).toBe("ice cream");
    expect(toMatchName("KRAFT PEANUT BUTTER, 2 kg")).toBe("kraft peanut butter");
    expect(toMatchName("TOURNEDOS DE POULET AVEC BACON SELECTION | SELECTION FROZEN CHICKEN TOURNEDOS WITH BACON")).toBe("selection frozen chicken tournedos");
  });

  // Real names from Quebec flyers that used to lose the product: the pot
  // pie, wings, burgers and cutlets all came out as plain "chicken".
  it("keeps the product in French names", () => {
    expect(toMatchName("PÂTÉ AU POULET IRRÉSISTIBLE, 1,2 kg")).toBe("chicken pie");
    expect(toMatchName("AILLES DE POULET BENNY & CO., 550 g")).toBe("chicken wings");
    expect(toMatchName("BURGERS AU POULET, SOUVLAKI OU TARTES AUX ÉPINARDS GRECQUE ARAHOVA, 490-678 G")).toBe("chicken burgers");
    expect(toMatchName("escalope de poulet PC Menu bleu, 590 g")).toBe("chicken cutlet");
    expect(toMatchName("PEPPERONI TRANCHÉ, CAPICOLLI OU SAUCISSE")).toBe("sliced pepperoni");
    expect(toMatchName("TOURNEDOS DE SAUMON")).toBe("salmon tournedos");
    expect(toMatchName("FILETS DE SOLE, 1100 g")).toBe("sole fillets");
    expect(toMatchName("LAIT CONDENSÉ SUCRÉ")).toBe("sweetened condensed milk");
    expect(toMatchName("LAIT AU CHOCOLAT")).toBe("chocolate milk");
    expect(toMatchName("TOMATES RAISINS")).toBe("grape tomatoes");
    expect(toMatchName("BOULETTES DE VIANDE")).toBe("meatballs");
    expect(toMatchName("GIGOT D'AGNEAU")).toBe("lamb leg");
    expect(toMatchName("RÔTI DE BAS DE PALETTE DÉSOSSÉ")).toBe("boneless blade roast");
    // Pâte is dough, pâté a pie, pâtes pasta.
    expect(toMatchName("PÂTE À TARTE FRANÇOIS HUBERT, 1 kg")).toBe("pie crust");
    expect(toMatchName("PÂTÉS ST-HUBERT, 675-800 G")).toBe("pies");
    expect(toMatchName("PÂTES ALIMENTAIRES BARILLA")).toBe("pasta");
    expect(toMatchName("ÉMINCÉ DE POITRINE DE DINDE MAPLE LEAF")).toBe("shaved turkey breast");
  });

  it("reads the French half when the English half doesn't name the product", () => {
    expect(toMatchName("ESCALOPE DE POULET PC MENU BLEU REFROIDI À L'AIR | AIR CHILLED, JUSQU'À/UP TO 590 G")).toBe("chicken cutlet");
    expect(toMatchName("Poulet à bouillir | frozen boiling chicken, 2,7 kg")).toBe("frozen boiling chicken");
  });

  it("picks the choice that names the product", () => {
    expect(toMatchName("OLD FASHIONED OR BLACK FOREST SMOKED HAM")).toBe("black forest smoked ham");
    expect(toMatchName("SCHNEIDERS, MAPLE LEAF OR MÈRE MICHEL SMOKED HAM")).toBe("mère michel smoked ham");
    expect(toMatchName("HOTHOUSE GRAPE, CHERRY OR MIXED TOMATOES")).toBe("mixed tomatoes");
    expect(toMatchName("pâté au boeuf ou au poulet Swanson | Swanson beef or chicken pie, 200 g")).toBe("swanson beef pie");
    expect(toMatchName("PC® BLUE MENU® GROUND CHICKEN OR MINCED TURKEY")).toBe("pc blue menu ground chicken");
  });

  it("sorts items into the app's categories, French or English", () => {
    expect(categorize("Boneless Chicken Breasts")).toBe("protein");
    expect(categorize("Poitrine de poulet")).toBe("protein");
    expect(categorize("Greek Yogurt")).toBe("dairy");
    expect(categorize("Hass Avocados")).toBe("produce");
    expect(categorize("Basmati Rice")).toBe("staple");
    expect(categorize("Dish soap")).toBe("other");
    expect(categorize("McCAFÉ GROUND COFFEE, 300 g")).toBe("staple");
  });

  it("matches store names without matching inside other words", () => {
    expect(merchantMatches("Super C", "super c")).toBe(true);
    expect(merchantMatches("IGA extra", "IGA")).toBe(true);
    expect(merchantMatches("BIGAR", "IGA")).toBe(false);
  });
});

describe("normalizeFlippItem", () => {
  it("builds a FlyerDeal from an item and its flyer", () => {
    const flyer = { merchant: "Metro", validTo: "2026-09-30T23:59:59-04:00" };
    expect(normalizeFlippItem(ITEMS[101].items[0], flyer)).toEqual({
      store: "Metro",
      item: "Boneless Skinless Chicken Breasts",
      matchName: "boneless skinless chicken breasts",
      price: "$4.49/lb",
      unitPrice: 4.49,
      unitBasis: "lb",
      category: "protein",
      validUntil: "2026-09-30",
      regularPrice: null,
      imageUrl: "https://f.wishabi.net/c1.jpg",
    });
    expect(normalizeFlippItem({ name: "", price: "1" }, flyer)).toBe(null);
  });

  // A case of 12 cans of 341 to 355 mL: priced per L for the whole case,
  // not as one 355 mL can ($104/L).
  it("reads a case's count and size range from the description", () => {
    const beer = normalizeFlippItem(
      { name: "BIÈRE ARCHIBALD, BRASSEUR DE MONTRÉAL, UNIBROUE | BEER", price: "21.99", description: "caisse, bout ou canettes 12/341-355 ml,\nchoix varié, consigne" },
      { merchant: "Super C" }
    );
    expect(beer.item).toMatch(/12\/341-355 ml$/);
    // A size range ("341-355 ml") has no single size: compared by the case.
    expect(comparablePrice(beer)).toEqual({ price: 21.99, basis: "each" });
  });

  // Metro's "375 points à l'achat d'un pâté au poulet, valeur de 3$" came
  // through as a $3.00 pot pie at $1.13/lb, "72% under Quebec's average".
  it("doesn't read a points value or a free item as a price", () => {
    const flyer = { merchant: "Metro", validTo: "2026-10-07" };
    const points = normalizeFlippItem(
      { name: "PÂTÉ AU POULET IRRÉSISTIBLE", price: "3.0", sale_story: "375 points à l'achat d'un pâté au poulet Irrésistible, Valuer de 3$", description: "format écono 1,2 kg" },
      flyer
    );
    expect(points).toMatchObject({ price: "Points offer", unitPrice: null, unitBasis: null, regularPrice: null, matchName: "chicken pie" });
    const free = normalizeFlippItem(
      {
        name: "GRATUIT VIANDES CUISINÉES MAPLE LEAF | MAPLE LEAF COOKED MEATS",
        price: "8.49",
        pre_price_text: "ANNOUNCÉ À",
        sale_story: "gratuit voir réduction sur reçu de caisse à l'achat de bacon Maple Leaf Valeur de 8,49$",
      },
      flyer
    );
    expect(free).toMatchObject({ price: "Free with purchase", unitPrice: null });
    const bundle = normalizeFlippItem({ name: "SAUCISSES COCKTAIL HYGRADE", price: "15.99", pre_price_text: "ANNOUNCÉ À", sale_story: "Valeur de 6,98$" }, flyer);
    expect(bundle).toMatchObject({ price: "Worth $6.98", unitPrice: null });
    // Points on top of a real price keep the price.
    const pumpkin = normalizeFlippItem({ name: "GROSSE CITROUILLE | LARGE PUMPKIN", price: "5.0", sale_story: "Obtenez PC Optimum 1 500 pts, 1.50$ remise en points" }, flyer);
    expect(pumpkin).toMatchObject({ price: "$5.00", unitPrice: 5 });
    const muffins = normalizeFlippItem({ name: "MUFFINS 6 UN.", price: "6.0", sale_story: "Obtenez PC Optimum 2 000 pts Valeur de $2" }, flyer);
    expect(muffins).toMatchObject({ unitPrice: 6 });
  });
});

describe("fetchFlippDeals", () => {
  it("imports the chosen grocery stores' priced items once each", async () => {
    const result = await fetchFlippDeals({ postalCode: "h2t 2s3", stores: ["Metro", "Super C", "Canadian Tire"], fetchImpl: fakeFetch });
    expect(result.flyers.map((f) => f.merchant)).toEqual(["Metro", "Super C"]);
    expect(result.failed).toEqual([]);
    expect(result.deals.map((d) => [d.store, d.item, d.price])).toEqual([
      ["Metro", "Boneless Skinless Chicken Breasts", "$4.49/lb"],
      ["Metro", "Barilla Pasta, 900 g", "2/$5.00"],
      ["Metro", "Atlantic Salmon Fillets", "$19.82/kg"],
      ["Super C", "Milk 2%, 4 L", "$6.29"],
    ]);
    expect(result.deals[3]).toMatchObject({ imageUrl: "https://f.wishabi.net/m.jpg", validUntil: "2026-09-30", category: "dairy" });
  });

  it("looks up the photo of an item its flyer lists without one", async () => {
    const lookups = [];
    const fetchWithItems = (url) => {
      const u = new URL(url);
      if (u.pathname.includes("/flipp/items/")) {
        lookups.push(u.pathname.split("/").pop());
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ item: { cutout_image_url: `https://f.wishabi.net/${lookups.at(-1)}.jpg` } }) });
      }
      return fakeFetch(url);
    };
    const result = await fetchFlippDeals({ postalCode: "H2T2S3", stores: ["Metro"], fetchImpl: fetchWithItems });
    const pasta = result.deals.find((d) => d.item.startsWith("Barilla"));
    expect(lookups).toContain(String(pasta && ITEMS["101"].items.find((i) => i.name.startsWith("Barilla")).id));
    expect(pasta.imageUrl).toMatch(/^https:\/\/f\.wishabi\.net\/.+\.jpg$/);
  });

  it("takes every grocery flyer when no stores are chosen, and reports a flyer that fails", async () => {
    const failing = (url) =>
      url.includes("/flyers/104") ? Promise.resolve({ ok: false, status: 500 }) : fakeFetch(url);
    const result = await fetchFlippDeals({ postalCode: "H2T2S3", fetchImpl: failing });
    // The flyer that couldn't be read isn't one of this account's flyers.
    expect(result.flyers.map((f) => f.merchant)).toEqual(["Metro", "Super C"]);
    expect(result.failed).toEqual(["IGA: Flipp answered 500 for /flipp/flyers/104"]);
  });

  it("tags each deal with its flyer, and only lists a flyer that's already saved", async () => {
    const asked = [];
    const counting = (url) => {
      asked.push(new URL(url).pathname);
      return fakeFetch(url);
    };
    const result = await fetchFlippDeals({ postalCode: "H2T2S3", stores: ["Metro", "Super C"], known: new Set(["101"]), fetchImpl: counting });
    expect(result.flyers.map((f) => [f.id, f.merchant, f.known])).toEqual([["101", "Metro", true], [expect.any(String), "Super C", false]]);
    expect(asked.some((p) => p.endsWith("/flyers/101"))).toBe(false);
    expect(result.deals.map((d) => [d.store, d.flyerId])).toEqual([["Super C", result.flyers[1].id]]);
  });
});

describe("regularPriceFor", () => {
  const priced = { unitPrice: 4.49 };
  it("reads the usual price from Save / Reg. texts", () => {
    expect(regularPriceFor({ sale_story: "SAVE $2.00" }, priced)).toBe(6.49);
    expect(regularPriceFor({ sale_story: "Économisez 1,50 $" }, priced)).toBe(5.99);
    expect(regularPriceFor({ sale_story: "SAVE 25%" }, priced)).toBe(5.99);
    expect(regularPriceFor({ description: "Reg. $6.99" }, priced)).toBe(6.99);
  });

  it("ignores up-to savings and prices that don't add up", () => {
    expect(regularPriceFor({ sale_story: "SAVE UP TO $3" }, priced)).toBeNull();
    expect(regularPriceFor({ description: "Reg. $3.99" }, priced)).toBeNull();
    expect(regularPriceFor({}, priced)).toBeNull();
  });

  // From IGA's and Metro's real items: the sale is per lb, the regular
  // price per kg.
  it("converts a per-kg regular price to the per-lb sale's unit", () => {
    const at = (item) => regularPriceFor(item, parseFlippPrice(item));
    expect(at({ name: "FRENCH ROAST", price: "11.99", price_text: "/lb $26.43/kg", description: "Without pork fat\n\nRég. 30,19$/kg" })).toBe(13.69);
    expect(at({ name: "FRESH PORK LOIN HALF", price: "3.99", price_text: "/lb $8.80/kg", description: "Rég. 12,19$/kg" })).toBe(5.53);
    expect(at({ name: "PORC NAGANO FRESH PORK LOIN CHOPS", price: "12.99", price_text: "/lb $28.64/kg", description: "Coupe hôtel\nReg. $29.99/kg" })).toBe(13.6);
    // A per-kg range whose low end isn't above the sale: no regular price.
    expect(at({ name: "FILETS DE PORC FRAIS", price: "3.77", price_text: "/lb - 8,31$/kg", description: "prix membre 8,31/kg\nreg. 7,97 à 16,59/kg" })).toBe(null);
    // Per lb stays per lb.
    expect(at({ name: "CÔTELETTES DE PORC FRAIS", price: "4.99", price_text: "/lb", description: "11,00/kg\nreg. 6,99/lb - 15,41/kg" })).toBe(6.99);
    expect(at({ name: "biftecks ou rôti de contre-filet", price: "9.99", price_text: "/lb", description: "reg. de 20,77/lb - 45,80/kg à\n23,51/lb - 51,82/kg" })).toBe(20.77);
  });

  // Metro's chicken legs came through as "Reg. $9.99/lb, 60% off": Flipp's
  // original_price was the per-kg figure (the flyer prints reg. 4,99/lb).
  it("reads Flipp's original price as per kg when the item text shows it is", () => {
    const at = (item) => regularPriceFor(item, parseFlippPrice(item));
    const legs = { name: "CUISSES DE POULET FRAIS AVEC DOS", price: "3.99", price_text: "/lb - 8,80$/kg", original_price: "9.99", dollars_off: 6, percent_off: 60, description: "" };
    expect(at(legs)).toBe(4.53);
    // Peppers: the regular per kg (8,80) matches 3.99/lb, so 3.99 is per lb.
    const peppers = { name: "POIVRONS", price: "1.48", price_text: "/lb", original_price: "3.99", dollars_off: 2.51, percent_off: 63, description: "3,26/kg\n8,80/kg" };
    expect(at(peppers)).toBe(3.99);
    // No per-kg figure at all: the original stands.
    expect(at({ name: "LARGE SEEDLESS RED GRAPES", price: "1.99", price_text: "/lb", original_price: "4.99", dollars_off: 3, percent_off: 60 })).toBe(4.99);
  });
});

// Shaped like Flipp's real answers (October 2026): the flyer list has only
// the name, the bare price, a print id and a discount %; the units, the
// description, the regular price and "rabais de" are on each item's page.
describe("fetchFlippDeals with each item's own page", () => {
  const FLYER_LIST = { flyers: [{ id: 7, merchant: "Super C", categories: ["Groceries"] }, { id: 8, merchant: "Maxi", categories: ["Groceries"] }] };
  const LIST = {
    7: { items: [
      { id: 71, name: "pommes Cortland, McIntosh, Lobo | apples", price: "5.99", discount: 14 },
      { id: 72, name: "vin rouge ou blanc Les Trois Pignons, Ciao Amore | red or white wine", price: "3.0" },
      { id: 73, name: "cuisses de poulet frais | fresh chicken legs", price: "3.99", discount: 60 },
      { id: 74, name: "yogourt grec | Greek yogurt", price: "7.0" },
      { id: 75, name: "jambon tranché | sliced ham", price: "1.49" },
      { id: 76, name: "VIN ROUGE OU BLANC | RED OR WHITE WINE", price: "", discount: null },
    ] },
    8: { items: [{ id: 81, name: "POMMES CORTLAND OU MCINTOSH", price: "0.99", print_id: "20914172001_KG", discount: 41 }] },
  };
  const PAGES = {
    71: { item: { description: "produit du Québec, Canada de fantaisie, sac 4 lb", current_price: "5.99", original_price: "6.99", dollars_off: 1, percent_off: 14, cutout_image_url: "https://f.wishabi.net/a.jpg" } },
    72: { item: { description: "750 ml, choix varié", pre_price_text: "rebais de", current_price: "3.0" } },
    73: { item: { price_text: "/lb - 8,80$/kg", current_price: "3.99", original_price: "9.99", dollars_off: 6, percent_off: 60 } },
    74: { item: { pre_price_text: "2/", price_text: "ou 4,99$ l'unité", description: "500 g" } },
    75: { item: { price_text: "le 100 g" } },
    81: { item: { description: "Produit du Québec, catégorie Canada de fantaisie 2,18/kg" } },
  };
  const pagesSeen = [];
  const fetchReal = (url) => {
    const u = new URL(url);
    const id = u.pathname.split("/").pop();
    let body;
    if (u.pathname.endsWith("/flipp/flyers")) body = FLYER_LIST;
    else if (u.pathname.includes("/items/")) {
      pagesSeen.push(id);
      body = PAGES[id] ?? { item: {} };
    } else body = LIST[id] ?? { items: [] };
    return Promise.resolve({ ok: true, json: () => Promise.resolve(body) });
  };

  it("prices every item from its page: units, bag sizes, regular prices and amounts off", async () => {
    const { deals } = await fetchFlippDeals({ postalCode: "H2T2S3", stores: ["Super C", "Maxi"], fetchImpl: fetchReal });
    const find = (re) => deals.find((d) => re.test(d.item));

    // A 4 lb bag: named with its size (so it's compared per lb), regular price kept.
    expect(find(/Lobo/).item).toBe("pommes Cortland, McIntosh, Lobo | apples, 4 lb bag");
    expect(find(/Lobo/)).toMatchObject({ unitPrice: 5.99, unitBasis: "each", regularPrice: 6.99, imageUrl: "https://f.wishabi.net/a.jpg" });
    // "rabais de 3$" is $3 off, not a $3 wine.
    expect(find(/Trois Pignons/)).toMatchObject({ price: "$3.00 off", unitPrice: null, unitBasis: null, regularPrice: null });
    // Unit from price_text; original_price 9.99 is per kg next to the
    // "8,80$/kg" sale, so $4.53/lb regular (not 9.99/lb, "60% off").
    expect(find(/cuisses/)).toMatchObject({ price: "$3.99/lb", unitPrice: 3.99, unitBasis: "lb", regularPrice: 4.53 });
    // "2/" from the page; "l'unité" is not litres.
    expect(find(/yogourt/)).toMatchObject({ price: "2/$7.00", unitPrice: 3.5, unitBasis: "each" });
    // "le 100 g" -> per lb.
    expect(find(/jambon/)).toMatchObject({ price: "$1.49/100 g", unitPrice: 6.76, unitBasis: "lb" });
    // Maxi's _KG print id: priced per lb.
    expect(deals.find((d) => d.store === "Maxi")).toMatchObject({ price: "$0.99/lb", unitPrice: 0.99, unitBasis: "lb" });
    // Unpriced tiles aren't looked up.
    expect(pagesSeen).not.toContain("76");
  });

  it("falls back to the list's own fields when item pages can't be read", async () => {
    const down = (url) =>
      url.includes("/items/") ? Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({}) }) : fetchReal(url);
    const { deals } = await fetchFlippDeals({ postalCode: "H2T2S3", stores: ["Maxi"], fetchImpl: down });
    expect(deals).toEqual([expect.objectContaining({ item: "POMMES CORTLAND OU MCINTOSH", unitPrice: 0.99, unitBasis: "lb" })]);
  });
});

describe("amounts off", () => {
  it("works out the price from the regular price when the item gives one", () => {
    expect(parseFlippPrice({ price: "3", pre_price_text: "Rabais de", original_price: "17.59" })).toEqual({ price: "$14.59", unitPrice: 14.59, unitBasis: "each" });
    expect(parseFlippPrice({ price: "3", pre_price_text: "SAVE", description: "750 ml. Reg. 17,59" })).toMatchObject({ unitPrice: 14.59 });
    expect(parseFlippPrice({ price: "3", pre_price_text: "économisez" })).toEqual({ price: "$3.00 off", unitPrice: null, unitBasis: null });
  });

  it("reads regular prices from Flipp's own fields, not 'up to' savings", () => {
    const priced = (item) => normalizeFlippItem({ name: "Cheese", ...item }, { merchant: "Super C" });
    expect(priced({ price: "5.97", original_price: "8.99" }).regularPrice).toBe(8.99);
    expect(priced({ price: "4.99", dollars_off: 1 }).regularPrice).toBe(5.99);
    expect(priced({ price: "0.99", percent_off: 50 }).regularPrice).toBe(1.98);
    expect(priced({ price: "4.97", dollars_off: 4.02, sale_story: "jusqu'à 4.02$ d'économie" }).regularPrice).toBe(null);
    // Per kg on the flyer: the regular price converts the same way.
    expect(priced({ price: "9.90", post_price_text: "/kg", original_price: "13.20" })).toMatchObject({ unitPrice: 4.49, regularPrice: 5.99 });
  });
});

describe("asking Flipp as little as possible", () => {
  const now = new Date("2026-12-18T15:00:00Z"); // a Friday: this flyer week began Thu Dec 17
  const LIST = { flyers: [{ id: 9, merchant: "Metro", valid_from: "2026-12-17T00:00:00-05:00", categories: ["Groceries"] }] };
  const ITEMS9 = {
    items: [
      { id: 91, name: "Chicken thighs", price: "2.99" },
      { id: 92, name: "Chicken thighs", price: "2.99" }, // the same tile on another page
      { id: 93, name: "Paper towels, 6 rolls", price: "7.99" },
      { id: 94, name: "Greek yogurt", price: "5.00" },
    ],
  };
  function counter(over = {}) {
    const asked = [];
    const fetchImpl = (url) => {
      const u = new URL(url);
      asked.push(u.pathname + u.search);
      if (over[u.pathname]) return Promise.resolve(over[u.pathname]);
      let body = { items: [] };
      if (u.pathname.endsWith("/flipp/flyers")) body = LIST;
      else if (u.pathname.endsWith("/flyers/9")) body = ITEMS9;
      else if (u.pathname.includes("/items/")) body = { item: { description: "500 g" } };
      return Promise.resolve({ ok: true, json: () => Promise.resolve(body) });
    };
    return { asked, fetchImpl };
  }

  it("looks up a repeated tile once, skips household items, and counts every request", async () => {
    const { asked, fetchImpl } = counter();
    const result = await fetchFlippDeals({ postalCode: "H2T2S3", stores: ["Metro"], fetchImpl, now });
    const pages = asked.filter((p) => p.includes("/items/"));
    expect(pages.map((p) => p.split("/").pop().split("?")[0])).toEqual(["91", "94"]);
    expect(result.calls).toBe(asked.length); // list + flyer + 2 pages
    expect(result.calls).toBe(4);
    expect(result.details).toEqual({ looked: 2, reused: 1, skipped: 1 });
    // The repeated tile still gets the page's details.
    expect(result.deals.filter((d) => d.item.startsWith("Chicken thighs"))).toHaveLength(1);
    expect(result.deals.find((d) => d.item.startsWith("Paper towels"))).toBeTruthy();
  });

  it("asks for a postal code's flyer list once a week, for every account and the store picker", async () => {
    const { asked, fetchImpl } = counter();
    await fetchFlippDeals({ postalCode: "H2T2S3", stores: ["Metro"], fetchImpl, now });
    await fetchFlippDeals({ postalCode: "h2t 2s3", stores: ["Metro"], known: new Set(["9"]), fetchImpl, now });
    expect(await listFlippStores("H2T2S3", { fetchImpl, now })).toEqual(["Metro"]);
    expect(asked.filter((p) => p.startsWith("/flipp/flyers?"))).toHaveLength(1);
    // Next week it asks again.
    await listFlippStores("H2T2S3", { fetchImpl, now: new Date("2026-12-24T15:00:00Z") });
    expect(asked.filter((p) => p.startsWith("/flipp/flyers?"))).toHaveLength(2);
  });

  it("doesn't keep a list from before this week's flyers went up", async () => {
    const stale = { flyers: [{ id: 5, merchant: "Metro", valid_from: "2026-12-10T00:00:00-05:00", categories: ["Groceries"] }] };
    const { asked, fetchImpl } = counter({ "/flipp/flyers": { ok: true, json: () => Promise.resolve(stale) } });
    await listFlippStores("H2T2S3", { fetchImpl, now });
    await listFlippStores("H2T2S3", { fetchImpl, now });
    expect(asked.filter((p) => p.startsWith("/flipp/flyers?"))).toHaveLength(2);
  });

  it("doesn't look up an item page again when a flyer is read a second time that week", async () => {
    const { asked, fetchImpl } = counter();
    await fetchFlippDeals({ postalCode: "H2T2S3", stores: ["Metro"], fetchImpl, now });
    const second = await fetchFlippDeals({ postalCode: "H2T2S3", stores: ["Metro"], fetchImpl, now });
    expect(asked.filter((p) => p.includes("/items/"))).toHaveLength(2);
    expect(second.calls).toBe(1); // only the flyer itself
    expect(second.deals.find((d) => d.item.startsWith("Greek yogurt")).item).toMatch(/500 g/);
  });

  it("stops at once when Flipp refuses us", async () => {
    const { asked, fetchImpl } = counter({ "/flipp/items/91": { ok: false, status: 403, json: () => Promise.resolve({}) } });
    const result = await fetchFlippDeals({ postalCode: "H2T2S3", stores: ["Metro"], fetchImpl, now });
    expect(result.blocked).toEqual({ status: 403 });
    expect(result.deals).toEqual([]);
    expect(asked.filter((p) => p.includes("/items/")).length).toBeLessThanOrEqual(2);
  });

  it("knows which items need their page", () => {
    expect(needsDetails({ id: 1, name: "Apples", price: "1.99" })).toBe(true);
    expect(needsDetails({ id: 1, name: "Dish soap", price: "1.99" })).toBe(false);
    expect(needsDetails({ id: 1, name: "Banner", price: "" })).toBe(false);
  });

  it("pauses until the next Thursday's flyers", () => {
    expect(nextFlyerStart(now).toISOString()).toBe("2026-12-24T12:00:00.000Z");
  });
});
