import * as cheerio from "cheerio";
import { assertSafeRecipeUrl } from "./urlSafety.js";
import { NOISE_PATTERN, candidatesFromImg, cleanImageUrl, selectPhotos } from "./recipePhotos.js";

/**
 * Fetches a recipe URL and extracts structured recipe data.
 * Strategy:
 *   1. Look for schema.org/Recipe JSON-LD (most recipe sites include this for SEO/Google)
 *      for title, ingredients, instructions, servings, times — this stays the reliable
 *      backbone since it's structured data, not per-site guesswork.
 *   2. For photos specifically, structured data alone is often too thin — most sites only
 *      list one "hero" image in JSON-LD even when the page visually shows several. So we
 *      supplement with a best-effort scan of <img> tags inside the page's recipe-card
 *      container, filtered to exclude obvious non-recipe images (icons, logos, related-post
 *      thumbnails). This part IS a per-site heuristic and won't be perfect everywhere.
 *   3. If no structured Recipe data exists at all, throw so the caller falls back to manual entry.
 */
export async function scrapeRecipe(url) {
  // Resolves and range-checks the hostname before fetching, so this can't be
  // pointed at localhost, a LAN address, or a cloud metadata endpoint.
  await assertSafeRecipeUrl(url);

  // Without a timeout, a slow-to-respond site (or one sitting behind a
  // CDN/WAF that stalls) leaves this fetch hanging until Render's own
  // infrastructure-level timeout kicks in — which returns a raw, non-JSON
  // 502 page rather than one of this file's own clean, actionable error
  // messages. Failing fast here means a slow site becomes a normal handled
  // error (falls back to manual entry) instead of a confusing blank 502.
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 15000);

  let res;
  try {
    res = await fetch(url, {
      signal: controller.signal,
      headers: {
        // A self-declared bot UA gets blocked outright by WordPress-based
        // bot-protection plugins (Wordfence, Cloudflare's basic bot rules)
        // that a lot of food blogs run — this looks like an ordinary desktop
        // Chrome request instead, which is what actually lets us through.
        "User-Agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        Accept:
          "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
      },
    });
  } catch (err) {
    if (err.name === "AbortError") {
      throw new Error("FETCH_FAILED: This site took too long to respond (over 15s). Try again, or add it manually.");
    }
    throw new Error(`FETCH_FAILED: Couldn't reach this URL (${err.message})`);
  } finally {
    clearTimeout(timeoutId);
  }

  if (!res.ok) {
    throw new Error(`FETCH_FAILED: Failed to fetch URL (status ${res.status})`);
  }

  const html = await res.text();
  return recipeFromHtml(html, url);
}

/**
 * Reads a recipe out of a page's HTML: the one parser for a page this server
 * fetched (scrapeRecipe above) and for a saved page the person picks as a file
 * (recipeFromFile below). JSON-LD first, then the recipe card's DOM, then the
 * article body. `url` is the page's address when there is one (null for a file).
 */
export async function recipeFromHtml(html, url) {
  const $ = cheerio.load(html);

  const ldJsonBlocks = $('script[type="application/ld+json"]')
    .map((_, el) => $(el).contents().text())
    .get();

  const recipeNode = findRecipeNode(ldJsonBlocks);

  if (!recipeNode) {
    // Try extracting from plain article body before giving up — some sites
    // (Vice/Munchies, food blogs, newspaper sites) write recipes as prose
    // articles with "Ingredients" and "Directions" headings, no JSON-LD.
    const articleRecipe = extractRecipeFromArticleBody($, url);
    if (articleRecipe) return withBestPhotos(articleRecipe, $, url, null, extractDomImages($, url));

    throw new Error(
      "NO_STRUCTURED_DATA: Could not find recipe data on this page. Try manual entry."
    );
  }

  const domPhotos = extractDomImages($, url);
  const domGroups = extractIngredientGroupsFromDom($);
  const domStepImages = extractStepImagesFromDom($, url);

  const recipe = normalizeRecipe(recipeNode, url, [], domGroups, domStepImages);
  return withBestPhotos(recipe, $, url, recipeNode.image, domPhotos);
}

/**
 * Reads a recipe out of a file the person picked ("Import from file", POST
 * /api/recipes/import-file): a saved .html/.htm page goes through recipeFromHtml;
 * a .json file is a schema.org Recipe, a JSON-LD array, or an @graph holding one.
 * A file has no address, so the recipe gets none (sourceUrl null).
 */
export async function recipeFromFile(text, fileName) {
  const ext = String(fileName || "").toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
  if (ext === "json") {
    const node = findRecipeNode([String(text).replace(/^\uFEFF/, "")]);
    if (!node) throw new Error("NO_STRUCTURED_DATA: Could not find a recipe in this file.");
    const recipe = normalizeRecipe(node, null);
    return withBestPhotos(recipe, cheerio.load(""), null, node.image, []);
  }
  if (ext === "html" || ext === "htm") {
    try {
      return await recipeFromHtml(text, null);
    } catch (err) {
      if (String(err.message).startsWith("NO_STRUCTURED_DATA")) {
        throw new Error("NO_STRUCTURED_DATA: Could not find a recipe in this file.");
      }
      throw err;
    }
  }
  throw new Error("UNSUPPORTED_FILE: Only .html, .htm and .json files can be imported.");
}

// The recipe's own image(s) from its structured data, with sizes when given
// (ImageObject width/height, sometimes as { value } objects).
function structuredImageCandidates(image, baseUrl) {
  const out = [];
  const size = (v) => parseInt(typeof v === "object" && v ? v.value : v, 10) || null;
  const collect = (val) => {
    if (!val) return;
    if (typeof val === "string") out.push({ url: cleanImageUrl(val, baseUrl), source: "ld" });
    else if (Array.isArray(val)) val.forEach(collect);
    else if (typeof val === "object") {
      const url = cleanImageUrl(val.url || val.contentUrl, baseUrl);
      out.push({ url, width: size(val.width), height: size(val.height), source: "ld" });
    }
  };
  collect(image);
  return out.filter((c) => c.url);
}

