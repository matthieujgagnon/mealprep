import { describe, expect, it } from "vitest";
import {
  buildIngredients,
  dealSavings,
  dealVerdict,
  frenchProductName,
  ingredientKeyOf,
  ingredientNames,
  savingText,
  sliceIngredients,
  splitBilingual,
  RANKS,
  alsoOnSaleRows,
} from "./flyerIngredients.js";
import { setLang } from "../i18n/index.js";

const deal = (id, store, item, unitPrice, unitBasis = "each", extra = {}) => ({
  id,
  store,
  item,
  matchName: item.toLowerCase(),
  price: `$${unitPrice}`,
  unitPrice,
  unitBasis,
  aisle: "produce",
  ...extra,
});

describe("splitBilingual", () => {
  it("splits English | French names", () => {
    expect(splitBilingual("Kiwis | kiwis")).toEqual({ en: "Kiwis", fr: "kiwis" });
    expect(splitBilingual("Bananas")).toEqual({ en: "Bananas", fr: null });
    // Quebec flyers usually put the French first.
    expect(splitBilingual("pommes Cortland, McIntosh, Lobo | apples, 4 lb bag")).toEqual({ en: "apples, 4 lb bag", fr: "pommes Cortland, McIntosh, Lobo" });
    expect(splitBilingual("BŒUF HACHÉ MAIGRE | LEAN GROUND BEEF")).toEqual({ en: "LEAN GROUND BEEF", fr: "BŒUF HACHÉ MAIGRE" });
    expect(splitBilingual("Bananas | bananes importées")).toEqual({ en: "Bananas", fr: "bananes importées" });
  });
});

describe("ingredientKeyOf", () => {
  it("drops brand, size and filler words", () => {
    expect(ingredientKeyOf({ item: "Maple Leaf Bacon, 375 g" })).toBe("bacon");
    expect(ingredientKeyOf({ item: "Fresh boneless chicken breasts" })).toBe("chicken breast");
    expect(ingredientKeyOf({ item: "Bananas | bananes importées" })).toBe("banana");
  });
});

describe("buildIngredients", () => {
  const today = new Date("2026-10-01T16:00:00Z"); // noon on Oct 1 in Quebec
  const deals = [
    deal(1, "Metro", "Bananas | bananes", 0.89, "lb", { validUntil: "2026-10-03" }),
    deal(2, "Super C", "Bananas", 0.79, "lb", { imageUrl: "https://x/b.jpg" }),
    deal(3, "Maxi", "Bananas", 0.84, "lb"),
    deal(4, "Metro", "Maple Leaf bacon, 375 g", 5.99, "each", { aisle: "meat" }),
    deal(5, "Super C", "Bacon", 4.99, "each", { aisle: "meat", sixMonthLow: 4.99, sixMonthHigh: 7.99, usualPrice: 6.99, pastLow: 5.49, pastWeeks: 8 }),
    deal(6, "Metro", "Peanut butter", 3.99, "each", { aisle: "pantry" }),
    deal(7, "Metro", "Butter", 4.49, "each", { aisle: "dairy" }),
  ];
  const list = buildIngredients(deals, { storeOrder: ["Metro", "Super C", "Maxi"], today });
  const byKey = Object.fromEntries(list.map((g) => [g.key, g]));

  it("groups the same ingredient across stores, with each store's tile", () => {
    const bananas = byKey.banana;
    expect(bananas.name).toBe("Bananas");
    expect(bananas.sub).toBe("bananes");
    expect(bananas.tiles.map((d) => d.store)).toEqual(["Metro", "Super C", "Maxi"]);
    expect(bananas.best.store).toBe("Super C");
    expect(bananas.lo).toBe(0.79);
    expect(bananas.gap).toBeCloseTo(0.1 / 0.89, 5);
    expect(bananas.photoDeal.id).toBe(2);
    expect(bananas.endsIn).toBe(2);
  });

  it("puts branded bacon with bacon but keeps peanut butter apart from butter", () => {
    expect(byKey.bacon.variants.map((d) => d.id)).toEqual([5, 4]);
    expect(byKey["peanut butter"].variants).toHaveLength(1);
    expect(byKey.butter.variants).toHaveLength(1);
  });

  it("scores by the saving, then range position and store gap", () => {
    expect(byKey.bacon.t).toBe(0);
    // At its 6-month low: the saving under its usual price, plus range and gap.
    expect(byKey.bacon.low).toBe(true);
    expect(byKey.bacon.saving).toMatchObject({ why: "under its usual price" });
    expect(byKey.bacon.score).toBeGreaterThan(byKey.bacon.saving.pct);
    expect(byKey.butter.score).toBe(0);
    expect([...list].sort(RANKS.best.sort)[0].key).toBe("bacon");
  });

  it("keeps only one store's prices when a store is picked", () => {
    const superC = buildIngredients(deals, { store: "Super C", today });
    expect(superC.map((g) => g.key).sort()).toEqual(["bacon", "banana"]);
    expect(superC.find((g) => g.key === "banana").gap).toBe(0);
  });

  it("slices by aisle, by end date and by freezing", () => {
    const aisles = [
      { id: "produce", label: "Fruits & vegetables" },
      { id: "meat", label: "Meat & poultry" },
      { id: "dairy", label: "Dairy & eggs" },
      { id: "pantry", label: "Pantry" },
    ];
    expect(sliceIngredients(list, "category", aisles).map((g) => g.name)).toEqual([
      "Fruits & vegetables",
      "Meat & poultry",
      "Dairy & eggs",
      "Pantry",
    ]);
    expect(sliceIngredients(list, "ends", aisles)[0]).toMatchObject({ name: "Ends within 2 days" });
    expect(sliceIngredients(list, "freeze", aisles).map((g) => g.name)).toEqual(["Eat fresh"]);
  });

  it("compares a bag with loose apples per lb, not $5.99 against 99 cents", () => {
    const apples = buildIngredients(
      [
        deal(20, "Metro", "McIntosh apples, 3 lb bag", 5.99, "each", { comparePrice: 2.0, compareBasis: "lb" }),
        deal(21, "Super C", "McIntosh apples", 0.99, "lb"),
      ],
      { storeOrder: ["Metro", "Super C"], today }
    )[0];
    expect(apples.mainBasis).toBe("lb");
    expect(apples.best.store).toBe("Super C");
    expect(apples.lo).toBe(0.99);
    expect(apples.hi).toBe(2.0);
    expect(apples.gap).toBeCloseTo((2.0 - 0.99) / 2.0, 5);
  });
});

