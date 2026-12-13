// The product database: every flyer name the app has seen, and the product
// group it belongs to (lib/productGroups.js). Shared by every account, since
// a flyer's item names are the same for everyone.
//
//   source "rule"  - sorted by the fixed rules; re-sorted when the rules
//                    change, so it always says what the rules say today
//   source "admin" - a person's fix; always wins, the rules never touch it
//
// Each name is sorted once and kept, so the list grows every week and later
// steps (a "To sort" list, an AI suggestion for the few names the rules
// can't place) only ever look at names nobody has seen before.
import { prisma } from "./prisma.js";
import { groupWithFixes, matchKeyOf, productGroupFor } from "./productGroups.js";

export { groupWithFixes, matchKeyOf };

// Saves what each deal's name was sorted into. New names are added; a rule
// answer that changed is brought up to date; a person's fix is left alone.
export async function recordProductMatches(deals, db = prisma) {
  const byName = new Map();
  for (const deal of deals) {
    const name = matchKeyOf(deal);
    if (name && !byName.has(name)) byName.set(name, productGroupFor(deal));
  }
  if (byName.size === 0) return { added: 0, updated: 0 };
  const names = [...byName.keys()];
  const known = await db.productMatch.findMany({ where: { name: { in: names } }, select: { name: true, groupId: true, source: true } });
  const knownByName = new Map(known.map((k) => [k.name, k]));
  const fresh = names.filter((n) => !knownByName.has(n)).map((name) => ({ name, groupId: byName.get(name), source: "rule" }));
  const stale = known.filter((k) => k.source === "rule" && k.groupId !== byName.get(k.name));
  await db.$transaction([
    ...(fresh.length ? [db.productMatch.createMany({ data: fresh, skipDuplicates: true })] : []),
    ...stale.map((k) => db.productMatch.update({ where: { name: k.name }, data: { groupId: byName.get(k.name) } })),
  ]);
  return { added: fresh.length, updated: stale.length };
}

// A person's fixes, name -> group. Small: only the names somebody corrected.
export async function loadProductFixes(db = prisma) {
  const rows = await db.productMatch.findMany({ where: { source: { not: "rule" } }, select: { name: true, groupId: true } });
  return new Map(rows.map((r) => [r.name, r.groupId]));
}

// Matt's To sort answers (lib/toSort.js), name -> { label, parts }: only
// the lines he sorted, with what he changed.
export async function loadSortAnswers(db = prisma) {
  const rows = await db.productMatch.findMany({ where: { sortedAt: { not: null } }, select: { name: true, label: true, parts: true } });
  return new Map(rows.map((r) => [r.name, { label: r.label || null, parts: Array.isArray(r.parts) ? r.parts : null }]));
}

// recordProductMatches for the import and upload routes: never fails them
// (the names are kept next time instead).
export async function keepProductMatches(deals) {
  try {
    return await recordProductMatches(deals);
  } catch (err) {
    console.error("Couldn't save product matches:", err.message);
    return null;
  }
}
