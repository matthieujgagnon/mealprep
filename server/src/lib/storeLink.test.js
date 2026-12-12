import { describe, expect, it } from "vitest";
import { nameFromSlug, parsePage, readLink, readStoreLink, sizeOf } from "./storeLink.js";

const METRO =
  "https://www.metro.ca/en/online-grocery/aisles/deli-prepared-meals/ready-meals-sides/meat-meals/chicken-vol-au-vent-filling/p/623798008203";

describe("readLink", () => {
  it("reads a Metro link's name, barcode and aisle without opening it", () => {
    expect(readLink(METRO)).toEqual({
      store: "Metro",
      name: "Chicken vol-au-vent filling",
      barcode: "623798008203",
      prepared: true,
      frozen: false,
    });
  });

  it("reads a Voilà link and a frozen aisle", () => {
    expect(readLink("https://voila.ca/products/plaisirs-gastronomiques-chicken-filling-480-g/492203EA")).toMatchObject({
      store: "Voilà",
      name: "Plaisirs gastronomiques chicken filling 480 g",
      barcode: null,
    });
    expect(readLink("https://www.metro.ca/epicerie-en-ligne/allees/produits-surgeles/pizzas/pizza-pepperoni/p/0123456789012").frozen).toBe(true);
  });

  it("refuses what is not a web link", () => {
    expect(readLink("not a link")).toBeNull();
    expect(readLink("ftp://metro.ca/x")).toBeNull();
  });
});

describe("names and sizes", () => {
  it("keeps the hyphens of a dish's name", () => {
    expect(nameFromSlug("chicken-vol-au-vent-filling")).toBe("Chicken vol-au-vent filling");
    expect(nameFromSlug("pate-chinois")).toBe("Pate chinois");
  });
  it("reads a package size", () => {
    expect(sizeOf("Chicken filling 480 g")).toEqual({ quantity: 480, unit: "g" });
    expect(sizeOf("Lait 2 % 1,5 L")).toEqual({ quantity: 1.5, unit: "L" });
    expect(sizeOf("Chicken filling")).toBeNull();
  });
});

describe("parsePage", () => {
  it("prefers schema.org Product data, then the share tags", () => {
    const html = `<html><head>
      <meta property="og:title" content="Chicken Filling | Voilà">
      <meta property="og:image" content="/images/1.jpg">
      <script type="application/ld+json">{"@type":"Product","name":"Chicken Filling","image":"https://cdn.example.com/2.jpg","size":"480 g"}</script>
      </head></html>`;
    expect(parsePage(html, "https://voila.ca/products/x/1")).toEqual({
      name: "Chicken Filling",
      imageUrl: "https://cdn.example.com/2.jpg",
      sizeText: "480 g",
    });
    const og = `<meta property="og:title" content="Chicken Filling 480 g | Voilà"><meta property="og:image" content="/images/1.jpg">`;
    expect(parsePage(og, "https://voila.ca/products/x/1")).toMatchObject({ imageUrl: "https://voila.ca/images/1.jpg" });
  });
});

describe("readStoreLink", () => {
  it("opens nothing for a link with no product in it", async () => {
    let fetched = false;
    const draft = await readStoreLink("https://www.metro.ca/", { fetchImpl: async () => { fetched = true; return { ok: false }; }, checkUrl: async () => {} });
    expect(draft).toBeNull();
    expect(fetched).toBe(false);
  });

  it("falls back to the link when the store refuses the page (Metro)", async () => {
    const draft = await readStoreLink(METRO, { fetchImpl: async () => ({ ok: false, status: 403 }), checkUrl: async () => {} });
    expect(draft).toMatchObject({
      name: "Chicken vol-au-vent filling",
      quantity: 1,
      unit: null,
      imageUrl: null,
      isPreparedMeal: true,
      location: "fridge",
      store: "Metro",
      barcode: "623798008203",
      pageRead: false,
    });
  });

  it("uses the page when it can be read, an ingredient taking its size as the amount", async () => {
    const html = `<meta property="og:title" content="Lactantia 2% Milk 2 L | Voilà"><meta property="og:image" content="https://voila.ca/img/milk.jpg">`;
    const draft = await readStoreLink("https://voila.ca/products/lactantia-2-milk-2-l/123ABC", {
      fetchImpl: async () => ({ ok: true, text: async () => html }),
      checkUrl: async () => {},
    });
    expect(draft).toMatchObject({ name: "Lactantia 2% Milk", quantity: 2, unit: "L", imageUrl: "https://voila.ca/img/milk.jpg", isPreparedMeal: false, pageRead: true });
  });
});