describe("what a product is", () => {
  const deal = (id, item) => ({ id, store: "Metro", item, matchName: item, unitPrice: 4, unitBasis: "each" });

  it("names a product by what comes before 'with'", () => {
    const groups = buildIngredients([deal(1, "selection frozen chicken tournedos with bacon"), deal(2, "maple leaf bacon"), deal(3, "bacon")]);
    expect(groups.map((g) => [g.name, g.variants.length])).toEqual(
      expect.arrayContaining([["Frozen chicken tournedos", 1], ["Bacon", 2]])
    );
  });

  // The Chicken card used to hold a pot pie, wings, burgers, mock chicken
  // and hot cooked chicken (names as the server now matches them).
  it("keeps every kind of chicken on its own card", () => {
    const groups = buildIngredients([
      deal(1, "chicken pie"),
      deal(2, "chicken wings"),
      deal(3, "chicken burgers"),
      deal(4, "chicken cutlet"),
      deal(5, "hot cooked chicken"),
      deal(6, "frozen boiling chicken"),
      deal(7, "gaspésien mock chicken"),
      deal(8, "ricardo roasted portuguese chicken"),
      deal(9, "irrésistible chicken breast strips"),
      deal(10, "fresh boneless chicken breasts"),
      deal(11, "prix club fresh boneless chicken breasts"),
      deal(12, "ferme des voltigeurs organic whole chicken"),
      deal(13, "chicken"),
    ]);
    const chicken = groups.find((g) => g.key === "chicken");
    // Only a whole chicken joins plain chicken.
    expect(chicken.variants.map((d) => d.id).sort()).toEqual([12, 13]);
    expect(groups.find((g) => g.key === "chicken breast").variants).toHaveLength(2);
    expect(groups).toHaveLength(11);
  });

  it("keeps a food-made product apart from the food it ends with", () => {
    const groups = buildIngredients([deal(1, "irresistible mini pizza bagels"), deal(2, "selection sliced bagels"), deal(3, "bagels")]);
    const names = groups.map((g) => g.name);
    expect(names).toContain("Pizza bagels");
    expect(groups.find((g) => g.name === "Pizza bagels").variants).toHaveLength(1);
  });
});


