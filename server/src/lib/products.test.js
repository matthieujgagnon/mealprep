import { describe, expect, it } from "vitest";
import { brandsIn } from "./brands.js";
import { productOf } from "./products.js";

const key = (item, matchName, group = "dairy") => productOf({ item, matchName }, group).key;

describe("brandsIn", () => {
  it("finds a brand however the flyer writes it, a product line as its brand", () => {
    expect(brandsIn("BACON PC®, 375 g | PC® BACON").map((b) => b.id)).toEqual(["pc"]);
    expect(brandsIn("PC Black Label salmon fillets").map((b) => b.id)).toEqual(["pc"]);
    expect(brandsIn("CRÈME GLACÉE IRRÉSISTIBLE | IRRESISTIBLE ICE CREAM, 1,5 L").map((b) => b.id)).toEqual(["irresistible"]);
    expect(brandsIn("BOUILLON MIEUX-ÊTRE | LIFE SMART BROTH, 946 ml").map((b) => b.id)).toEqual(["life-smart"]);
  });

  it("keeps the brand, not its maker, and finds two real brands", () => {
    expect(brandsIn("yogourt activia danone | danone activia yogurt, 650 g").map((b) => b.id)).toEqual(["activia"]);
    expect(brandsIn("fromage cheddar ou havarti balderson ou leerdammer president").map((b) => b.id)).toEqual(["balderson", "president"]);
  });

  it("only matches whole words", () => {
    expect(brandsIn("Pommes de terre | potatoes")).toEqual([]);
    expect(brandsIn("Primo pasta").map((b) => b.id)).toEqual(["primo"]);
    expect(brandsIn("Prime rib roast")).toEqual([]);
  });

  it("marks store brands", () => {
    expect(brandsIn("Sélection beurre")[0].storeBrand).toEqual(["Metro", "Super C"]);
    expect(brandsIn("Activia yogurt")[0].storeBrand).toBeUndefined();
  });
});

describe("productOf", () => {
  it("gives the same product however each store and week words it", () => {
    const a = key("yogourt activia | yogurt, 650 g", "yogurt");
    expect(a).toBe("activia|dairy|650g|yogurt");
    expect(key("yogourt activia danone | danone activia yogurt, 650 g", "danone activia yogurt")).toBe(a);
    expect(key("YOGOURT ACTIVIA, 650 G", "activia yogurt")).toBe(a);
  });

  it("tells sizes and brands apart", () => {
    expect(key("yogourt activia | yogurt, 8x100 g", "yogurt")).toBe("activia|dairy|800g|yogurt");
    expect(key("yogourt liberté | liberté yogurt, 650 g", "liberte yogurt")).toBe("liberte|dairy|650g|yogurt");
  });

  it("keeps unbranded loose food as a product of its own", () => {
    expect(productOf({ item: "COURGETTE VERTE | GREEN ZUCCHINI", matchName: "green zucchini" }, "veg")).toMatchObject({
      key: "-|veg||zucchini",
      brandId: null,
    });
    expect(productOf({ item: "Sac d'avocats, 5 un.", matchName: "avocados" }, "fruit")).toMatchObject({ count: 5 });
  });

  it("leaves a tile that isn't one product, and says why", () => {
    expect(productOf({ item: "Cheddar Balderson ou Leerdammer Président, 170 g" }, "dairy").why).toBe("several-brands");
    expect(productOf({ item: "Poivrons rouges ou verts | red or green peppers" }, "veg").why).toBe("choice");
    expect(productOf({ item: "Fromage Balderson, 170-280 g" }, "dairy").why).toBe("size-range");
    expect(productOf({ item: "Sacs à ordures Glad, 26-52 un." }, "household").why).toBe("size-range");
  });

  it("reads two packs and multi-packs as one size, not a range", () => {
    expect(productOf({ item: "Jambon Lafleur, 2-175 g" }, "ham-deli")).toMatchObject({ grams: 350 });
    expect(productOf({ item: "Coca-Cola, 12/355 ml", matchName: "soft drink" }, "drinks")).toMatchObject({ ml: 4260, brandId: "coca-cola" });
  });
});
