import { PHOTO_STAMP, profilePhotoUrl } from "./profilePhoto.js";
import { prisma } from "./prisma.js";
import { friendName } from "./sharing.js";

// The Friends page (design: the "Cookbook | Friends page" canvas, Dec 2026): who cooked what
// between friends, worked out from what is already saved. A copy of a shared recipe keeps the
// recipe it came from (Recipe.sharedSourceId) and who sent it (sharedById); "I cooked this" marks
// the planned meal (PlannerEntry.cookedAt). Nothing new is tracked.
//
// Private by default (lib/sharing.js): a person's cooking of a friend's recipe is shown only to
// the friend who shared that recipe, and only once the cook said yes (User.showCooking true; null,
// never asked, counts as no). Whether they kept it in their Cookbook goes with it. What you
// cooked yourself is always yours to see.

const LATELY_MAX = 30;

const webPhoto = (url) => (url && /^(https?:\/\/|\/api\/recipe-images\/)/.test(url) ? url : null);

async function friendsOf(me, db) {
  const rows = await db.friendship.findMany({ where: { OR: [{ userAId: me }, { userBId: me }] }, orderBy: { createdAt: "desc" } });
  return rows.map((r) => ({ id: r.userAId === me ? r.userBId : r.userAId, since: r.createdAt }));
}

// Everything the page and a friend's screen read, in a handful of queries.
export async function cookingFacts(me, db = prisma) {
  const friends = await friendsOf(me, db);
  // Copies other people took of my recipes (sent straight, by link, or from a group's shelf).
  const theirCopies = await db.recipe.findMany({
    where: { sharedById: me, userId: { not: me }, sharedSourceId: { not: null } },
    select: { id: true, userId: true, sharedSourceId: true, inCookbook: true, sharedAt: true, sharedGroupId: true },
  });
  // My copies of other people's recipes.
  const myCopies = await db.recipe.findMany({
    where: { userId: me, sharedById: { not: null }, sharedSourceId: { not: null } },
    select: {
      id: true,
      title: true,
      photoUrl: true,
      sharedById: true,
      sharedByName: true,
      sharedAt: true,
      sharedGroupId: true,
      sharedSeen: true,
      inCookbook: true,
      onShelf: true,
      prepTimeMinutes: true,
      cookTimeMinutes: true,
    },
  });
  const peopleIds = [...new Set([...friends.map((f) => f.id), ...theirCopies.map((c) => c.userId), ...myCopies.map((c) => c.sharedById)])];
  const users = await db.user.findMany({ where: { id: { in: peopleIds } }, select: { id: true, name: true, nickname: true, showCooking: true, ...PHOTO_STAMP } });
  const sources = await db.recipe.findMany({
    where: { userId: me, id: { in: [...new Set(theirCopies.map((c) => c.sharedSourceId))] } },
    select: { id: true, title: true, photoUrl: true },
  });
  const cooks = await db.plannerEntry.findMany({
    where: { recipeId: { in: [...theirCopies, ...myCopies].map((c) => c.id) }, cookedAt: { not: null }, isLeftover: false },
    select: { recipeId: true, userId: true, cookedAt: true },
  });
  // Recipes friends put on the shelves of my groups.
  const groupIds = (await db.groupMember.findMany({ where: { userId: me, status: "member" }, select: { groupId: true } })).map((m) => m.groupId);
  const groupShares = groupIds.length
    ? await db.groupShare.findMany({
        where: { groupId: { in: groupIds }, senderId: { not: me } },
        include: { recipe: { select: { title: true } }, group: { select: { id: true, name: true, colour: true } } },
        orderBy: { createdAt: "desc" },
        take: LATELY_MAX,
      })
    : [];
  return { me, friends, users, theirCopies, myCopies, sources, cooks, groupShares };
}

