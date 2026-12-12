import * as cheerio from "cheerio";
import { assertSafeRecipeUrl } from "./urlSafety.js";
import { looksLikeReadyMeal } from "./dealAisle.js";

// « Coller un lien » / "Paste a store link" in Inventory: a grocery store's product page
// becomes ONE draft for the confirmation sheet (nothing is saved here: CLAUDE.md).
//
// Two layers, so a link always gives something:
//   1. The link itself (`readLink`). Quebec grocery sites put the product's name, its
//      aisle and often its barcode in the address (metro.ca/…/meat-meals/chicken-vol-au-vent-filling/p/623798008203),
//      so the name, the barcode and "is this a prepared meal?" come from it with no request.
//   2. The page (`readPage`): its share tags (og:title, og:image) and schema.org Product data
//      give the real name, photo and size. Some stores (Metro, Dec 2026) refuse any reader
//      that is not a person's browser; then layer 1 is all there is, and the sheet says so.
//
// Only the one page the person pasted is opened, and nothing from it is kept but the draft
// they confirm: no store catalogue is built (unlike a flyer import; see the Flipp terms note).

const STORES = [
  [/(^|\.)metro\.ca$/, "Metro"],
  [/(^|\.)superc\.ca$/, "Super C"],
  [/(^|\.)voila\.ca$/, "Voilà"],
  [/(^|\.)iga\.net$/, "IGA"],
  [/(^|\.)sobeys\.com$/, "Sobeys"],
  [/(^|\.)maxi\.ca$/, "Maxi"],
  [/(^|\.)provigo\.ca$/, "Provigo"],
  [/(^|\.)loblaws\.ca$/, "Loblaws"],
  [/(^|\.)walmart\.ca$/, "Walmart"],
  [/(^|\.)costco\.ca$/, "Costco"],
];

// Aisle words in a link that mean a ready-made dish (English and French store paths).
const PREPARED_AISLE = /(prepared|ready-?meals?|plats?-(?:prepares|cuisines)|prets?-a-manger|mets-prepares|traiteur)/i;
const FROZEN_AISLE = /(frozen|surgel|congel)/i;
// Words that keep their hyphens when a link's slug is turned back into a name.
const HYPHENATED = ["vol-au-vent", "pot-en-pot", "pâté-chinois", "tout-garni", "sans-gluten", "chili-con-carne"];

const SIZE = /(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l|lb|oz)\b/i;

export function storeName(hostname) {
  const host = String(hostname || "").toLowerCase();
  return STORES.find(([re]) => re.test(host))?.[1] ?? null;
}

// "chicken-vol-au-vent-filling" -> "Chicken vol-au-vent filling".
export function nameFromSlug(slug) {
  let text = decodeURIComponent(String(slug || "")).toLowerCase().replace(/[_+]/g, "-");
  const keep = [];
  for (const word of HYPHENATED) {
    if (text.includes(word)) {
      keep.push(word);
      text = text.replaceAll(word, `\u0000${keep.length - 1}\u0000`);
    }
  }
  text = text.replace(/-+/g, " ").replace(/\u0000(\d+)\u0000/g, (_, i) => keep[Number(i)]).trim();
  return text ? text[0].toUpperCase() + text.slice(1) : "";
}

// A size written in a name or a page ("480 g", "1,5 L") as an amount the sheet understands.
export function sizeOf(text) {
  const m = SIZE.exec(String(text || ""));
  if (!m) return null;
  const quantity = Number(m[1].replace(",", "."));
  const unit = m[2].toLowerCase() === "l" ? "L" : m[2].toLowerCase();
  return quantity > 0 ? { quantity, unit } : null;
}

// Layer 1: what the address says, without opening it.
export function readLink(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  const parts = parsed.pathname.split("/").filter(Boolean);
  // The product's own segment: the one before /p/<code> (Metro, Super C), else the last one with
  // letters in it (Voilà: /products/<slug>/<id>).
  const p = parts.lastIndexOf("p");
  let slug = p > 0 ? parts[p - 1] : null;
  let code = p >= 0 ? parts[p + 1] : null;
  if (!slug) {
    // A product's name in an address has words joined by hyphens; a code (123ABC) has none.
    const words = parts.filter((s) => /[a-z]{2,}-[a-z0-9]/i.test(s));
    slug = words[words.length - 1] || null;
    code = parts[parts.length - 1] !== slug ? parts[parts.length - 1] : null;
  }
  const aisle = parts.join("/");
  return {
    store: storeName(parsed.hostname),
    name: slug ? nameFromSlug(slug) : "",
    barcode: code && /^\d{8,14}$/.test(code) ? code : null,
    prepared: PREPARED_AISLE.test(aisle),
    frozen: FROZEN_AISLE.test(aisle),
  };
}

