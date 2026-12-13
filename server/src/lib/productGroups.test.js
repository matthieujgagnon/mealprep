import { describe, expect, it } from "vitest";
import { groupWithFixes, matchKeyOf, plateKindOf, PRODUCT_GROUPS, productGroupFor } from "./productGroups.js";

const group = (item, matchName) => productGroupFor({ item, matchName });

describe("product groups", () => {
  it("keeps every kind of shrimp apart", () => {
    expect(group("Crevettes crues décortiquées 31/40, 340 g | Raw peeled shrimp")).toBe("shrimp-raw");
    expect(group("Raw shrimp, frozen, 41/50, 400 g")).toBe("shrimp-raw");
    expect(group("Crevettes nordiques, 300 g")).toBe("shrimp-raw");
    expect(group("Anneau de crevettes cuites avec sauce, 340 g")).toBe("shrimp-ring");
    expect(group("Cooked shrimp ring with cocktail sauce")).toBe("shrimp-ring");
    expect(group("Shrimp platter, 454 g")).toBe("shrimp-ring");
    expect(group("Crevettes panées, 300 g")).toBe("shrimp-breaded");
    expect(group("Tempura shrimp, 300 g")).toBe("shrimp-breaded");
    expect(group("Crevettes cuites 31/40, 340 g | Cooked shrimp")).toBe("shrimp-cooked");
  });

  it("tells ham apart by form: steak, sliced deli, bone-in whole, boneless", () => {
    // The hams of one week's flyers (Nov 30 2026), once all one "ham" card.
    expect(group("sugardale hickory smoked ham, 3.65 kg | Jambon fumé au noyer sugardale", "smoked ham")).toBe("ham-whole");
    expect(group("Tranche de jambon fumé au noyer désossé cook's, 227 g", "ham")).toBe("ham-steak");
    expect(group("selection boneless smoked ham, 1.4 kg | Jambon fumé désossé selection", "smoked ham")).toBe("ham-boneless");
    expect(group("irrésistible artisan half moon smoked ham | Jambon fumé demi-lune désossé irrésistible artisan", "smoked ham")).toBe("ham-boneless");
    expect(group("Jambon fumé p'tit caprice Lafleur, 550 g", "smoked ham")).toBe("ham-boneless");
    expect(group("the deli-shop smoked ham, 2–175 g | Jambon cuit haché le petit charcutier", "ham")).toBe("ham-deli");
    expect(group("Black Forest ham, sliced, 175 g", "ham")).toBe("ham-deli");
    expect(group("Bone-in ham, half", "ham")).toBe("ham-whole");
  });

  it("keeps sliced deli meats, ground meat and whole birds apart from raw cuts", () => {
    expect(group("Poitrine de dinde tranchée, 175 g | Sliced turkey breast", "turkey breast")).toBe("cold-cuts");
    expect(group("Roast beef, shaved, 300 g", "roast beef")).toBe("cold-cuts");
    expect(group("Smoked meat Lester's, 375 g", "smoked meat")).toBe("cold-cuts");
    expect(group("Poitrine de dinde | Turkey breast", "turkey breast")).toBe("turkey");
    expect(group("Dinde entière congelée catégorie A | Frozen young turkey", "turkey")).toBe("turkey-whole");
    expect(group("Dinde hachée extra-maigre | Extra lean ground turkey, 450 g", "ground turkey")).toBe("turkey-ground");
    expect(group("Porc haché maigre | Lean ground pork", "ground pork")).toBe("pork-ground");
    expect(group("Boeuf haché mi-maigre | Medium ground beef", "ground beef")).toBe("beef-ground");
  });

  it("sorts fish and other seafood", () => {
    expect(group("Filet de saumon de l'Atlantique | Atlantic salmon fillet")).toBe("fish");
    expect(group("Saumon fumé, 200 g | Smoked salmon")).toBe("fish-smoked");
    expect(group("High Liner fish sticks, 700 g")).toBe("fish-breaded");
    expect(group("Moules de l'Île-du-Prince-Édouard | PEI mussels, 2 lb bag")).toBe("shellfish");
  });

  it("keeps chicken parts apart from cooked, breaded and whole chicken", () => {
    expect(group("Poitrines de poulet désossées | Boneless chicken breast")).toBe("chicken-parts");
    expect(group("Hauts de cuisses de poulet")).toBe("chicken-parts");
    expect(group("Poulet entier frais | Whole chicken")).toBe("chicken-whole");
    expect(group("Poulet rôti BBQ | Rotisserie chicken")).toBe("chicken-cooked");
    expect(group("Chicken nuggets, 907 g")).toBe("chicken-breaded");
    expect(group("Ailes de poulet | Chicken wings")).toBe("chicken-wings");
    expect(group("Poulet haché maigre | Lean ground chicken")).toBe("chicken-ground");
  });

  it("sorts beef and pork cuts", () => {
    expect(group("Bœuf haché extra-maigre | Ground beef, extra lean")).toBe("beef-ground");
    expect(group("Beef striploin steak")).toBe("beef-steak");
    expect(group("Côtelettes de porc | Pork chops")).toBe("pork-chops");
    expect(group("Bacon, 375 g")).toBe("bacon");
  });

  it("finds the starches (féculents) and vegetables (légumes)", () => {
    expect(group("Riz basmati, sac de 2 kg | Basmati rice, 2kg bag")).toBe("rice");
    expect(group("Pâtes, 900 g | Pasta, 900g")).toBe("pasta");
    expect(group("Pommes de terre jaunes, sac de 10 lb | Yellow potatoes")).toBe("potatoes");
    expect(group("Couronnes de brocoli | Broccoli crowns")).toBe("veg");
    expect(group("Pommes Cortland | Cortland apples")).toBe("fruit");
    expect(group("Frozen mixed vegetables, 750 g")).toBe("veg-frozen");
    expect(plateKindOf("potatoes")).toBe("starch");
    expect(plateKindOf("veg")).toBe("veg");
    expect(plateKindOf("shrimp-ring")).toBe("protein");
    expect(plateKindOf("fruit")).toBe(null);
    expect(plateKindOf("dairy")).toBe(null);
  });

  it("never puts a cooking ingredient in a protein group", () => {
    expect(group("Bouillon de poulet, 900 ml | Chicken broth")).toBe("pantry");
    expect(group("Riz au vinaigre | Rice vinegar")).toBe("pantry");
  });

  it("gives every item a group, the aisle when nothing finer fits", () => {
    expect(group("Cheddar fort, 400 g")).toBe("dairy");
    expect(group("Something odd")).toBe("other");
  });

  it("has unique ids", () => {
    const ids = PRODUCT_GROUPS.map((g) => g.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("lets a person's fix win over the rules", () => {
    const deal = { item: "Crevettes Surprise, 340 g" };
    const fixes = new Map([[matchKeyOf(deal), "shrimp-cooked"]]);
    expect(matchKeyOf(deal)).toBe("crevettes surprise, 340 g");
    expect(groupWithFixes(deal, fixes)).toBe("shrimp-cooked");
    expect(groupWithFixes(deal, new Map())).toBe("shrimp-raw");
  });
});

describe("Drumsticks ice cream cones", () => {
  it("are not chicken", () => {
    expect(productGroupFor({ item: "CRÈME GLACÉE FESTIN, 2 L OU FRIANDISES GLACÉES DRUMSTICKS, 4 UN.", aisle: "frozen" })).not.toBe("chicken-parts");
    expect(productGroupFor({ item: "Chicken drumsticks", aisle: "meat" })).toBe("chicken-parts");
  });
});
