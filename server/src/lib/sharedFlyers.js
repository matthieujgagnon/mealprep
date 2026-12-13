// Which flyer rows an account sees. Each Flipp flyer is saved once for
// every account (FlyerDeal.shared, userId null), since it's the same flyer
// for everyone near the same stores; uploads stay the account's own.
//
//   this week's deals - the account's own current rows (uploads), plus the
//                       shared rows of the flyers its last import found
//                       (FlyerSettings.flyerIds)
//   price history     - the account's own rows, plus every shared row from
//                       the stores it picked, whoever's import saved it, so
//                       a new account starts with the full history
import { prisma } from "./prisma.js";

function parseList(json) {
  try {
    const list = JSON.parse(json || "[]");
    return Array.isArray(list) ? list.filter((s) => typeof s === "string" && s) : [];
  } catch {
    return [];
  }
}

// { flyerIds, stores } for an account; both empty when it has never opened
// Flyers (no settings row), so it sees only its own uploads.
export async function flyerScope(userId, db = prisma) {
  const settings = await db.flyerSettings.findUnique({ where: { userId }, select: { flyerIds: true, stores: true } });
  return scopeOf(settings);
}

export function scopeOf(settings) {
  return { flyerIds: parseList(settings?.flyerIds), stores: parseList(settings?.stores) };
}

// This week's deals.
export function currentWhere(userId, scope) {
  return {
    OR: [{ userId, isCurrent: true }, ...(scope.flyerIds.length ? [{ shared: true, flyerId: { in: scope.flyerIds } }] : [])],
  };
}

// Every row a price history can read: this week's included.
export function historyWhere(userId, scope) {
  return { OR: [{ userId }, ...(scope.stores.length ? [{ shared: true, store: { in: scope.stores } }] : [])] };
}

// Past weeks only: the account's own superseded rows, and shared rows from
// its stores that aren't on one of this week's flyers.
export function pastWhere(userId, scope) {
  return {
    OR: [
      { userId, isCurrent: false },
      ...(scope.stores.length
        ? [{ shared: true, store: { in: scope.stores }, OR: [{ flyerId: null }, { flyerId: { notIn: scope.flyerIds } }] }]
        : []),
    ],
  };
}

// A deal the account can open (its photo, say): its own, or a shared one.
export function visibleWhere(userId, id) {
  return { id, OR: [{ userId }, { shared: true }] };
}