describe("store gaps", () => {
  it("counts a real gap between stores, not two different products on one card", () => {
    const real = buildIngredients([
      deal(1, "Maxi", "Chicken legs", 1.99, "lb"),
      deal(2, "Metro", "Chicken legs", 3.99, "lb"),
    ])[0];
    expect(real.gap).toBeCloseTo(0.5, 2);
    // $2.15/lb tub vs $30.27/lb tubes: not the same product.
    const yogurt = buildIngredients([
      deal(1, "Maxi", "Yogurt", 2.15, "lb"),
      deal(2, "Super C", "Yogurt", 30.27, "lb"),
    ])[0];
    expect(yogurt.gap).toBe(0);
  });
});

describe("what's really on sale", () => {
  const base = { store: "Metro", unitBasis: "lb" };

  it("reads the saving from the flyer's regular price, Quebec's average or the usual price", () => {
    expect(dealSavings({ ...base, unitPrice: 0.99, regularPrice: 1.69 })).toEqual({ pct: expect.closeTo(0.414, 2), why: "off the regular price", basis: "regular" });
    expect(dealSavings({ ...base, unitPrice: 0.99, baseline: { pct: -64 } })).toEqual({ pct: 0.64, why: "under Quebec's average", basis: "quebec" });
    // Measured from the usual (middle) price, never from the highest week.
    expect(dealSavings({ ...base, unitPrice: 4.49, sixMonthLow: 4.49, sixMonthHigh: 6.99, usualPrice: 5.49, rangeSource: "store" })).toEqual({
      pct: expect.closeTo(0.182, 2),
      why: "under its usual price",
      basis: "usual",
    });
    expect(dealSavings({ ...base, unitPrice: 4.49, sixMonthLow: 4.49, sixMonthHigh: 6.99, usualPrice: 4.59, rangeSource: "store" })).toBe(null);
    // The biggest of them wins.
    expect(dealSavings({ ...base, unitPrice: 0.99, regularPrice: 1.69, baseline: { pct: -64 } }).why).toBe("under Quebec's average");
    // An amount off with no price is still a sale.
    expect(dealSavings({ ...base, unitPrice: null, unitBasis: null, price: "$3.00 off" })).toEqual({ pct: null, why: "$3.00 off", basis: "off" });
  });

  it("doesn't call a regular price, or a price near Quebec's average, a sale", () => {
    expect(dealSavings({ ...base, unitPrice: 14.99 })).toBe(null);
    expect(dealSavings({ ...base, unitPrice: 2.5, baseline: { pct: -5 } })).toBe(null);
    expect(dealSavings({ ...base, unitPrice: 5, regularPrice: 5.1 })).toBe(null);
  });

  it("ranks the biggest saving first and flags each ingredient on sale or not", () => {
    const groups = buildIngredients([
      { id: 1, ...base, item: "Apples", matchName: "apples", unitPrice: 0.99, regularPrice: 1.69 },
      { id: 2, ...base, item: "Pork chops", matchName: "pork chops", unitPrice: 1.99, regularPrice: 4.99 },
      { id: 3, ...base, item: "Wine", matchName: "wine", unitPrice: 14.99, unitBasis: "each" },
    ]);
    const ranked = [...groups].sort(RANKS.best.sort).map((g) => [g.name, g.onSale]);
    expect(ranked).toEqual([["Pork chops", true], ["Apples", true], ["Wine", false]]);
  });
});