// The page's share image - what Facebook/Pinterest/iMessage show for the
// link. Nearly every recipe page sets one, usually a large landscape photo.
function metaImageCandidates($, baseUrl) {
  const width = parseInt($('meta[property="og:image:width"]').attr("content"), 10) || null;
  const height = parseInt($('meta[property="og:image:height"]').attr("content"), 10) || null;
  const out = [];
  const selectors = [
    ['meta[property="og:image:secure_url"]', "content", true],
    ['meta[property="og:image"]', "content", true],
    ['meta[property="og:image:url"]', "content", true],
    ['meta[name="twitter:image"]', "content", false],
    ['meta[name="twitter:image:src"]', "content", false],
    ['meta[itemprop="image"]', "content", false],
    ['link[rel="image_src"]', "href", false],
  ];
  for (const [selector, attr, isOg] of selectors) {
    $(selector).each((i, el) => {
      const url = cleanImageUrl($(el).attr(attr), baseUrl);
      if (url) out.push({ url, width: isOg && i === 0 ? width : null, height: isOg && i === 0 ? height : null, source: "meta" });
    });
  }
  return out;
}

// Replaces a scraped recipe's photos with the best ones on the page (see
// recipePhotos.js). Step photos stay with their steps, not the gallery.
async function withBestPhotos(recipe, $, pageUrl, structuredImage, domCandidates) {
  const candidates = [
    ...structuredImageCandidates(structuredImage, pageUrl),
    ...metaImageCandidates($, pageUrl),
    ...domCandidates,
  ];
  const stepImages = (recipe.instructions || []).map((s) => s.image).filter(Boolean);
  try {
    const { photoUrl, photos } = await selectPhotos(candidates, { referer: pageUrl, exclude: stepImages });
    if (photoUrl) return { ...recipe, photoUrl, photos };
  } catch {
    // Photo checks are a bonus - keep whatever the page declared.
  }
  return recipe;
}

// Splits a <p>/<li>'s inner HTML on <br> tags and returns the trimmed text
// of each resulting line, dropping empties. Re-parses each fragment with
// cheerio (rather than a regex strip) so inline tags inside a line — <em>,
// <strong>, <a> for a linked ingredient — still resolve to plain text
// correctly instead of leaving stray markup in the ingredient name.
function splitOnLineBreaks($node) {
  const html = $node.html() || "";
  return html
    .split(/<br\s*\/?>/i)
    .map((fragment) => cheerio.load(`<div>${fragment}</div>`)("div").text().replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

// Fallback for sites that write recipes as plain articles (Vice/Munchies,
// newspaper food sections, etc.) with no schema.org JSON-LD. Looks for an
// "Ingredients" heading followed by lists, and a "Directions"/"Instructions"
// heading followed by an ordered list or numbered paragraphs.
function extractRecipeFromArticleBody($, sourceUrl) {
  try {
    const title = $("h1").first().text().trim() || $("title").text().split("|")[0].trim() || "Untitled Recipe";

    // Find all headings and their siblings to locate ingredient/instruction blocks
    const headings = $("h1, h2, h3, h4, strong, em").toArray();

    let ingredientGroups = [];
    let instructionTexts = [];
    let servings = null;

    // Extract servings from common patterns like "Servings: 4"
    const bodyText = $("body").text();
    const servingsMatch = bodyText.match(/servings?:\s*(\d+)/i) || bodyText.match(/serves\s*:?\s*(\d+)/i) || bodyText.match(/yield[s]?\s*:?\s*(\d+)/i);
    if (servingsMatch) servings = parseInt(servingsMatch[1], 10);

    for (let i = 0; i < headings.length; i++) {
      const headingText = $(headings[i]).text().toLowerCase().trim();
      // Must be (close to) exactly "Ingredients" — not just start with that
      // word. A loose startsWith match here was catching unrelated sections
      // like "Ingredient Notes" (a prose blurb about each ingredient, common
      // on food blogs for SEO) and feeding its sentences through as if they
      // were the real ingredient list.
      const isIngredients = /^ingredients?\s*(\(\d+\))?\s*:?\s*$/.test(headingText);
      const isDirections = /^(directions?|instructions?|method|steps?|preparation)\s*:?\s*$/.test(headingText);

      if (!isIngredients && !isDirections) continue;

      // Gather all content nodes after this heading until the next major heading
      const $heading = $(headings[i]);
      let currentGroup = headingText === "ingredients" ? null : headingText;
      let groupItems = [];

      // Walk siblings after the heading
      let $node = $heading.next();
      let safetyLimit = 40;
      while ($node.length && safetyLimit-- > 0) {
        const tag = $node.prop("tagName")?.toLowerCase();

        // A new major heading signals the end of this section
        if (["h1", "h2", "h3"].includes(tag)) break;

        if (tag === "ul" || tag === "ol") {
          if (isIngredients) {
            $node.find("li").each((_, li) => {
              const text = $(li).text().replace(/\s+/g, " ").trim();
              if (text) groupItems.push(text);
            });
          } else {
            $node.find("li").each((_, li) => {
              const text = $(li).text().replace(/\s+/g, " ").trim();
              if (text) instructionTexts.push(text);
            });
          }
        } else if (tag === "p" || tag === "li") {
          // Vice/Munchies and several other WordPress food sites put an
          // entire ingredient group (or the whole method) inside ONE <p>,
          // with individual lines separated by <br> tags rather than
          // separate <li>/<p> elements. Handling those the same way as a
          // normal paragraph (just $node.text()) collapses every line into
          // one giant run-on ingredient/step. Detect that shape first and
          // split on the <br>s so each line becomes its own item.
          if ($node.find("br").length > 0 && (isIngredients || isDirections)) {
            const lines = splitOnLineBreaks($node);
            for (const lineText of lines) {
              if (isIngredients && isGroupHeader(lineText)) {
                if (groupItems.length) {
                  ingredientGroups.push({ name: currentGroup, items: groupItems });
                  groupItems = [];
                }
                currentGroup = lineText.replace(/:$/, "").trim();
              } else if (isIngredients) {
                groupItems.push(lineText);
              } else if (isDirections) {
                const clean = lineText.replace(/^\d+[\.\)]\s*/, "").trim();
                if (clean.length > 10) instructionTexts.push(clean);
              }
            }
            $node = $node.next();
            continue;
          }

          const text = $node.text().replace(/\s+/g, " ").trim();
          if (!text) { $node = $node.next(); continue; }

          // Italic/bold "for the X:" patterns signal a sub-group in ingredients
          if (isIngredients && isGroupHeader(text)) {
            if (groupItems.length) {
              ingredientGroups.push({ name: currentGroup, items: groupItems });
              groupItems = [];
            }
            currentGroup = text.replace(/:$/, "").trim();
          } else if (isIngredients) {
            groupItems.push(text);
          } else if (isDirections) {
            // Strip leading numbers like "1." or "Step 1:" from prose directions
            const clean = text.replace(/^\d+[\.\)]\s*/, "").trim();
            if (clean.length > 10) instructionTexts.push(clean);
          }
        } else if (tag === "em" || tag === "strong") {
          // Vice wraps group headers in <em> or <strong> inline
          const text = $node.text().replace(/\s+/g, " ").trim();
          if (isIngredients && isGroupHeader(text)) {
            if (groupItems.length) {
              ingredientGroups.push({ name: currentGroup, items: groupItems });
              groupItems = [];
            }
            currentGroup = text.replace(/:$/, "").trim();
          }
        }

        $node = $node.next();
      }

      if (isIngredients && groupItems.length) {
        ingredientGroups.push({ name: currentGroup, items: groupItems });
      }
    }

    // Need at least some ingredients to be a valid recipe
    if (ingredientGroups.length === 0 || ingredientGroups.every((g) => g.items.length === 0)) {
      return null;
    }

    // Parse the ingredient lines we found
    const ingredients = parseIngredientsWithGroups([], ingredientGroups.length ? ingredientGroups : null);

    // Re-parse using our existing group machinery
    const parsedIngredients = [];
    let position = 0;
    for (const group of ingredientGroups) {
      for (const line of group.items) {
        const parsed = parseIngredientLine(decodeHtmlEntities(line), position++);
        parsedIngredients.push({ ...parsed, group: group.name });
      }
    }

    const instructions = instructionTexts.map((text) => ({
      text: decodeHtmlEntities(stripDualUnitAlt(text)),
      image: null,
    }));

    const domPhotos = extractDomImages($, sourceUrl).map((c) => c.url);
    const photoUrl = domPhotos[0] || null;
    const photos = [...new Set(domPhotos)];

    return {
      title: decodeHtmlEntities(title),
      sourceUrl,
      photoUrl,
      photos,
      baseServings: servings || 4,
      prepTimeMinutes: null,
      cookTimeMinutes: null,
      instructions,
      ingredients: parsedIngredients,
    };
  } catch {
    return null;
  }
}

