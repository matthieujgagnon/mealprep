import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { fail } from "../lib/i18n.js";
import { recordUsage } from "../lib/usage.js";
import { copyRecipeTo, friendName } from "../lib/sharing.js";
import { serializeRecipe } from "./recipes.js";
import { shelfCooking } from "../lib/friendsPage.js";

// Friend groups (design: the "Cookbook | Sharing with friends" canvas, G1-G4). Mounted at
// /api/groups behind requireAuth. The sharing rules (lib/sharing.js) hold here too:
//  - Each member says yes: a member invites a friend ("invited" until they Join), or sends the
//    group's link (saving it joins, routes/share.js).
//  - A copy, not a link: a recipe shared to a group sits on its shelf (GroupShare, the sender's
//    own recipe) until each member takes their own copy: Plan it (a copy kept off the Recipes
//    page, onShelf) or + Cookbook.
//  - Private: members see each other's first names and what is on the shelf, nothing else.
//  - Leave anytime: leaving keeps the copies you took; the last member out ends the group.
export const groupsRouter = Router();

export const GROUP_COLOURS = ["pink", "blue", "yellow", "green", "orange"];
const NAME_MAX = 40;

async function membership(userId, groupId) {
  return prisma.groupMember.findUnique({ where: { groupId_userId: { groupId, userId } } });
}
async function isMember(userId, groupId) {
  return (await membership(userId, groupId))?.status === "member";
}

async function friendIdsOf(userId) {
  const rows = await prisma.friendship.findMany({ where: { OR: [{ userAId: userId }, { userBId: userId }] } });
  return new Set(rows.map((r) => (r.userAId === userId ? r.userBId : r.userAId)));
}

// Invites the friends among `ids` (anyone else is skipped): a new "invited" row each, never a
// second one for someone already in the group.
async function inviteFriends(db, groupId, inviterId, ids) {
  const friends = await friendIdsOf(inviterId);
  const wanted = [...new Set((Array.isArray(ids) ? ids : []).filter((id) => typeof id === "string" && friends.has(id)))];
  for (const userId of wanted) {
    await db.groupMember.upsert({
      where: { groupId_userId: { groupId, userId } },
      update: {},
      create: { groupId, userId, status: "invited", invitedById: inviterId },
    });
  }
  return wanted.length;
}

// GET /api/groups - the groups you are in and the ones you are invited to:
// [{ id, name, colour, status, invitedBy, members: [{ id, name }], invited: [{ id, name }], shelfCount }].
groupsRouter.get("/", async (req, res) => {
  const mine = await prisma.groupMember.findMany({ where: { userId: req.userId }, orderBy: { createdAt: "asc" } });
  const ids = mine.map((m) => m.groupId);
  const groups = await prisma.recipeGroup.findMany({
    where: { id: { in: ids } },
    include: { members: { include: { user: { select: { id: true, name: true, nickname: true } } }, orderBy: { createdAt: "asc" } }, _count: { select: { shares: true } } },
  });
  const byId = new Map(groups.map((g) => [g.id, g]));
  const names = new Map(groups.flatMap((g) => g.members.map((m) => [m.userId, friendName(m.user)])));
  res.json(
    mine
      .map((m) => {
        const g = byId.get(m.groupId);
        if (!g) return null;
        const people = (status) => g.members.filter((x) => x.status === status).map((x) => ({ id: x.userId, name: friendName(x.user) }));
        return {
          id: g.id,
          name: g.name,
          colour: g.colour,
          status: m.status,
          invitedBy: m.invitedById ? names.get(m.invitedById) ?? null : null,
          members: people("member"),
          invited: people("invited"),
          shelfCount: m.status === "member" ? g._count.shares : 0,
        };
      })
      .filter(Boolean),
  );
});