function cleanTitle(title, store) {
  let text = String(title || "").replace(/\s+/g, " ").trim();
  // "Chicken Vol-au-vent Filling | Metro" -> the product's own name.
  text = text.split(/\s[|–—]\s|\s-\s(?=[^-]*$)/)[0].trim();
  if (store) text = text.replace(new RegExp(`\\s*(at|chez|à)\\s+${store}$`, "i"), "").trim();
  return text;
}

function productNode(blocks) {
  const visit = (node) => {
    if (!node || typeof node !== "object") return null;
    if (Array.isArray(node)) return node.map(visit).find(Boolean) || null;
    const type = [].concat(node["@type"] || []);
    if (type.includes("Product")) return node;
    return visit(node["@graph"]);
  };
  for (const block of blocks) {
    try {
      const found = visit(JSON.parse(block));
      if (found) return found;
    } catch {
      // a broken block: try the next one
    }
  }
  return null;
}

// Layer 2: the page's own name, photo and size. Throws when the page can't be read.
export async function readPage(url, { fetchImpl = fetch, timeoutMs = 10000, checkUrl = assertSafeRecipeUrl } = {}) {
  // Never a local or private address (the same guard as the recipe import).
  await checkUrl(url);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res;
  try {
    res = await fetchImpl(url, {
      signal: controller.signal,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        Accept: "text/html,application/xhtml+xml",
        "Accept-Language": "fr-CA,fr;q=0.9,en;q=0.8",
      },
    });
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) throw new Error(`status ${res.status}`);
  return parsePage(await res.text(), url);
}

export function parsePage(html, url) {
  const $ = cheerio.load(html);
  const meta = (key) => $(`meta[property="${key}"], meta[name="${key}"]`).attr("content")?.trim() || null;
  const product = productNode($('script[type="application/ld+json"]').map((_, el) => $(el).contents().text()).get());
  const image = [].concat(product?.image || [])[0];
  const imageUrl = (typeof image === "object" ? image?.url || image?.contentUrl : image) || meta("og:image");
  const name = product?.name || meta("og:title") || $("title").first().text();
  const weight = product?.weight?.value != null ? `${product.weight.value} ${product.weight.unitText || ""}` : null;
  let absolute = null;
  try {
    absolute = imageUrl ? new URL(imageUrl, url).href : null;
  } catch {
    absolute = null;
  }
  return {
    name: name ? String(name).trim() : "",
    imageUrl: absolute && /^https?:\/\//.test(absolute) ? absolute : null,
    sizeText: product?.size || weight || null,
  };
}

// The draft for the confirmation sheet, from both layers. `pageRead` says whether the page
// itself could be opened (the sheet's intro says so when it couldn't).
export async function readStoreLink(url, options) {
  const link = readLink(url);
  // Only a product's own page is opened: a link with no product name or code in it (a store's
  // home page, an aisle) gives nothing, without any request.
  if (!link || (!link.name && !link.barcode)) return null;
  let page = null;
  if (process.env.STORE_LINK_PAGES !== "off") {
    try {
      page = await readPage(url, options);
    } catch {
      page = null;
    }
  }
  const pageName = page?.name ? cleanTitle(page.name, link.store) : "";
  const name = pageName || link.name;
  if (!name) return null;
  const size = sizeOf(page?.sizeText) || sizeOf(pageName) || sizeOf(link.name);
  const prepared = link.prepared || looksLikeReadyMeal(name);
  // A size is the package's, so a prepared meal is counted as one package; an ingredient takes
  // the size as its amount. The size is taken out of the name either way (the sheet shows the amount).
  return {
    name: name.replace(SIZE, "").replace(/\s{2,}/g, " ").replace(/[\s,·-]+$/, "").trim() || name,
    quantity: prepared ? 1 : size?.quantity ?? null,
    unit: prepared ? null : size?.unit ?? null,
    size: size ? `${size.quantity} ${size.unit}` : null,
    imageUrl: page?.imageUrl ?? null,
    // A store's prepared-meals aisle is its deli counter (kept in the fridge) unless it says frozen.
    location: link.frozen ? "freezer" : prepared ? "fridge" : undefined,
    isPreparedMeal: prepared,
    store: link.store,
    barcode: link.barcode,
    pageRead: !!page?.name,
  };
}