// Best-effort scan of the actual page HTML for additional recipe photos beyond
// what's in the structured JSON-LD data. Prefers specific known recipe-plugin
// containers (WP Recipe Maker, Tasty Recipes, etc.) since those are scoped to
// just the recipe card. Falls back to a broad "[class*=recipe]" match only if
// none of those exist — that broad match often catches the WHOLE blog post
// (author bio, site logo, related posts), which is why logos/author photos
// were leaking into the gallery before this fix.
const SPECIFIC_RECIPE_CONTAINERS = [
  ".wprm-recipe-container", // WP Recipe Maker
  ".tasty-recipes", // Tasty Recipes
  ".tasty-recipe", // Tasty Recipes (older)
  ".recipe-card-container", // Recipe Card Blocks
  ".easyrecipe", // EasyRecipe
  ".mv-create-card", // Mediavine Create
  '[class*="recipe-card" i]',
];

function extractDomImages($, baseUrl) {
  try {
    let scope = null;
    for (const selector of SPECIFIC_RECIPE_CONTAINERS) {
      const found = $(selector);
      if (found.length) {
        scope = found;
        break;
      }
    }
    // Only fall back to the broad match if no specific plugin container was
    // found — this broad selector risks catching the whole article, not just
    // the recipe card, so it's a last resort rather than the default.
    if (!scope) {
      const broad = $('[class*="recipe" i], [id*="recipe" i]');
      scope = broad.length ? broad : $("body");
    }

    // Every version each <img> offers (srcset sizes, lazy-load originals,
    // Pinterest's full-size pin image) - recipePhotos.js keeps the best.
    const candidates = [];
    scope.find("img").each((_, el) => {
      for (const c of candidatesFromImg($, el, baseUrl)) {
        if (!NOISE_PATTERN.test(c.url)) candidates.push({ ...c, source: "dom" });
      }
    });
    return candidates.slice(0, 60);
  } catch {
    // Any unexpected DOM shape shouldn't break the import — just skip this bonus step.
    return [];
  }
}

// Best-effort DOM scan for ingredient section headers when the structured
// JSON-LD data doesn't carry them (common — many recipe plugins only put
// headers in the visual markup, not in the schema.org export). Tries known
// plugin patterns for grouped ingredients; returns null if nothing matches
// so the caller keeps the flat JSON-LD list instead.
//
// For WP Recipe Maker (littlespicejar.com and many others), the DOM actually
// has quantity/unit/name split into separate spans — we extract those directly
// and return structured ingredient objects instead of raw text lines, so our
// text parser doesn't have to re-parse merged strings like "¼ cup honey".
// Strips a single layer of wrapping parens from a notes value, if present.
// Some sites (WP Recipe Maker in particular) write their own notes text
// already wrapped in parens on the page itself, so extracting it verbatim
// carries the parens along as literal characters — inconsistent with every
// other path here, which strips them when *we're* the one pulling a note
// out of surrounding text. The app's own italic styling is what visually
// separates a note from the ingredient name, so a redundant paren baked
// into the stored value is just noise.
//
// Runs stripStrayParens first: some sites' notes markup mixes a metric
// conversion into the same span as the note ("(455 g) cubed)"), leaving one
// unmatched trailing ")" that the plain full-wrap check below can't see
// (the string as a whole isn't just "(...)") — without this it passed
// through untouched, and then the app's own display code wrapped it in
// *another* layer of parens on top, showing "((455 g) cubed))" on the card.
function stripWrappingParens(text) {
  if (!text) return text;
  const trimmed = stripStrayParens(text.trim());
  const match = trimmed.match(/^\(([^()]+)\)$/);
  return match ? match[1].trim() : trimmed;
}