describe("dealVerdict: would I buy it?", () => {
  const base = { store: "Maxi", item: "Thing", price: "$2.00", unitPrice: 2, unitBasis: "each" };

  it("says stock up at a 6-month low with a real saving, or 25%+ off", () => {
    const low = { ...base, unitPrice: 2, sixMonthLow: 2, sixMonthHigh: 4, pastLow: 2.5, pastWeeks: 7, regularPrice: 2.3, freezeTip: "Freezes 6 months" };
    expect(dealVerdict(low)).toMatchObject({ key: "stock-up", label: "Stock up" });
    expect(dealVerdict(low).reason).toBe("Its lowest price in 6 months, and it freezes.");
    // Fewer than 6 earlier weeks: too soon to call it a 6-month low.
    expect(dealVerdict({ ...low, pastWeeks: 3 })).toMatchObject({ key: "buy" });
    expect(dealVerdict({ ...base, regularPrice: 3 })).toMatchObject({ key: "stock-up", reason: "33% off the regular price." });
  });

  it("says buy for a smaller real saving", () => {
    expect(dealVerdict({ ...base, regularPrice: 2.3 })).toMatchObject({ key: "buy", reason: "13% off the regular price." });
  });

  it("says skip when it costs more than usual", () => {
    expect(dealVerdict({ ...base, sixMonthLow: 1, sixMonthHigh: 2.2 })).toMatchObject({ key: "skip" });
    expect(dealVerdict({ ...base, baseline: { pct: 15 } }).reason).toBe("15% over Quebec's average. Wait for a sale.");
  });

  it("says only if you need it for a normal price, and can't tell with nothing to compare", () => {
    expect(dealVerdict({ ...base, baseline: { pct: 2 } })).toMatchObject({ key: "fair", label: "Only if you need it" });
    expect(dealVerdict(base)).toMatchObject({ key: "unknown" });
  });

  it("doesn't judge a points offer or a free item as a price", () => {
    expect(dealVerdict({ ...base, price: "Points offer", unitPrice: null, unitBasis: null })).toMatchObject({ key: "unknown", label: "Not a price" });
    expect(dealVerdict({ ...base, price: "Free with purchase", unitPrice: null, unitBasis: null }).reason).toMatch(/^Free when/);
    expect(dealVerdict({ ...base, price: "$3.00 off", unitPrice: null, unitBasis: null })).toMatchObject({ key: "buy" });
  });
});

describe("in French", () => {
  const inFrench = (fn) => {
    setLang("fr");
    try {
      return fn();
    } finally {
      setLang("en");
    }
  };

  it("titles a card with the French half of the product's name, without brand or size", () => {
    expect(frenchProductName("Poitrines de poulet désossées Maple Leaf, 500 g")).toBe("Poitrines de poulet désossées");
    expect(frenchProductName("BŒUF HACHÉ MAIGRE")).toBe("Bœuf haché maigre");
    expect(frenchProductName("Fraises fraîches 1 lb")).toBe("Fraises");
    expect(frenchProductName("")).toBe(null);
  });

  it("shows the French name first and the English one under it", () => {
    const [bananas] = buildIngredients([deal(1, "Metro", "Bananas | bananes importées", 0.89, "lb")]);
    expect(ingredientNames(bananas, "en")).toEqual({ name: "Bananas", sub: "bananes importées" });
    expect(ingredientNames(bananas, "fr")).toEqual({ name: "Bananes importées", sub: "Bananas" });
    // No French half: the flyer's own name.
    const [kiwis] = buildIngredients([deal(2, "Maxi", "Kiwis", 0.5)]);
    expect(ingredientNames(kiwis, "fr")).toEqual({ name: "Kiwis", sub: null });
  });

  it("says the saving and the verdict in French", () => {
    inFrench(() => {
      const saving = dealSavings({ unitPrice: 3, regularPrice: 4, price: "$3" });
      expect(savingText(saving)).toBe("25 % de rabais sur le prix régulier");
      expect(dealVerdict({ unitPrice: 3, regularPrice: 4, price: "$3" })).toMatchObject({
        key: "stock-up",
        label: "Faites des réserves",
        reason: "25 % de rabais sur le prix régulier.",
      });
      expect(dealSavings({ unitPrice: null, price: "$3.00 off" }).why.replace(/\s/g, " ")).toBe("3,00 $ de rabais");
      expect(RANKS.az.label).toBe("De A à Z");
    });
  });

  it("names the slices in French", () => {
    const list = buildIngredients([deal(1, "Metro", "Bananas", 0.89, "lb")]);
    const groups = inFrench(() => sliceIngredients(list, "category", [{ id: "produce" }, { id: "other" }]));
    expect(groups).toEqual([{ id: "produce", name: "Fruits et légumes", items: list }]);
  });
});

describe("dealKind", () => {
  it("reads the plate part, fruit from its group, else other", async () => {
    const { dealKind, buildIngredients } = await import("./flyerIngredients.js");
    expect(dealKind({ plateKind: "protein", productGroup: "chicken-parts" })).toBe("protein");
    expect(dealKind({ plateKind: null, productGroup: "fruit" })).toBe("fruit");
    expect(dealKind({ productGroup: "dairy" })).toBe("other");
    expect(dealKind({})).toBe("other");
    const [g] = buildIngredients([{ id: 1, store: "Metro", item: "Rice", matchName: "rice", unitPrice: 2, unitBasis: "each", plateKind: "starch" }]);
    expect(g.kind).toBe("starch");
  });
});