// The facts turned into what the screens show. Pure, so it is tested without a database.
export function buildFriendsPage(facts, now = new Date()) {
  const { me, friends, users, theirCopies, myCopies, sources, cooks, groupShares } = facts;
  const userById = new Map(users.map((u) => [u.id, u]));
  const nameOf = (id) => friendName(userById.get(id)) || null;
  const photoOf = (id) => profilePhotoUrl(id, userById.get(id)?.profilePhoto?.updatedAt);
  const shows = (id) => userById.get(id)?.showCooking === true;
  const sourceById = new Map(sources.map((s) => [s.id, s]));
  const theirCopyById = new Map(theirCopies.map((c) => [c.id, c]));
  const myCopyById = new Map(myCopies.map((c) => [c.id, c]));

  const theyCooked = []; // { who, sourceId, at, kept }
  const iCooked = []; // { copy, at }
  for (const cook of cooks) {
    const theirs = theirCopyById.get(cook.recipeId);
    if (theirs && cook.userId === theirs.userId && shows(theirs.userId) && sourceById.has(theirs.sharedSourceId)) {
      theyCooked.push({ who: theirs.userId, sourceId: theirs.sharedSourceId, at: cook.cookedAt, kept: theirs.inCookbook });
    }
    const mine = myCopyById.get(cook.recipeId);
    if (mine && cook.userId === me) iCooked.push({ copy: mine, at: cook.cookedAt });
  }

  const person = (id) => ({ id, name: nameOf(id), photoUrl: photoOf(id) });
  const lately = [
    ...theyCooked.map((c) => ({ kind: "theyCooked", who: person(c.who), recipe: { title: sourceById.get(c.sourceId).title }, at: c.at, kept: c.kept })),
    ...iCooked.map((c) => ({ kind: "iCooked", who: { id: c.copy.sharedById, name: nameOf(c.copy.sharedById) || c.copy.sharedByName, photoUrl: photoOf(c.copy.sharedById) }, recipe: { id: c.copy.id, title: c.copy.title }, at: c.at })),
    ...theirCopies
      .filter((c) => !c.sharedGroupId && sourceById.has(c.sharedSourceId))
      .map((c) => ({ kind: "youSent", who: person(c.userId), recipe: { title: sourceById.get(c.sharedSourceId).title }, at: c.sharedAt })),
    ...myCopies
      .filter((c) => !c.sharedGroupId)
      .map((c) => ({ kind: "sentYou", who: { id: c.sharedById, name: nameOf(c.sharedById) || c.sharedByName, photoUrl: photoOf(c.sharedById) }, recipe: { id: c.id, title: c.title }, at: c.sharedAt })),
    ...groupShares.map((s) => ({ kind: "groupShare", who: person(s.senderId), recipe: { title: s.recipe.title }, group: s.group, at: s.createdAt })),
  ]
    .filter((e) => e.at)
    .sort((a, b) => new Date(b.at) - new Date(a.at))
    .slice(0, LATELY_MAX);

  // My recipes friends cooked: each with who cooked it and how often, most cooked first.
  const bySource = new Map();
  for (const c of theyCooked) {
    const row = bySource.get(c.sourceId) || { total: 0, last: null, cooks: new Map() };
    row.total += 1;
    row.cooks.set(c.who, (row.cooks.get(c.who) || 0) + 1);
    if (!row.last || new Date(c.at) > new Date(row.last)) row.last = c.at;
    bySource.set(c.sourceId, row);
  }
  const cookedMine = [...bySource.entries()]
    .map(([id, row]) => ({
      recipeId: id,
      title: sourceById.get(id).title,
      photoUrl: webPhoto(sourceById.get(id).photoUrl),
      total: row.total,
      lastAt: row.last,
      cooks: [...row.cooks.entries()].map(([who, count]) => ({ ...person(who), count })),
    }))
    .sort((a, b) => b.total - a.total || new Date(b.lastAt) - new Date(a.lastAt));
  const sharedSources = [...new Set(theirCopies.map((c) => c.sharedSourceId))].filter((id) => sourceById.has(id));
  const notCookedYet = sharedSources.filter((id) => !bySource.has(id)).map((id) => sourceById.get(id).title);

  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const cooksThisMonth = [...theyCooked, ...iCooked].filter((c) => new Date(c.at) >= monthStart).length;

  // Each friend's card: what you swapped (newest first, up to 3), how many each way, the last of
  // your recipes they cooked (when their cooking shows), and whether something they sent is unopened.
  const newest = (a, b) => new Date(b.at) - new Date(a.at);
  const friendRows = friends
    .filter((f) => userById.has(f.id))
    .map((f) => {
      const received = myCopies.filter((c) => c.sharedById === f.id);
      const sent = theirCopies.filter((c) => c.userId === f.id && sourceById.has(c.sharedSourceId));
      const swapped = [
        ...received.map((c) => ({ title: c.title, photoUrl: webPhoto(c.photoUrl), at: c.sharedAt, from: "them" })),
        ...sent.map((c) => ({ title: sourceById.get(c.sharedSourceId).title, photoUrl: webPhoto(sourceById.get(c.sharedSourceId).photoUrl), at: c.sharedAt, from: "you" })),
      ].sort(newest);
      const lastCook = theyCooked.filter((c) => c.who === f.id).sort(newest)[0];
      return {
        id: f.id,
        name: nameOf(f.id),
        photoUrl: photoOf(f.id),
        since: f.since,
        private: !shows(f.id),
        cookedMine: theyCooked.filter((c) => c.who === f.id).length,
        iCooked: iCooked.filter((c) => c.copy.sharedById === f.id).length,
        sentYou: received.length,
        youSent: sent.length,
        swapped: swapped.slice(0, 3).map(({ title, photoUrl, from }) => ({ title, photoUrl, from })),
        moreSwapped: Math.max(0, swapped.length - 3),
        lastCooked: lastCook ? { title: sourceById.get(lastCook.sourceId).title, at: lastCook.at } : null,
        hasNew: received.some((c) => c.sharedSeen === false),
      };
    });

  // From your friends: the recipes they sent you, the ones not yet in your Cookbook first.
  const lastCookOf = (copyId) => iCooked.filter((c) => c.copy.id === copyId).map((c) => c.at).sort((a, b) => new Date(b) - new Date(a))[0] || null;
  const fromFriends = myCopies
    .map((c) => ({
      id: c.id,
      title: c.title,
      photoUrl: webPhoto(c.photoUrl),
      from: nameOf(c.sharedById) || c.sharedByName,
      fromId: c.sharedById,
      fromPhotoUrl: photoOf(c.sharedById),
      sharedAt: c.sharedAt,
      minutes: (c.prepTimeMinutes || 0) + (c.cookTimeMinutes || 0) || null,
      inCookbook: c.inCookbook,
      onShelf: c.onShelf,
      isNew: c.sharedSeen === false,
      iCookedAt: lastCookOf(c.id),
    }))
    .sort((a, b) => Number(a.inCookbook) - Number(b.inCookbook) || new Date(b.sharedAt) - new Date(a.sharedAt))
    .slice(0, 12);

  // You shared: each of your recipes someone has, who has it, and who cooked it (when it shows).
  const youShared = sharedSources
    .map((id) => {
      const copies = theirCopies.filter((c) => c.sharedSourceId === id);
      const row = bySource.get(id);
      return {
        recipeId: id,
        title: sourceById.get(id).title,
        photoUrl: webPhoto(sourceById.get(id).photoUrl),
        holders: [...new Set(copies.map((c) => c.userId))].map(person),
        cooks: row ? [...row.cooks.entries()].map(([who, count]) => ({ ...person(who), count })) : [],
        lastCookedAt: row?.last ?? null,
        sharedAt: copies.map((c) => c.sharedAt).sort((a, b) => new Date(b) - new Date(a))[0],
      };
    })
    .sort((a, b) => new Date(b.sharedAt) - new Date(a.sharedAt))
    .slice(0, 12);

  return { cooksThisMonth, lately, cookedMine, notCookedYet, friends: friendRows, fromFriends, youShared };
}

