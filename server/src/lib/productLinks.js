// Links flyer lines to their product (lib/products.js): creates the
// products it hasn't seen yet and sets FlyerDeal.productId. Run on the
// lines an import or upload just saved, and on every line of the last 6
// months once at start-up, so a change to the brand list or the rules
// re-links what's already stored.
import { prisma } from "./prisma.js";
import { aisleFor } from "./dealAisle.js";
import { groupWithFixes } from "./productGroups.js";
import { loadProductFixes } from "./productMatches.js";
import { productOf } from "./products.js";
import { HISTORY_WINDOW_MS } from "./importReport.js";

const SELECT = { id: true, item: true, matchName: true, category: true, store: true, productId: true, createdAt: true };

// Links every line matching `where`. Returns { linked, products, changed }.
export async function linkProducts(where, db = prisma) {
  const rows = await db.flyerDeal.findMany({ where, select: SELECT, orderBy: { createdAt: "asc" } });
  if (rows.length === 0) return { linked: 0, products: 0, changed: 0 };
  const fixes = await loadProductFixes(db);

  // key -> { product fields, rows }; the newest line names the product.
  const byKey = new Map();
  const unlinked = [];
  for (const row of rows) {
    const groupId = groupWithFixes({ ...row, aisle: aisleFor(row) }, fixes);
    const p = productOf(row, groupId);
    if (!p.key) {
      if (row.productId) unlinked.push(row.id);
      continue;
    }
    const entry = byKey.get(p.key) || { p, ids: [], name: row.item };
    entry.ids.push(row);
    entry.name = row.item;
    byKey.set(p.key, entry);
  }

  const keys = [...byKey.keys()];
  const fresh = keys.map((key) => {
    const { p, name } = byKey.get(key);
    return {
      key,
      brandId: p.brandId,
      groupId: p.groupId,
      grams: p.grams ?? null,
      ml: p.ml ?? null,
      count: p.count ?? null,
      words: p.words.join(" "),
      name: name.slice(0, 300),
    };
  });
  for (let i = 0; i < fresh.length; i += 1000) {
    await db.product.createMany({ data: fresh.slice(i, i + 1000), skipDuplicates: true });
  }
  const idByKey = new Map();
  for (let i = 0; i < keys.length; i += 1000) {
    const found = await db.product.findMany({ where: { key: { in: keys.slice(i, i + 1000) } }, select: { id: true, key: true } });
    for (const f of found) idByKey.set(f.key, f.id);
  }

  // Lines grouped by the product they should point to, only where it changes.
  const moves = new Map();
  for (const [key, { ids }] of byKey) {
    const productId = idByKey.get(key);
    const changed = ids.filter((r) => r.productId !== productId).map((r) => r.id);
    if (changed.length) moves.set(productId, changed);
  }
  let changed = unlinked.length;
  for (let i = 0; i < unlinked.length; i += 1000) {
    await db.flyerDeal.updateMany({ where: { id: { in: unlinked.slice(i, i + 1000) } }, data: { productId: null } });
  }
  for (const [productId, ids] of moves) {
    for (let i = 0; i < ids.length; i += 1000) {
      await db.flyerDeal.updateMany({ where: { id: { in: ids.slice(i, i + 1000) } }, data: { productId } });
    }
    changed += ids.length;
  }
  const linked = [...byKey.values()].reduce((n, e) => n + e.ids.length, 0);
  return { linked, products: byKey.size, changed };
}

// Every line of the last 6 months, at start-up.
export function linkAllProducts() {
  return linkProducts({ createdAt: { gte: new Date(Date.now() - HISTORY_WINDOW_MS) } });
}

// linkProducts for the import and upload routes: never fails them (the
// lines are linked at the next start-up instead).
export async function keepProductLinks(where) {
  try {
    return await linkProducts(where);
  } catch (err) {
    console.error("Couldn't link flyer lines to products:", err.message);
    return null;
  }
}