describe("one card per product group", () => {
  it("splits products sharing a name into one card per group, named after the group", () => {
    const base = { unitBasis: "lb", category: "meat" };
    const groups = buildIngredients([
      { id: 1, ...base, store: "Super C", item: "sugardale hickory smoked ham, 3.65 kg", matchName: "smoked ham", unitPrice: 3.49, productGroup: "ham-whole" },
      { id: 2, ...base, store: "Super C", item: "selection boneless smoked ham, 1.4 kg", matchName: "smoked ham", unitPrice: 6.15, productGroup: "ham-boneless" },
      { id: 3, ...base, store: "Metro", item: "Jambon fumé p'tit caprice Lafleur, 550 g", matchName: "smoked ham", unitPrice: 9.89, productGroup: "ham-boneless" },
    ]);
    const byName = Object.fromEntries(groups.map((g) => [g.name, g.variants.map((d) => d.id)]));
    expect(byName).toEqual({ "Whole ham, bone-in": [1], "Boneless ham": [2, 3] });
    expect(groups.find((g) => g.name === "Boneless ham").frName).toBe("Jambon désossé");
  });

  it("keeps one card when every product is in the same group", () => {
    const groups = buildIngredients([
      { id: 1, store: "Maxi", item: "Chicken breast", matchName: "chicken breast", unitPrice: 3.99, unitBasis: "lb", productGroup: "chicken-parts" },
      { id: 2, store: "IGA", item: "Chicken breast", matchName: "chicken breast", unitPrice: 4.99, unitBasis: "lb", productGroup: "chicken-parts" },
    ]);
    expect(groups.map((g) => g.name)).toEqual(["Chicken breast"]);
  });
});

describe("one card per form", () => {
  const today = new Date("2026-12-13T12:00:00");
  const potato = (id, store, item, price, basis, label) =>
    deal(id, store, item, price, basis, { matchName: "potatoes", productGroup: "potatoes", label });
  const list = buildIngredients(
    [
      potato("a", "Maxi", "Potatoes 10 lb", 0.2, "lb", { en: "Potatoes", fr: "Pommes de terre", form: null }),
      potato("b", "Metro", "Potatoes 10 lb", 0.5, "lb", { en: "Potatoes", fr: "Pommes de terre", form: null }),
      potato("c", "Metro", "Parisian potatoes 500 g", 5.43, "lb", { en: "Parisian potatoes", fr: "Pommes de terre parisiennes", form: "prepared" }),
      potato("d", "Metro", "Potatoes 540 mL", 3.69, "L", { en: "Potatoes", fr: "Pommes de terre", form: null }),
    ],
    { today },
  );

  it("never compares fresh potatoes with prepared or canned ones", () => {
    const fresh = list.find((g) => g.key === "potato");
    expect(fresh.variants.map((d) => d.id)).toEqual(["a", "b"]);
    expect(list.find((g) => g.key === "potato#prepared").name).toBe("Parisian potatoes");
    const canned = list.find((g) => g.key === "potato#canned");
    expect(canned.name).toBe("Canned potatoes");
    expect(canned.frName).toBe("Pommes de terre en conserve");
  });
});

describe("by the L next to by the lb", () => {
  it("gives drinkable yogurt its own card, named after it", () => {
    const y = (id, item, price, basis, label) => deal(id, "Maxi", item, price, basis, { matchName: "yogurt", aisle: "dairy", label });
    const list = buildIngredients(
      [
        y("a", "Yogurt 650 g", 2.25, "lb", { en: "Yogurt", fr: "Yogourt", form: null }),
        y("b", "Greek yogurt 650 g", 4.19, "lb", { en: "Greek yogurt", fr: "Yogourt grec", form: null }),
        y("c", "Yogurt 200 mL", 4.4, "L", { en: "Yogurt", fr: "Yogourt", form: null }),
        y("d", "Drinkable yogurt 200 mL", 4.4, "L", { en: "Drinkable yogurt", fr: "Yogourt à boire", form: null }),
      ],
      { today: new Date("2026-12-13T12:00:00") },
    );
    const drinks = list.find((g) => g.key.endsWith("#volume"));
    expect(drinks.variants.map((d) => d.id).sort()).toEqual(["c", "d"]);
    expect(drinks.name).toBe("Drinkable yogurt");
    expect(list.find((g) => g.key === "yogurt").variants.map((d) => d.id)).toEqual(["a", "b"]);
  });
});