function extractIngredientGroupsFromDom($) {
  try {
    // WP Recipe Maker — check for its quantity/unit/name spans first
    const wprmGroups = $(".wprm-recipe-ingredient-group");
    if (wprmGroups.length) {
      const groups = [];
      let hasGroupNames = false;

      wprmGroups.each((_, el) => {
        const $el = $(el);
        const groupName = $el.find(".wprm-recipe-ingredient-group-name").first().text().trim() || null;
        if (groupName) hasGroupNames = true;

        const items = [];
        $el.find(".wprm-recipe-ingredient").each((_, li) => {
          const $li = $(li);

          // If WPRM structured spans exist, use them directly — no re-parsing needed
          const amountText = $li.find(".wprm-recipe-ingredient-amount").first().text().trim();
          const unitText = $li.find(".wprm-recipe-ingredient-unit").first().text().trim();
          const nameText = $li.find(".wprm-recipe-ingredient-name").first().text().trim();
          const notesText = stripWrappingParens(
            $li.find(".wprm-recipe-ingredient-notes").first().text().trim()
          );

          if (nameText) {
            items.push({
              structured: true,
              name: nameText,
              notes: notesText || null,
              amountText,
              unitText,
            });
          } else {
            // Fallback: no structured spans — use the whole line text
            items.push($li.text().replace(/\s+/g, " ").trim());
          }
        });

        if (items.length) groups.push({ name: groupName, items });
      });

      // Return if we found groups with actual section names, or if all items
      // are structured (even without group names — better than re-parsing merged strings)
      const allStructured = groups.every((g) => g.items.every((i) => i?.structured));
      if (hasGroupNames || allStructured) return groups;
    }

    // Generic pattern: a heading (h2/h3/h4/strong) followed by a <ul>/<ol> of
    // items, repeated, inside a container whose class mentions "ingredient".
    const container = $('[class*="ingredient" i]').first();
    if (container.length) {
      const groups = [];
      let currentName = null;
      let currentItems = [];
      container.find("h2, h3, h4, h5, strong, li").each((_, el) => {
        const $el = $(el);
        const tag = el.tagName?.toLowerCase();
        if (tag === "li") {
          const text = $el.text().replace(/\s+/g, " ").trim();
          if (text) currentItems.push(text);
        } else {
          if (currentItems.length) {
            groups.push({ name: currentName, items: currentItems });
            currentItems = [];
          }
          currentName = $el.text().trim();
        }
      });
      if (currentItems.length) groups.push({ name: currentName, items: currentItems });
      if (groups.length > 1 && groups.some((g) => g.name)) return groups;
    }

    return null;
  } catch {
    return null;
  }
}

function findRecipeNode(jsonBlocks) {
  for (const block of jsonBlocks) {
    let parsed;
    try {
      parsed = JSON.parse(block);
    } catch {
      continue;
    }

    const candidates = flattenToArray(parsed);
    for (const node of candidates) {
      const types = Array.isArray(node?.["@type"])
        ? node["@type"]
        : [node?.["@type"]];
      if (types.includes("Recipe")) {
        return node;
      }
    }
  }
  return null;
}

// JSON-LD can be a single object, an array, or wrapped in an @graph array.
function flattenToArray(parsed) {
  if (Array.isArray(parsed)) return parsed.flatMap(flattenToArray);
  if (parsed && Array.isArray(parsed["@graph"])) {
    return parsed["@graph"].flatMap(flattenToArray);
  }
  return [parsed];
}

// Some sites structure ingredients into labeled sections — "For the pickled
// vegetables:", "For the sauce:" — which schema.org has no dedicated field
// for, so sites just put the header as a plain string in the ingredient list.
// Detect and strip those instead of parsing them as a bogus ingredient line.
function isGroupHeader(text) {
  const t = text.trim();
  if (t.length > 60) return false; // too long to plausibly be a header
  if (/^for\s+the\s+/i.test(t)) return true;
  if (/^pour\s+(?:la|le|les|l['’])\s*\S/i.test(t) && !/\d/.test(t)) return true; // "Pour la sauce"
  if (t.endsWith(":") && !/\d/.test(t)) return true; // "Sauce:" but not "2 tbsp:"
  return false;
}

// A whole ingredient list pasted into the recipe editor ("Paste a whole
// list") - one ingredient per line, same parser an import uses, so "For the
// sauce:" style lines become section headers here too. Bullet markers and
// blank lines from copying out of another app are dropped first.
export function parseIngredientText(text) {
  const lines = String(text || "")
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/^[*\-•▢□☐]\s*/, "").trim())
    .filter(Boolean);
  return parseIngredientsWithGroups(lines, null);
}

function parseIngredientsWithGroups(rawLines, domGroups) {
  const hasJsonLdHeaders = rawLines.some((line) => isGroupHeader(decodeHtmlEntities(line)));

  if (!hasJsonLdHeaders && domGroups && domGroups.length) {
    let position = 0;
    const ingredients = [];
    for (const group of domGroups) {
      for (const item of group.items) {
        if (item?.structured) {
          // Pre-split by the DOM scanner — convert directly, no text-parser needed
          const quantity = item.amountText ? parseFraction(decodeHtmlEntities(item.amountText)) : null;
          const unitNorm = item.unitText
            ? UNIT_ALIASES[item.unitText.toLowerCase().replace(/\.$/, "")] ||
              item.unitText.toLowerCase() || null
            : null;
          ingredients.push({
            name: capitalizeFirst(decodeHtmlEntities(item.name).trim()),
            quantity,
            unit: unitNorm || null,
            notes: item.notes ? decodeHtmlEntities(item.notes).trim() : null,
            group: group.name || null,
            position: position++,
          });
        } else {
          // Plain text line — run through the normal parser
          const parsed = parseIngredientLine(decodeHtmlEntities(String(item)), position++);
          ingredients.push({ ...parsed, group: group.name || null });
        }
      }
    }
    return ingredients;
  }

  let currentGroup = null;
  let position = 0;
  const ingredients = [];

  for (const rawLine of rawLines) {
    const decoded = decodeHtmlEntities(rawLine);
    if (isGroupHeader(decoded)) {
      currentGroup = decoded.replace(/:$/, "").trim();
      continue;
    }
    const parsed = parseIngredientLine(decoded, position++);
    ingredients.push({ ...parsed, group: currentGroup });
  }

  return ingredients;
}

function normalizeRecipe(node, sourceUrl, domPhotos = [], domGroups = null, domStepImages = []) {
  const title = decodeHtmlEntities(node.name?.trim()) || "Untitled Recipe";

  const mainPhotos = extractAllImages(node.image);
  const photoUrl = mainPhotos[0] || null;

  const ingredients = parseIngredientsWithGroups(
    node.recipeIngredient || node.ingredients || [],
    domGroups
  );

  const rawInstructions = extractInstructions(node.recipeInstructions);
  // Only trust the DOM step-image scan when it found exactly as many images
  // (including nulls for steps with no photo) as there are JSON-LD steps —
  // otherwise the two lists could be for different things entirely (e.g. the
  // DOM scan picked up a "related recipes" list) and pairing them by index
  // would attach the wrong photo to the wrong step.
  const stepImagesAligned =
    domStepImages.length === rawInstructions.length ? domStepImages : [];

  const instructions = rawInstructions.map((step, i) => ({
    text: decodeHtmlEntities(step.text),
    image: step.image || stepImagesAligned[i] || null,
  }));

  // Combine structured-data photos (highest confidence), per-step photos, and
  // the best-effort DOM scan — in that order, deduped.
  const stepPhotos = instructions.map((s) => s.image).filter(Boolean);
  const photos = [...new Set([...mainPhotos, ...stepPhotos, ...domPhotos])];

  const baseServings = extractServings(node.recipeYield) ?? 4;

  // Many sites publish only totalTime. Keep the prep/cook split when given;
  // otherwise whatever the total leaves over counts as cooking time, so the
  // recipe still shows how long it takes.
  const prepTimeMinutes = parseIsoDuration(node.prepTime);
  let cookTimeMinutes = parseIsoDuration(node.cookTime);
  const totalTimeMinutes = parseIsoDuration(node.totalTime);
  if (cookTimeMinutes == null && totalTimeMinutes != null && totalTimeMinutes > (prepTimeMinutes || 0)) {
    cookTimeMinutes = totalTimeMinutes - (prepTimeMinutes || 0);
  }

  return {
    title,
    sourceUrl,
    photoUrl,
    photos,
    baseServings,
    prepTimeMinutes,
    cookTimeMinutes,
    instructions,
    ingredients,
  };
}

// Best-effort DOM scan for a photo attached to each individual instruction
// step — schema.org JSON-LD often omits per-step images even when the page
// visually shows one next to each step (WP Recipe Maker and similar plugins
// render them in the DOM but don't always include them in the structured
// data export). Returns one entry per step found IN DOM ORDER (null for a
// step with no image), so the caller can zip it against the JSON-LD step
// list positionally — but only when the counts match; see normalizeRecipe.
function extractStepImagesFromDom($, baseUrl) {
  try {
    let $steps = $(".wprm-recipe-instruction-group .wprm-recipe-instruction");
    if (!$steps.length) {
      const container = $('[class*="instruction" i], [class*="direction" i]').first();
      if (container.length) $steps = container.find("li");
    }
    if (!$steps.length) return [];

    const images = [];
    $steps.each((_, el) => {
      const img = $(el).find("img").get(0);
      const best = img ? candidatesFromImg($, img, baseUrl).find((c) => !NOISE_PATTERN.test(c.url)) : null;
      images.push(best ? best.url : null);
    });
    return images;
  } catch {
    // Any unexpected DOM shape shouldn't break the import — just skip this bonus step.
    return [];
  }
}

// Some sites' JSON-LD is generated by a template that HTML-escapes text even
// inside <script type="application/ld+json"> — so JSON.parse gives us back a
// literal "&amp;" instead of "&". Decode the common entities here.
const NAMED_ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

function decodeHtmlEntities(str) {
  if (!str) return str;
  return str.replace(/&(#\d+|#x[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, entity) => {
    if (entity[0] === "#") {
      const isHex = entity[1] === "x" || entity[1] === "X";
      const code = isHex ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10);
      return Number.isNaN(code) ? match : String.fromCodePoint(code);
    }
    return NAMED_ENTITIES[entity] !== undefined ? NAMED_ENTITIES[entity] : match;
  });
}