// POST /api/groups { name, colour, friendIds } - a new group: you are its first member, and the
// friends you picked are invited. 201 { id }.
groupsRouter.post("/", async (req, res) => {
  const name = typeof req.body?.name === "string" ? req.body.name.trim().slice(0, NAME_MAX) : "";
  if (!name) return res.status(400).json(fail(req, "groups.nameRequired"));
  const colour = GROUP_COLOURS.includes(req.body?.colour) ? req.body.colour : GROUP_COLOURS[0];
  const group = await prisma.$transaction(async (tx) => {
    const made = await tx.recipeGroup.create({ data: { name, colour, createdById: req.userId } });
    await tx.groupMember.create({ data: { groupId: made.id, userId: req.userId, status: "member", joinedAt: new Date() } });
    await inviteFriends(tx, made.id, req.userId, req.body?.friendIds);
    return made;
  });
  recordUsage(req.userId, "group_made");
  res.status(201).json({ id: group.id });
});

// POST /api/groups/:id/invite { friendIds } - a member invites more friends. 200 { invited }.
groupsRouter.post("/:id/invite", async (req, res) => {
  const groupId = String(req.params.id);
  if (!(await isMember(req.userId, groupId))) return res.status(404).json(fail(req, "groups.notFound"));
  const invited = await inviteFriends(prisma, groupId, req.userId, req.body?.friendIds);
  res.json({ invited });
});

// POST /api/groups/:id/join - say yes to an invite. 200 { joined: true }.
groupsRouter.post("/:id/join", async (req, res) => {
  const groupId = String(req.params.id);
  const row = await membership(req.userId, groupId);
  if (!row) return res.status(404).json(fail(req, "groups.notFound"));
  if (row.status !== "member") {
    await prisma.groupMember.update({ where: { id: row.id }, data: { status: "member", joinedAt: new Date() } });
    recordUsage(req.userId, "group_joined", { detail: "invite" });
  }
  res.json({ joined: true });
});

// DELETE /api/groups/:id/membership - leave the group, or say no to an invite. Copies you took
// stay. The last member out ends the group (its shelf and invites go with it). 204.
groupsRouter.delete("/:id/membership", async (req, res) => {
  const groupId = String(req.params.id);
  await prisma.$transaction(async (tx) => {
    await tx.groupMember.deleteMany({ where: { groupId, userId: req.userId } });
    await tx.groupShare.deleteMany({ where: { groupId, senderId: req.userId } });
    const left = await tx.groupMember.count({ where: { groupId, status: "member" } });
    if (left === 0) await tx.recipeGroup.deleteMany({ where: { id: groupId } });
  });
  res.status(204).end();
});

// The shelf card of a share: the sender's recipe as it is now (title, a web photo, times, meal
// types), who put it there, and what the person already did with it (their copy, if any).
function shelfCard(share, me, copy, cooking = {}) {
  const r = share.recipe;
  const photo = r.photoUrl && /^https?:\/\//.test(r.photoUrl) ? r.photoUrl : null;
  return {
    id: share.id,
    sharedAt: share.createdAt,
    from: share.senderId === me ? null : friendName(share.sender),
    mine: share.senderId === me,
    ownRecipeId: share.senderId === me ? share.recipeId : null,
    recipe: {
      title: r.title,
      photoUrl: photo,
      prepTimeMinutes: r.prepTimeMinutes,
      cookTimeMinutes: r.cookTimeMinutes,
      mealSlots: r.mealSlots,
      isPrepared: r.isPrepared,
      ingredientCount: r.ingredients.length,
    },
    copy: copy ? { id: copy.id, inCookbook: copy.inCookbook, onShelf: copy.onShelf } : null,
    // Who cooked it (lib/friendsPage.js): on your own recipe, the members whose cooking shows; on a
    // friend's, when you cooked your copy.
    cookedBy: share.senderId === me ? cooking.cookedBy || [] : [],
    iCookedAt: share.senderId === me ? null : cooking.iCookedAt || null,
  };
}