describe("a choice of other foods", () => {
  it("is never ranked against one product", () => {
    const ice = (id, item, label) => deal(id, "Maxi", item, 3, "L", { matchName: "ice cream", aisle: "frozen", label });
    const list = buildIngredients(
      [
        ice("a", "Ice cream 1.5 L", { en: "Ice cream", fr: "Crème glacée", form: null }),
        ice("b", "Ice cream or novelties", { en: "Ice cream or novelties", fr: "Crème glacée ou friandises glacées", choice: true, form: null }),
        ice("c", "Crème glacée 2 L ou friandises", { en: "Ice cream", fr: "Crème glacée ou friandises glacées", choice: true, form: null }),
      ],
      { today: new Date("2026-12-13T12:00:00") },
    );
    expect(list.find((g) => g.key === "ice cream").variants.map((d) => d.id)).toEqual(["a"]);
    expect(list.find((g) => g.key === "ice cream#choice-b").name).toBe("Ice cream or novelties");
    expect(list.find((g) => g.key === "ice cream#choice-c").name).toBe("Ice cream or other choices");
  });
});

describe("a food whose every flyer price couldn't be read", () => {
  it("still makes its card instead of breaking the Flyers page", () => {
    const deals = [deal(1, "Metro", "Clementines", null, null), deal(2, "IGA", "Clementines", null, null)];
    const list = buildIngredients(deals, { storeOrder: ["Metro", "IGA"], today: new Date("2026-12-16T12:00:00Z") });
    expect(list).toHaveLength(1);
    expect(list[0].mainBasis).toBe(null);
    expect(list[0].lo).toBe(null);
  });
});

describe("alsoOnSaleRows", () => {
  const pasta = (id, store, item, price, comparePrice, compareBasis = "100g") => ({ id, store, item, price: `$${price}`, unitPrice: price, unitBasis: "each", comparePrice, compareBasis });
  const open = pasta("this", "Super C", "Bioitalia organic pasta, 500 g", 2.99, 0.6);
  const ids = (rows) => rows.map((r) => r.deal.id);

  it("lists the very same product at other stores apart, with the open deal in its place", () => {
    const { same, other } = alsoOnSaleRows(open, [
      pasta("iga", "IGA", "Bioitalia organic pasta, 500 g", 3.29, 0.66),
      pasta("maxi-same", "Maxi", "Bioitalia organic pasta, 500 g", 2.49, 0.5),
      pasta("maxi", "Maxi", "Catelli spaghetti, 450 g", 1.49, 0.33),
    ]);
    expect(ids(same)).toEqual(["maxi-same", "this", "iga"]);
    expect(same[0].compare).toEqual({ kind: "less", pct: 17 });
    expect(same[2].compare).toEqual({ kind: "more", pct: 10 });
    expect(ids(other)).toEqual(["maxi"]);
  });

  it("has no same-product list when no other store has it", () => {
    const { same, other } = alsoOnSaleRows(open, [pasta("maxi", "Maxi", "Catelli spaghetti, 450 g", 1.49, 0.33)]);
    expect(same).toEqual([]);
    expect(ids(other)).toEqual(["maxi"]);
  });

  it("puts other products cheapest per 100 g first and says how much less or more", () => {
    const { other } = alsoOnSaleRows(open, [
      pasta("metro", "Metro", "Barilla Protein+ rotini, 340 g", 5.49, 1.61),
      pasta("maxi", "Maxi", "Catelli spaghetti, 450 g", 1.49, 0.33),
      pasta("near", "Metro", "Barilla penne, 500 g", 2.99, 0.61),
    ]);
    expect(ids(other)).toEqual(["maxi", "near", "metro"]);
    expect(other.map((r) => r.compare)).toEqual([{ kind: "less", pct: 45 }, { kind: "same" }, { kind: "more", times: 2.7 }]);
  });

  it("never compares other products sold each, and lists them last; the same product sold each still compares", () => {
    const each = { id: "each", store: "Maxi", item: "Garlic bread", price: "$1.00", unitPrice: 1, unitBasis: "each" };
    const { other } = alsoOnSaleRows(open, [each, pasta("maxi", "Maxi", "Catelli spaghetti, 450 g", 1.49, 0.33)]);
    expect(ids(other)).toEqual(["maxi", "each"]);
    expect(other[1].compare).toBeNull();
    const bread = { id: "o", store: "Metro", item: "Garlic bread", price: "$2.00", unitPrice: 2, unitBasis: "each" };
    const r = alsoOnSaleRows(bread, [each]);
    expect(r.same[0].compare).toEqual({ kind: "less", pct: 50 });
  });
});