function extractImage(image) {
  if (!image) return null;
  if (typeof image === "string") return image;
  if (Array.isArray(image)) return extractImage(image[0]);
  if (typeof image === "object") return image.url || null;
  return null;
}

// Recipe pages often list several image sizes/crops for the same photo, or
// multiple distinct photos (hero shot, step shots, finished-dish shot).
// Collect them all, deduped, for the gallery.
function extractAllImages(image) {
  if (!image) return [];
  const urls = [];
  const collect = (val) => {
    if (!val) return;
    if (typeof val === "string") urls.push(val);
    else if (Array.isArray(val)) val.forEach(collect);
    else if (typeof val === "object" && val.url) urls.push(val.url);
  };
  collect(image);
  return [...new Set(urls)];
}

function extractInstructions(raw) {
  if (!raw) return [];
  if (typeof raw === "string") {
    // Some sites just dump a single string; split on newlines/periods-ish.
    return raw
      .split(/\n+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((text) => ({ text, image: null }));
  }
  if (Array.isArray(raw)) {
    return raw.flatMap((step) => {
      if (typeof step === "string") return [{ text: step, image: null }];
      if (step["@type"] === "HowToSection" && Array.isArray(step.itemListElement)) {
        return extractInstructions(step.itemListElement);
      }
      if (!step.text) return [];
      return [{ text: withStepName(step.name, step.text.trim()), image: extractImage(step.image) }];
    });
  }
  return [];
}

// A HowToStep's name is its short title ("Cook the eggs") on sites that write one;
// many plugins fill it with the step's own text (or the start of it), so it is
// kept, in front of the text, only when it says something the text doesn't.
function withStepName(name, text) {
  const title = decodeHtmlEntities(String(name || "").trim()).replace(/[.:\s]+$/, "");
  if (!title) return text;
  const squash = (s) => s.toLowerCase().replace(/[^a-z0-9à-ÿ]+/g, "");
  const t = squash(title);
  const body = squash(decodeHtmlEntities(text));
  if (!t || body.startsWith(t)) return text;
  return `${title}: ${text}`;
}

function extractServings(recipeYield) {
  if (!recipeYield) return null;
  const value = Array.isArray(recipeYield) ? recipeYield[0] : recipeYield;
  const match = String(value).match(/\d+/);
  return match ? parseInt(match[0], 10) : null;
}

// Parses ISO 8601 durations like "PT30M" or "PT1H15M" into minutes. Also
// handles a leading day component ("P1DT2H" — a 1-day, 2-hour marinate or
// proof) which the original PT-only regex silently failed to match at all
// (the whole string fell through as "no leading PT", returning null even
// though the value was perfectly valid) — a real gap for slow-marinated or
// bread/dough recipes specifically.
function parseIsoDuration(iso) {
  if (!iso) return null;
  const match = /^P(?:(\d+)D)?T(?:(\d+)H)?(?:(\d+)M)?/.exec(iso);
  if (!match) return null;
  const days = parseInt(match[1] || "0", 10);
  const hours = parseInt(match[2] || "0", 10);
  const minutes = parseInt(match[3] || "0", 10);
  return days * 1440 + hours * 60 + minutes || null;
}

// Splits a raw ingredient line like "2 1/2 cups flour" into quantity/unit/name.
// This is a best-effort parser -- users can correct it after import.
const UNIT_WORDS = [
  "cup", "cups", "tbsp", "tbsps", "tablespoon", "tablespoons", "tsp", "tsps", "teaspoon", "teaspoons",
  "g", "gram", "grams", "kg", "kilogram", "kilograms", "oz", "ounce", "ounces", "lb", "lbs", "pound", "pounds",
  "ml", "milliliter", "milliliters", "l", "liter", "liters", "pinch", "pinches",
  "clove", "cloves", "can", "cans", "slice", "slices",
  "bunch", "bunches", "sprig", "sprigs", "stalk", "stalks", "head", "heads", "dash", "dashes",
  "jar", "jars", "package", "packages", "handful", "handfuls",
  "piece", "pieces", "bottle", "bottles", "box", "boxes", "bag", "bags", "dozen",
  "block", "blocks", "stick", "sticks", "loaf", "loaves", "fillet", "fillets",
  "carton", "cartons", "tub", "tubs", "leaf", "leaves",
];

// Canonical short form for each recognized unit — several ways of writing the
// same unit ("tablespoon", "tablespoons", "tbsp") must normalize to ONE stored
// value, or the same ingredient from two recipes won't merge on the grocery list.
const UNIT_ALIASES = {
  cup: "cup", cups: "cup",
  tbsp: "tbsp", tbsps: "tbsp", tablespoon: "tbsp", tablespoons: "tbsp",
  tsp: "tsp", tsps: "tsp", teaspoon: "tsp", teaspoons: "tsp",
  g: "g", gram: "g", grams: "g",
  kg: "kg", kilogram: "kg", kilograms: "kg",
  oz: "oz", ounce: "oz", ounces: "oz",
  lb: "lb", lbs: "lb", pound: "lb", pounds: "lb",
  ml: "ml", milliliter: "ml", milliliters: "ml",
  l: "l", liter: "l", liters: "l",
  pinch: "pinch", pinches: "pinch",
  clove: "clove", cloves: "clove",
  can: "can", cans: "can",
  slice: "slice", slices: "slice",
  bunch: "bunch", bunches: "bunch",
  sprig: "sprig", sprigs: "sprig",
  stalk: "stalk", stalks: "stalk",
  head: "head", heads: "head",
  dash: "dash", dashes: "dash",
  jar: "jar", jars: "jar",
  package: "package", packages: "package",
  handful: "handful", handfuls: "handful",
  piece: "piece", pieces: "piece",
  bottle: "bottle", bottles: "bottle",
  box: "box", boxes: "box",
  bag: "bag", bags: "bag",
  dozen: "dozen",
  block: "block", blocks: "block",
  stick: "stick", sticks: "stick",
  loaf: "loaf", loaves: "loaf",
  fillet: "fillet", fillets: "fillet",
  carton: "carton", cartons: "carton",
  tub: "tub", tubs: "tub",
  leaf: "leaf", leaves: "leaf",
};

// Recipe sites commonly use unicode fraction characters ("¼ cup") instead of
// "1/4 cup" — these need their own character class or the leading-quantity
// regex below silently fails to match and the whole line falls through as
// unparsed text (name = raw line, quantity = null).
const VULGAR_FRACTIONS = "¼½¾⅓⅔⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞";
const QTY_CHARS = `[\\d\\s\\/.\\-–${VULGAR_FRACTIONS}]`;

// Vice/Munchies (and a few other sites) write dual-unit ingredients and
// quantities as "1 pound|450 grams chicken breasts" or, mid-sentence in a
// direction, "1 cup|250 ml cold water" — a "|" separating the US and metric
// measurement for the same amount. parseIngredientLine's regex expects one
// quantity+unit pair right before the text, so the "|" broke it completely:
// no whitespace ever followed the unit, so the match backtracked all the way
// down to capturing nothing, and the ENTIRE line (unit included) fell
// through into the name field unparsed. Strip the redundant metric echo
// before it ever reaches the parser — used for both ingredient lines and
// instruction text.
function stripDualUnitAlt(line) {
  return line.replace(
    new RegExp(`\\s*\\|\\s*${QTY_CHARS}+\\s*(?:${UNIT_WORDS.join("|")})\\b\\.?`, "gi"),
    ""
  );
}

// Some recipes prefix a quantity with an informal qualifier ("scant 2
// teaspoons", "brimming 2 tablespoons", "a heaping 1/4 cup") instead of
// leading straight with the number. The main regex below expects the
// quantity first, so a leading qualifier word made it fail exactly like the
// dual-unit "|" case — the whole line (unit included) fell through into the
// name, quantity lost entirely. Strip it before parsing; the qualifier
// itself is minor cooking color, not worth preserving at the cost of losing
// the actual quantity.
function stripQuantityQualifier(line) {
  return line.replace(/^(?:a\s+)?(scant|brimming|heaping|generous|rounded)\s+/i, "");
}

// "1 to 2 tablespoons" or "3 or 4 slices" — some sites spell out a range
// with a word instead of a dash. The main regex expects a unit right after
// the quantity, so that word sitting there broke it the exact same way
// "brimming"/"scant" did — the whole line, unit included, fell through
// unparsed. Convert it to the dash form so parseFraction's existing
// range-averaging handles it the same way it handles "1-2".
function normalizeWordedRange(line) {
  return line.replace(new RegExp(`^(${QTY_CHARS}+)\\s+(?:to|or)\\s+(${QTY_CHARS}+)`, "i"), "$1-$2");
}

// Common ending words that read as a preparation note rather than part of
// the ingredient's identity — mirrors the manual-entry Notes field: "1/4 cup
// butter, melted" splits into name "butter", notes "melted" the same way
// typing it in by hand would. Only splits on a TRAILING comma clause that
// starts with one of these trigger words, so "boneless, skinless chicken
// thighs" (descriptors before the noun, no trailing clause) is left alone
// rather than risking a wrong split.
const NOTE_TRIGGER_WORDS = new Set([
  "sliced", "diced", "chopped", "minced", "grated", "shredded", "crushed",
  "melted", "softened", "beaten", "whisked", "toasted", "peeled", "seeded",
  "deveined", "drained", "rinsed", "cubed", "julienned", "torn", "zested",
  "juiced", "cooked", "uncooked", "room", "divided", "optional", "chilled",
  "warmed", "pounded", "trimmed", "halved", "quartered", "crumbled", "cut",
  "thinly", "finely", "roughly", "coarsely", "freshly", "hand-torn", "such",
  "to", "for",
]);

// The same notes in French ("gousses d'ail, hachées", "sel, au goût"),
// compared without accents: word stems for the prep words, whole words
// for the rest.
const FR_NOTE_STEMS = /^(hach|emin|tranch|coup|rap|pel|epepin|egoutt|rinc|fondu|ramolli|battu|grill|cuit|decongel|eplu|ecras|concass|refroidi|tempere|divis)/;
const FR_NOTE_WORDS = new Set(["en", "finement", "grossierement", "au", "facultatif", "facultative", "pour", "a", "environ", "bien"]);
const foldAccents = (word) => word.normalize("NFD").replace(/[\u0300-\u036f]/g, "");

function isNoteWord(word) {
  if (NOTE_TRIGGER_WORDS.has(word)) return true;
  const folded = foldAccents(word);
  return FR_NOTE_WORDS.has(folded) || FR_NOTE_STEMS.test(folded);
}

function splitTrailingNote(name) {
  const lastComma = name.lastIndexOf(",");
  if (lastComma === -1) return { name, notes: null };
  const before = name.slice(0, lastComma).trim();
  const after = name.slice(lastComma + 1).trim();
  if (!before || !after || after.length > 50) return { name, notes: null };
  const firstWord = after.split(/\s+/)[0]?.toLowerCase().replace(/[.,]$/, "");
  if (!isNoteWord(firstWord)) return { name, notes: null };
  return { name: before, notes: after };
}

// "Tomato (sliced)", "Red onion (cut into strips)" — some sites put the prep
// note in trailing parentheses instead of after a comma. Same idea as
// splitTrailingNote, just a different wrapper.
function splitParentheticalNote(name) {
  const match = name.match(/^(.*\S)\s*\(([^()]+)\)\s*$/);
  if (!match) return { name, notes: null };
  const [, before, inside] = match;
  if (!before.trim() || inside.length > 50) return { name, notes: null };
  const firstWord = inside.trim().split(/\s+/)[0]?.toLowerCase().replace(/[.,]$/, "");
  if (!isNoteWord(firstWord)) return { name, notes: null };
  return { name: before.trim(), notes: inside.trim() };
}

// Tries a trailing comma clause first ("butter, melted"), then a trailing
// parenthetical ("tomato (sliced)"). Comma wins when both are present —
// in a case like "chickpeas (garbanzo beans), drained and rinsed" the paren
// is a genuine alternate-name aside, not a prep note, and should stay in
// the name; only the trailing comma clause is the real note there.
function extractIngredientNote(name) {
  const commaSplit = splitTrailingNote(name);
  if (commaSplit.notes) return commaSplit;
  return splitParentheticalNote(name);
}

// French measures, as Quebec recipes write them, and the unit each one is
// stored as (the same units as the English ones above, so a French and an
// English recipe's "1 tbsp" merge on the grocery list). Longest first.
const FR_UNITS = [
  ["cuill[eè]res?\\s+[àa]\\s+soupe|cuill[eé]r[eé]es?\\s+[àa]\\s+soupe|cuil\\.?\\s*[àa]\\s*soupe|c\\.\\s*[àa]\\s*(?:soupe|s\\.?)|c\\.s\\.", "tbsp"],
  ["cuill[eè]res?\\s+[àa]\\s+(?:th[ée]|caf[ée])|cuill[eé]r[eé]es?\\s+[àa]\\s+(?:th[ée]|caf[ée])|cuil\\.?\\s*[àa]\\s*(?:th[ée]|caf[ée])|c\\.\\s*[àa]\\s*(?:th[ée]|caf[ée]|t\\.?)|c\\.t\\.", "tsp"],
  ["bo[iî]tes?\\s+de\\s+conserve|bo[iî]tes?|conserves?", "can"],
  ["kilogrammes?|kilos?|kg", "kg"],
  ["grammes?|g", "g"],
  ["millilitres?|ml", "ml"],
  ["litres?|l", "l"],
  ["livres?|lbs?", "lb"],
  ["onces?|oz", "oz"],
  ["tasses?", "cup"],
  ["pinc[ée]es?", "pinch"],
  ["gousses?", "clove"],
  ["tranches?", "slice"],
  ["bottes?|bouquets?", "bunch"],
  ["brins?", "sprig"],
  ["branches?", "stalk"],
  ["t[êe]tes?", "head"],
  ["traits?", "dash"],
  ["bocal|bocaux", "jar"],
  ["pots?", "tub"],
  ["paquets?|sachets?|enveloppes?", "package"],
  ["poign[ée]es?", "handful"],
  ["morceaux?", "piece"],
  ["bouteilles?", "bottle"],
  ["sacs?", "bag"],
  ["douzaines?", "dozen"],
  ["blocs?", "block"],
  ["b[âa]tons?", "stick"],
  ["feuilles?", "leaf"],
  ["cartons?", "carton"],
];
const FR_UNIT_RE = new RegExp(
  `^(${QTY_CHARS}+)\\s*(${FR_UNITS.map(([pattern]) => `(?:${pattern})`).join("|")})(?=[\\s(]|$)\\s*(.*)$`,
  "i"
);
const FR_UNIT_TESTS = FR_UNITS.map(([pattern, unit]) => [new RegExp(`^(?:${pattern})$`, "i"), unit]);

// "de", "d'", "du", "des" between the measure and the food ("2 tasses de
// farine", "1 c. à soupe d'huile"), and English "of".
function stripConnector(name) {
  return name.replace(/^(?:of|de|du|des)\s+/i, "").replace(/^d['’]\s*/i, "");
}

// "1 boîte (796 ml) de tomates", "1 sac de 2 lb de carottes": the
// package's size goes to the note.
function splitLeadingSize(rest) {
  const m =
    rest.match(new RegExp(`^\\(\\s*(${QTY_CHARS}+\\s*[a-zA-Z.]+)\\s*\\)\\s*(.*)$`)) ||
    rest.match(new RegExp(`^(?:de\\s+)?(${QTY_CHARS}+\\s*(?:g|kg|ml|l|lbs?|oz))\\s+(?:de\\s+|d['’]\\s*)(.*)$`, "i"));
  return m ? { size: m[1].trim(), rest: m[2] } : { size: null, rest };
}

// A French line: "2 tasses de farine", "1 c. à soupe d'huile d'olive",
// "3 gousses d'ail, hachées". null when it doesn't start with an amount
// and a French measure.
function parseFrenchLine(text, position) {
  const m = text.match(FR_UNIT_RE);
  if (!m) return null;
  const [, qtyRaw, unitRaw, restRaw] = m;
  const unit = FR_UNIT_TESTS.find(([re]) => re.test(unitRaw.trim()))?.[1];
  if (!unit) return null;
  const { size, rest } = splitLeadingSize(restRaw.trim());
  let name = stripStrayParens(stripConnector(rest.trim()));
  name = name.replace(/[,.\-–\s]+$/, "").trim();
  if (!name) return null;
  const { name: splitName, notes } = extractIngredientNote(name);
  return {
    name: capitalizeFirst(splitName.trim()),
    quantity: parseFraction(qtyRaw.trim()),
    unit,
    notes: [size, notes].filter(Boolean).join(", ") || null,
    position,
  };
}

// French amounts: "1,5 tasse" (a decimal comma, not "1,000"), and "une
// pincée" / "un oignon" (but not "un peu").
function normalizeFrenchAmount(line) {
  return line.replace(/^(\d+),(\d{1,2})(?=\s)/, "$1.$2").replace(/^une?\s+(?!peu\b)/i, "1 ");
}

function parseIngredientLine(line, position) {
  const text = normalizeWordedRange(
    stripQuantityQualifier(stripDualUnitAlt(normalizeFrenchAmount(String(line).trim())))
  );
  const french = parseFrenchLine(text, position);
  if (french) return french;

  const match = text.match(new RegExp(`^(${QTY_CHARS}+)?\\s*([a-zA-Z]+\\.?)?\\s+(.*)$`));

  if (!match) {
    const { name: splitName, notes } = extractIngredientNote(
      stripStrayParens(text).replace(/[,.\-–\s]+$/, "").trim()
    );
    return {
      name: capitalizeFirst(splitName),
      quantity: null,
      unit: null,
      notes,
      position,
    };
  }

  const [, qtyRaw, unitRaw, rest] = match;
  const quantity = qtyRaw ? parseFraction(qtyRaw.trim()) : null;
  // Strip a trailing period before comparing so "lb." matches the "lb" entry
  // in UNIT_WORDS — without this, "1 lb. raw shrimp" failed to split at all
  // because the mandatory whitespace after the unit could never align.
  const unitNormalized = unitRaw?.replace(/\.$/, "").toLowerCase();
  const isKnownUnit = unitNormalized && UNIT_WORDS.includes(unitNormalized);

  let name = isKnownUnit ? rest.trim() : [unitRaw, rest].filter(Boolean).join(" ").trim();

  // "a pinch of salt" — once "pinch" is recognized as the unit, the leftover
  // "of salt" still has a dangling connector word. Strip it (and its French
  // counterparts, "500 g de bœuf").
  name = name.replace(/^of\s+/i, "");
  if (isKnownUnit) name = stripConnector(name);

  // Strip a trailing "(30 mL)"/"(60 g)"-style parenthetical that just restates
  // the quantity in another unit — that info now lives in quantity/unit, so
  // leaving it in the name would duplicate it. Prep notes like "(cubed)" or
  // "(peeled and shredded)" don't match this pattern and are left alone.
  name = name.replace(
    new RegExp(`\\s*\\(\\s*${QTY_CHARS}+\\s*(?:${UNIT_WORDS.join("|")})\\.?\\s*\\)\\s*$`, "i"),
    ""
  );

  // Defensive cleanup: some sites' markup produces a stray unmatched "(" or
  // ")", or a dangling trailing comma, in the ingredient text.
  name = stripStrayParens(name);
  name = name.replace(/[,.\-–\s]+$/, "").trim();

  const { name: splitName, notes } = extractIngredientNote(name);

  return {
    name: capitalizeFirst(splitName.trim()),
    quantity,
    unit: isKnownUnit ? UNIT_ALIASES[unitNormalized] : null,
    notes,
    position,
  };
}

// Removes an unmatched trailing ")" or leading "(" left over from odd source
// markup (e.g. "Cucumber )" instead of "Cucumber (sliced)").
function stripStrayParens(str) {
  let result = str;
  const countOpen = () => (result.match(/\(/g) || []).length;
  const countClose = () => (result.match(/\)/g) || []).length;

  while (result.trimEnd().endsWith(")") && countClose() > countOpen()) {
    result = result.trimEnd().slice(0, -1).trimEnd();
  }
  while (result.trimStart().startsWith("(") && countOpen() > countClose()) {
    result = result.trimStart().slice(1).trimStart();
  }
  return result;
}

function capitalizeFirst(str) {
  if (!str) return str;
  return str.charAt(0).toUpperCase() + str.slice(1);
}

const VULGAR_FRACTION_VALUES = {
  "¼": 0.25, "½": 0.5, "¾": 0.75,
  "⅓": 1 / 3, "⅔": 2 / 3,
  "⅕": 0.2, "⅖": 0.4, "⅗": 0.6, "⅘": 0.8,
  "⅙": 1 / 6, "⅚": 5 / 6,
  "⅛": 0.125, "⅜": 0.375, "⅝": 0.625, "⅞": 0.875,
};

function parseFraction(rawStr) {
  // "1/4 – 1/3", "2-3", "1 1/2-2" etc. represent a RANGE ("somewhere between
  // ¼ and ⅓ cup"), not two amounts meant to be added together. The old code
  // treated the dash as just another separator and summed both sides —
  // "1/4 – 1/2 teaspoon" silently became 0.75 tsp, 50% more than the actual
  // top of the range. Detect a two-part range first and average it instead;
  // that's a far more sensible single number than either bound alone, and
  // definitely better than the wrong sum.
  const rangeParts = rawStr.split(/\s*[-–]\s*/).filter(Boolean);
  if (rangeParts.length === 2) {
    const low = parseSingleAmount(rangeParts[0]);
    const high = parseSingleAmount(rangeParts[1]);
    if (low != null && high != null) return (low + high) / 2;
  }
  return parseSingleAmount(rawStr);
}

// Parses a single (non-range) amount: "2", "2.5", "1/2", "2 1/2", "¼", "1¼".
function parseSingleAmount(rawStr) {
  let str = rawStr;
  let total = 0;
  let found = false;

  for (const [char, value] of Object.entries(VULGAR_FRACTION_VALUES)) {
    if (str.includes(char)) {
      total += value;
      found = true;
      str = str.replace(char, " ");
    }
  }

  const parts = str.split(/\s+/).filter(Boolean);
  for (const part of parts) {
    if (part.includes("/")) {
      const [num, den] = part.split("/").map(Number);
      if (den) {
        total += num / den;
        found = true;
      }
    } else {
      const n = parseFloat(part);
      if (!Number.isNaN(n)) {
        total += n;
        found = true;
      }
    }
  }
  return found ? total : null;
}