// One friend's screen: my recipes they cooked (and the ones they have but did not cook, only when
// their cooking shows), their recipes I have, and the groups we are both in.
export function buildFriendDetail(facts, friendId, sharedGroups = []) {
  const { me, friends, users, theirCopies, myCopies, sources, cooks } = facts;
  const friend = friends.find((f) => f.id === friendId);
  const user = users.find((u) => u.id === friendId);
  if (!friend || !user) return null;
  const visible = user.showCooking === true;
  const sourceById = new Map(sources.map((s) => [s.id, s]));
  const copies = theirCopies.filter((c) => c.userId === friendId && sourceById.has(c.sharedSourceId));
  const cooksOf = (recipeId, who) => cooks.filter((k) => k.recipeId === recipeId && k.userId === who).map((k) => k.cookedAt);
  const summary = (dates) => ({ count: dates.length, lastAt: dates.length ? dates.reduce((a, b) => (new Date(a) > new Date(b) ? a : b)) : null });

  const yours = visible
    ? copies
        .map((c) => ({ title: sourceById.get(c.sharedSourceId).title, photoUrl: webPhoto(sourceById.get(c.sharedSourceId).photoUrl), kept: c.inCookbook, ...summary(cooksOf(c.id, friendId)) }))
        .sort((a, b) => b.count - a.count || new Date(b.lastAt || 0) - new Date(a.lastAt || 0))
    : [];
  const theirs = myCopies
    .filter((c) => c.sharedById === friendId)
    .map((c) => ({ id: c.id, title: c.title, photoUrl: webPhoto(c.photoUrl), inCookbook: c.inCookbook, onShelf: c.onShelf, ...summary(cooksOf(c.id, me)) }));

  return {
    id: friendId,
    name: friendName(user),
    photoUrl: profilePhotoUrl(friendId, user.profilePhoto?.updatedAt),
    since: friend.since,
    private: !visible,
    stats: { cookedMine: yours.reduce((n, r) => n + r.count, 0), iCooked: theirs.reduce((n, r) => n + r.count, 0), shared: copies.length + theirs.length },
    yours,
    hasOfYours: copies.length,
    theirs,
    groups: sharedGroups,
  };
}

