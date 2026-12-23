import { describe, expect, it } from "vitest";
import { readRecipeAnswer } from "./recipeFromPhotos.js";

const answer = (extra) => ({ isRecipe: true, title: "Soupe aux lentilles", ingredients: [{ line: "2 tasses de lentilles", unsure: false }], steps: ["1. Cuire."], ...extra });

describe("readRecipeAnswer", () => {
  it("reads French and English lines like every other import", () => {
    const recipe = readRecipeAnswer(
      answer({
        ingredients: [
          { line: "1 c. à soupe d'huile d'olive", unsure: false },
          { line: "1 1/2 cups red lentils", unsure: false },
          { line: "1 c. à thé de cumin moulu", unsure: true, group: "Pour la soupe :" },
        ],
      })
    );
    expect(recipe.ingredients).toEqual([
      { name: "Huile d'olive", quantity: 1, unit: "tbsp", notes: null, group: null, unsure: false, position: 0 },
      { name: "Red lentils", quantity: 1.5, unit: "cup", notes: null, group: null, unsure: false, position: 1 },
      { name: "Cumin moulu", quantity: 1, unit: "tsp", notes: null, group: "Pour la soupe", unsure: true, position: 2 },
    ]);
    expect(recipe.instructions).toEqual(["Cuire."]);
  });

  it("leaves what the page doesn't say empty instead of guessing", () => {
    expect(readRecipeAnswer(answer({ title: undefined }))).toMatchObject({ title: null, baseServings: null, prepTimeMinutes: null, cookTimeMinutes: null });
    expect(readRecipeAnswer(answer({ servings: 0, prepMinutes: -5, cookMinutes: "40" }))).toMatchObject({ baseServings: null, prepTimeMinutes: null, cookTimeMinutes: null });
    expect(readRecipeAnswer(answer({ servings: 6, cookMinutes: 40 }))).toMatchObject({ baseServings: 6, cookTimeMinutes: 40 });
  });

  it("keeps a printed range in the note", () => {
    const [fr, en] = readRecipeAnswer(answer({ ingredients: [{ line: "1 à 2 carottes, hachées" }, { line: "2-3 tbsp oil" }] })).ingredients;
    expect(fr).toMatchObject({ name: "Carottes", quantity: 1.5, notes: "1 à 2, hachées" });
    expect(en).toMatchObject({ name: "Oil", quantity: 2.5, unit: "tbsp", notes: "2-3" });
  });

  it("is null when there is no recipe", () => {
    expect(readRecipeAnswer(null)).toBeNull();
    expect(readRecipeAnswer({ isRecipe: false, ingredients: [], steps: [] })).toBeNull();
    expect(readRecipeAnswer(answer({ ingredients: [] }))).toBeNull();
    expect(readRecipeAnswer(answer({ ingredients: [{ line: "   " }] }))).toBeNull();
  });
});
