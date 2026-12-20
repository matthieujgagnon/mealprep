import { describe, expect, it } from "vitest";
import { canEditAway, cleanDiets, clampPicks, homeByDay, ideasLeft, points, portionsFor, rankingOf, tally, toggleRank } from "./family.js";
import { breaksDiet, dietClashes } from "./familyDiet.js";

describe("family vote rules", () => {
  it("keeps known diet tags once, every day as []", () => {
    expect(cleanDiets([{ tag: "vegetarian", days: [0, 0, 9] }, { tag: "vegetarian" }, { tag: "nope" }, { tag: "noSpicy", days: [0, 1, 2, 3, 4, 5, 6] }])).toEqual([
      { tag: "vegetarian", days: [0] },
      { tag: "noSpicy", days: [] },
    ]);
    expect(cleanDiets("x")).toEqual([]);
  });

  it("clamps picks to 2-4 and scores ranks", () => {
    expect([clampPicks(1), clampPicks(9), clampPicks("3"), clampPicks("x")]).toEqual([2, 4, 3, 3]);
    expect([points(1, 3), points(2, 3), points(3, 3), points(4, 3)]).toEqual([3, 2, 1, 0]);
  });

  it("orders the ballot by points, vetoed last, parents' picks first on a tie", () => {
    const noms = [{ id: "a" }, { id: "b", parentsPick: true }, { id: "c", vetoed: true }, { id: "d" }];
    const votes = [
      { memberId: "m1", nominationId: "d", rank: 1 },
      { memberId: "m1", nominationId: "c", rank: 2 },
      { memberId: "m2", nominationId: "a", rank: 3 },
      { memberId: "m2", nominationId: "b", rank: 3 },
    ];
    const rows = tally(noms, votes, 3);
    expect(rows.map((r) => [r.id, r.points])).toEqual([["d", 3], ["b", 1], ["a", 1], ["c", 0]]);
    expect(rankingOf("m1", votes)).toEqual(["d", "c"]);
  });

  it("leaves kids' waiting ideas off the ballot and counts each kid's ideas", () => {
    const noms = [{ id: "a" }, { id: "b", status: "suggested", addedById: "k" }, { id: "c", status: "declined", addedById: "k" }];
    expect(tally(noms, [], 3).map((r) => r.id)).toEqual(["a"]);
    expect(ideasLeft("k", noms)).toBe(0);
    expect(ideasLeft("other", noms)).toBe(2);
  });

  it("toggles a rank on and off, never past the limit", () => {
    expect(toggleRank(["a", "b"], "c", 3)).toEqual(["a", "b", "c"]);
    expect(toggleRank(["a", "b", "c"], "d", 3)).toEqual(["a", "b", "c"]);
    expect(toggleRank(["a", "b", "c"], "a", 3)).toEqual(["b", "c"]);
  });

  it("counts who's home, portions never under 1", () => {
    const members = [{ id: "m1" }, { id: "m2" }];
    const away = [{ memberId: "m1", dayOfWeek: 2 }, { memberId: "m2", dayOfWeek: 2 }, { memberId: "m2", dayOfWeek: 0 }];
    expect(homeByDay(members, away).get(0)).toEqual(["m1"]);
    expect(portionsFor(members, away, 1)).toBe(2);
    expect(portionsFor(members, away, 2)).toBe(1);
  });

  it("lets parents change any row, adults their own, kids none", () => {
    const parent = { id: "p", role: "parent" };
    const adult = { id: "a", role: "adult" };
    const kid = { id: "k", role: "kid" };
    expect([canEditAway(parent, kid), canEditAway(adult, adult), canEditAway(adult, kid), canEditAway(kid, kid)]).toEqual([true, true, false, false]);
  });
});

describe("family diets", () => {
  const recipe = (...names) => ({ title: "x", ingredients: names.map((name) => ({ name })) });
  it("reads meat, shellfish, nuts and heat from the ingredients", () => {
    expect(breaksDiet(recipe("chicken thighs"), "vegetarian")).toBe(true);
    expect(breaksDiet(recipe("chicken stock", "rice"), "vegetarian")).toBe(false);
    expect(breaksDiet(recipe("crevettes"), "noShellfish")).toBe(true);
    expect(breaksDiet(recipe("saumon"), "noShellfish")).toBe(false);
    expect(breaksDiet(recipe("noix de coco râpée", "muscade"), "noNuts")).toBe(false);
    expect(breaksDiet(recipe("noix de Grenoble"), "noNuts")).toBe(true);
    expect(breaksDiet(recipe("sriracha"), "noSpicy")).toBe(true);
  });

  it("counts a day-limited tag only on its days", () => {
    const ava = { id: "ava", diets: [{ tag: "vegetarian", days: [0] }] };
    const nora = { id: "nora", diets: [{ tag: "noShellfish", days: [] }] };
    const shrimp = recipe("shrimp");
    expect(dietClashes(shrimp, [ava, nora]).map((c) => c.member.id)).toEqual(["nora"]);
    expect(dietClashes(shrimp, [ava, nora], 0).map((c) => c.member.id)).toEqual(["ava", "nora"]);
    expect(dietClashes(shrimp, [ava, nora], 3).map((c) => c.member.id)).toEqual(["nora"]);
  });
});