// For a group's shelf: who cooked each of MY recipes on it (members whose cooking shows), and when I
// cooked my copy of a friend's. { [recipeId]: { cookedBy: [{ id, name, count }] } | { iCookedAt } }.
export async function shelfCooking(me, shares, db = prisma) {
  const mineIds = shares.filter((s) => s.senderId === me).map((s) => s.recipeId);
  const otherIds = shares.filter((s) => s.senderId !== me).map((s) => s.recipeId);
  const copies = await db.recipe.findMany({
    where: { OR: [{ sharedById: me, sharedSourceId: { in: mineIds }, userId: { not: me } }, { userId: me, sharedSourceId: { in: otherIds } }] },
    select: { id: true, userId: true, sharedSourceId: true, user: { select: { id: true, name: true, nickname: true, showCooking: true } } },
  });
  const cooks = await db.plannerEntry.findMany({
    where: { recipeId: { in: copies.map((c) => c.id) }, cookedAt: { not: null }, isLeftover: false },
    select: { recipeId: true, userId: true, cookedAt: true },
  });
  const out = {};
  for (const c of copies) {
    const dates = cooks.filter((k) => k.recipeId === c.id && k.userId === c.userId).map((k) => k.cookedAt);
    if (!dates.length) continue;
    if (c.userId === me) {
      out[c.sharedSourceId] = { ...out[c.sharedSourceId], iCookedAt: dates.reduce((a, b) => (new Date(a) > new Date(b) ? a : b)) };
    } else if (c.user?.showCooking === true) {
      const row = out[c.sharedSourceId] || { cookedBy: [] };
      row.cookedBy = [...(row.cookedBy || []), { id: c.userId, name: friendName(c.user), count: dates.length }];
      out[c.sharedSourceId] = row;
    }
  }
  return out;
}