// GET /api/groups/:id/shelf - what is on the group's shelf, newest first. Members only.
groupsRouter.get("/:id/shelf", async (req, res) => {
  const groupId = String(req.params.id);
  if (!(await isMember(req.userId, groupId))) return res.status(404).json(fail(req, "groups.notFound"));
  const shares = await prisma.groupShare.findMany({
    where: { groupId },
    orderBy: { createdAt: "desc" },
    include: { recipe: { include: { ingredients: { select: { id: true } } } }, sender: { select: { name: true, nickname: true } } },
  });
  const copies = await prisma.recipe.findMany({
    where: { userId: req.userId, sharedSourceId: { in: shares.map((s) => s.recipeId) } },
    select: { id: true, sharedSourceId: true, inCookbook: true, onShelf: true },
  });
  const copyOf = new Map(copies.map((c) => [c.sharedSourceId, c]));
  const cooking = await shelfCooking(req.userId, shares);
  res.json(shares.map((s) => shelfCard(s, req.userId, copyOf.get(s.recipeId), cooking[s.recipeId])));
});

// POST /api/groups/:id/shelf { recipeId } - put one of your recipes on the group's shelf.
// 201 { id }, or 200 { id, already: true } when it is already there.
groupsRouter.post("/:id/shelf", async (req, res) => {
  const groupId = String(req.params.id);
  if (!(await isMember(req.userId, groupId))) return res.status(404).json(fail(req, "groups.notFound"));
  const recipeId = req.body?.recipeId;
  const recipe = typeof recipeId === "string" ? await prisma.recipe.findFirst({ where: { id: recipeId, userId: req.userId, isPlaceholder: false, isPlate: false } }) : null;
  if (!recipe) return res.status(404).json(fail(req, "notFound.recipe"));
  const had = await prisma.groupShare.findUnique({ where: { groupId_recipeId: { groupId, recipeId } } });
  if (had) return res.json({ id: had.id, already: true });
  const share = await prisma.groupShare.create({ data: { groupId, senderId: req.userId, recipeId } });
  recordUsage(req.userId, "recipe_shared_to_group");
  res.status(201).json({ id: share.id, already: false });
});

// POST /api/groups/:id/shelf/:shareId/copy { toCookbook } - take your own copy of a shelf recipe:
// for Plan it (kept off the Recipes page, onShelf) or straight into the Cookbook. A copy you
// already have is reused (and moved to the Cookbook when asked). 200 { recipe }.
groupsRouter.post("/:id/shelf/:shareId/copy", async (req, res) => {
  const groupId = String(req.params.id);
  if (!(await isMember(req.userId, groupId))) return res.status(404).json(fail(req, "groups.notFound"));
  const share = await prisma.groupShare.findFirst({
    where: { id: String(req.params.shareId), groupId },
    include: { recipe: { include: { ingredients: true } }, sender: { select: { id: true, name: true, nickname: true } } },
  });
  if (!share) return res.status(404).json(fail(req, "notFound.recipe"));
  if (share.senderId === req.userId) return res.status(400).json(fail(req, "groups.ownRecipe"));
  const toCookbook = req.body?.toCookbook === true;
  const recipe = await prisma.$transaction(async (tx) => {
    const had = await tx.recipe.findFirst({ where: { userId: req.userId, sharedSourceId: share.recipeId }, include: { ingredients: true } });
    if (had) {
      if (!toCookbook || had.inCookbook) return had;
      return tx.recipe.update({ where: { id: had.id }, data: { inCookbook: true, onShelf: false, isExample: false }, include: { ingredients: true } });
    }
    return copyRecipeTo(tx, share.recipe, req.userId, { id: share.sender.id, name: friendName(share.sender) }, new Date(), { groupId, toCookbook });
  });
  recordUsage(req.userId, "shelf_recipe_taken", { detail: toCookbook ? "cookbook" : "plan" });
  res.json({ recipe: serializeRecipe(recipe) });
});
