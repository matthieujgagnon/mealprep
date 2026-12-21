import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

// Photos are checked over the network; here every fetch fails, so a file's own photo stays.
vi.mock("./urlSafety.js", () => ({ assertSafeRecipeUrl: async () => {} }));
const { recipeFromFile, recipeFromHtml } = await import("./scrapeRecipe.js");

// A saved recipe page: a schema.org Recipe in a JSON-LD script tag, 19 ingredients,
// 9 named steps, yield 8, prep 20 min, cook 40 min (the "Import from file" ticket's test file).
const HTML = readFileSync(new URL("./fixtures/loaded-breakfast-burritos.html", import.meta.url), "utf8");
const RECIPE = JSON.parse(HTML.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);

beforeEach(() => {
  vi.stubGlobal("fetch", async () => {
    throw new Error("no network in tests");
  });
});
afterEach(() => vi.unstubAllGlobals());

function expectTheBurritos(recipe) {
  expect(recipe.title).toBe("Loaded Breakfast Burritos");
  expect(recipe.sourceUrl).toBeNull();
  expect(recipe.baseServings).toBe(8);
  expect(recipe.prepTimeMinutes).toBe(20);
  expect(recipe.cookTimeMinutes).toBe(40);
  expect(recipe.ingredients).toHaveLength(19);
  expect(recipe.instructions).toHaveLength(9);
  // Each step keeps its name and its text.
  expect(recipe.instructions[0].text).toBe(
    "Roast the potatoes: Heat the oven to 425°F. Toss the potatoes with the olive oil, paprika, garlic powder and salt, and roast for 25 minutes."
  );
  expect(recipe.instructions[8].text).toMatch(/^Toast and serve: Toast the burritos seam side down/);
  // The same ingredient parsing as a link: fractions, mixed numbers, units.
  const row = (name) => recipe.ingredients.find((i) => i.name.toLowerCase() === name);
  expect(row("milk")).toMatchObject({ quantity: 0.25, unit: "cup" });
  expect(row("yellow potatoes diced")).toMatchObject({ quantity: 1.5, unit: "lb" });
  expect(row("large eggs")).toMatchObject({ quantity: 12 });
  expect(recipe.photoUrl).toBe("https://example.com/images/loaded-breakfast-burritos.jpg");
}

describe("Import from file", () => {
  it("reads a saved .html page with the same parser as a link", async () => {
    const recipe = await recipeFromFile(HTML, "loaded-breakfast-burritos.html");
    expectTheBurritos(recipe);
    // One parser: the file gives exactly what the page would give.
    expect(recipe).toEqual(await recipeFromHtml(HTML, null));
  });

  it("reads .htm too, whatever the case of the extension", async () => {
    expectTheBurritos(await recipeFromFile(HTML, "Burritos.HTM"));
  });

  it("reads a .json Recipe object, a JSON-LD array and an @graph", async () => {
    expectTheBurritos(await recipeFromFile(JSON.stringify(RECIPE), "burritos.json"));
    expectTheBurritos(await recipeFromFile(JSON.stringify([{ "@type": "WebPage" }, RECIPE]), "burritos.json"));
    const graph = { "@context": "https://schema.org", "@graph": [{ "@type": "Organization", name: "Blog" }, { ...RECIPE, "@context": undefined }] };
    expectTheBurritos(await recipeFromFile("\uFEFF" + JSON.stringify(graph), "burritos.json"));
  });

  it("says there is no recipe, and gives nothing to save, for a file without one", async () => {
    await expect(recipeFromFile("<html><body><p>Just a page.</p></body></html>", "page.html")).rejects.toThrow(
      /^NO_STRUCTURED_DATA: Could not find a recipe in this file\./
    );
    await expect(recipeFromFile(JSON.stringify({ "@type": "WebPage" }), "page.json")).rejects.toThrow(/in this file/);
    await expect(recipeFromFile("not json at all", "page.json")).rejects.toThrow(/in this file/);
  });

  it("refuses other kinds of files", async () => {
    await expect(recipeFromFile("hello", "notes.txt")).rejects.toThrow(/^UNSUPPORTED_FILE/);
    await expect(recipeFromFile("hello", "no-extension")).rejects.toThrow(/^UNSUPPORTED_FILE/);
  });
});

describe("a step's name", () => {
  const steps = async (recipeInstructions) =>
    (await recipeFromFile(JSON.stringify({ "@type": "Recipe", name: "x", recipeIngredient: ["1 egg"], recipeInstructions }), "x.json")).instructions.map(
      (s) => s.text
    );

  it("is left out when it only repeats the start of the step", async () => {
    expect(
      await steps([
        { "@type": "HowToStep", name: "Cook the bacon in a large skillet", text: "Cook the bacon in a large skillet until crisp." },
        { "@type": "HowToStep", name: "Whisk the eggs.", text: "Whisk the eggs." },
        { "@type": "HowToStep", text: "No name here." },
      ])
    ).toEqual(["Cook the bacon in a large skillet until crisp.", "Whisk the eggs.", "No name here."]);
  });
});
