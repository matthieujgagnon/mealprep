import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { fail } from "../lib/i18n.js";
import { requireAuth } from "../lib/auth.js";
import { recordUsage } from "../lib/usage.js";
import { copyRecipeTo, friendName, linkExpiry, newToken, pairOf, previewOf } from "../lib/sharing.js";
import { tellFriendRecipe } from "../lib/alerts.js";
import { serializeRecipe } from "./recipes.js";
import { buildFriendDetail, buildFriendsPage, cookingFacts } from "../lib/friendsPage.js";

// Sharing recipes with friends (lib/sharing.js has the rules). Two routers:
//  - /api/share: share links. Making one and saving one need a session; looking at one does not,
//    so a friend without an account sees what they were sent before signing up.
//  - /api/friends (behind requireAuth in index.js): your friends, removing one, and sending a
//    recipe straight to one.
export const shareRouter = Router();
export const friendsRouter = Router();

// A recipe the person can share: their own, a real one (not a planner placeholder card or a
// meal-maker plate).
async function ownRecipe(userId, id) {
  if (typeof id !== "string" || !id) return null;
  return prisma.recipe.findFirst({ where: { id, userId, isPlaceholder: false, isPlate: false }, include: { ingredients: true } });
}

// The session check for the share routes that need one. index.js mounts /api/share without
// requireAuth (looking at a link needs none), so nothing has set req.userId before this; the
// database test sets it itself.
const signedIn = (req, res, next) => (req.userId ? next() : requireAuth(req, res, next));

async function areFriends(a, b) {
  if (a === b) return false;
  return Boolean(await prisma.friendship.findUnique({ where: { userAId_userBId: pairOf(a, b) } }));
}

// POST /api/share/links { recipeId? | groupId? } - a new link for one of your recipes, an invite
// to a group you are in (groupId), or, with neither, a plain friend invite. 201 { token, path, expiresAt }.
shareRouter.post("/links", signedIn, async (req, res) => {
  const groupId = typeof req.body?.groupId === "string" ? req.body.groupId : null;
  const recipeId = groupId ? null : req.body?.recipeId ?? null;
  if (recipeId !== null && !(await ownRecipe(req.userId, recipeId))) return res.status(404).json(fail(req, "notFound.recipe"));
  if (groupId) {
    const row = await prisma.groupMember.findUnique({ where: { groupId_userId: { groupId, userId: req.userId } } });
    if (row?.status !== "member") return res.status(404).json(fail(req, "groups.notFound"));
  }
  const link = await prisma.shareLink.create({ data: { token: newToken(), senderId: req.userId, recipeId, groupId, expiresAt: linkExpiry() } });
  recordUsage(req.userId, "share_link_made", { detail: recipeId ? "recipe" : groupId ? "group" : "invite" });
  res.status(201).json({ token: link.token, path: `/share/${link.token}`, expiresAt: link.expiresAt });
});

// GET /api/share/:token - what the link holds, for anyone (signed in or not): the sender's first
// name and a preview of the recipe. 404 when there is no such link; an expired one still answers,
// with expired: true, so the page can say so.
shareRouter.get("/:token", async (req, res) => {
  const link = await prisma.shareLink.findUnique({ where: { token: String(req.params.token) } });
  if (!link) return res.status(404).json(fail(req, "share.notFound"));
  const sender = await prisma.user.findUnique({ where: { id: link.senderId }, select: { name: true, nickname: true } });
  const recipe = link.recipeId ? await prisma.recipe.findFirst({ where: { id: link.recipeId, userId: link.senderId }, include: { ingredients: true } }) : null;
  const group = link.groupId ? await prisma.recipeGroup.findUnique({ where: { id: link.groupId }, select: { name: true, colour: true } }) : null;
  res.json(previewOf(link, sender, recipe, new Date(), group));
});

// POST /api/share/:token/save - the person says yes: they become the sender's friend and, for a
// recipe link, get their own copy (once: saving the same recipe again gives back the copy they
// already have). 200 { friendName, recipe | null, own: false }. Your own link: { own: true }.
// 410 when the link has expired or the recipe was deleted.
shareRouter.post("/:token/save", signedIn, async (req, res) => {
  const link = await prisma.shareLink.findUnique({ where: { token: String(req.params.token) } });
  if (!link) return res.status(404).json(fail(req, "share.notFound"));
  if (link.senderId === req.userId) return res.json({ own: true, friendName: null, recipe: null });
  if (link.expiresAt < new Date()) return res.status(410).json(fail(req, "share.expired"));
  const senderUser = await prisma.user.findUnique({ where: { id: link.senderId }, select: { id: true, name: true, nickname: true } });
  if (!senderUser) return res.status(410).json(fail(req, "share.expired"));
  const sender = { id: senderUser.id, name: friendName(senderUser) };

  const source = link.recipeId ? await prisma.recipe.findFirst({ where: { id: link.recipeId, userId: link.senderId }, include: { ingredients: true } }) : null;
  if (link.recipeId && !source) return res.status(410).json(fail(req, "share.gone"));

  if (link.groupId && !(await prisma.recipeGroup.findUnique({ where: { id: link.groupId } }))) return res.status(410).json(fail(req, "share.gone"));

  const result = await prisma.$transaction(async (tx) => {
    const pair = pairOf(req.userId, link.senderId);
    await tx.friendship.upsert({ where: { userAId_userBId: pair }, update: {}, create: pair });
    // A group's link: saving it is saying yes, so you are a member (an invite you had turns into one).
    if (link.groupId) {
      await tx.groupMember.upsert({
        where: { groupId_userId: { groupId: link.groupId, userId: req.userId } },
        update: { status: "member", joinedAt: new Date() },
        create: { groupId: link.groupId, userId: req.userId, status: "member", invitedById: link.senderId, joinedAt: new Date() },
      });
    }
    if (!source) return null;
    const had = await tx.recipe.findFirst({ where: { userId: req.userId, sharedSourceId: source.id }, include: { ingredients: true } });
    return had || copyRecipeTo(tx, source, req.userId, sender);
  });
  recordUsage(req.userId, "share_link_saved", { detail: source ? "recipe" : link.groupId ? "group" : "invite" });
  res.json({ own: false, friendName: sender.name, recipe: result ? serializeRecipe(result) : null });
});

// GET /api/friends?recipeId= - your friends, newest first: { id, name, since, received } (how
// many recipes they sent you). With recipeId (one of yours), each also says when they got that
// recipe from you (sentAt, or null).
friendsRouter.get("/", async (req, res) => {
  const me = req.userId;
  const rows = await prisma.friendship.findMany({ where: { OR: [{ userAId: me }, { userBId: me }] }, orderBy: { createdAt: "desc" } });
  const ids = rows.map((r) => (r.userAId === me ? r.userBId : r.userAId));
  const users = await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, nickname: true } });
  const byId = new Map(users.map((u) => [u.id, u]));
  const received = await prisma.recipe.groupBy({ by: ["sharedById"], where: { userId: me, sharedById: { in: ids } }, _count: { _all: true } });
  const receivedBy = new Map(received.map((r) => [r.sharedById, r._count._all]));
  const recipeId = typeof req.query.recipeId === "string" ? req.query.recipeId : null;
  const sentTo = new Map();
  if (recipeId && (await ownRecipe(me, recipeId))) {
    const copies = await prisma.recipe.findMany({ where: { sharedSourceId: recipeId, userId: { in: ids } }, select: { userId: true, sharedAt: true } });
    for (const c of copies) sentTo.set(c.userId, c.sharedAt);
  }
  res.json(
    rows
      .map((r) => {
        const id = r.userAId === me ? r.userBId : r.userAId;
        if (!byId.has(id)) return null;
        return { id, name: friendName(byId.get(id)), since: r.createdAt, received: receivedBy.get(id) || 0, sentAt: sentTo.get(id) ?? null };
      })
      .filter(Boolean),
  );
});

// GET /api/friends/page - the Friends page (lib/friendsPage.js): { showCooking, cooksThisMonth,
// lately, cookedMine, notCookedYet, friends }. The groups come from GET /api/groups.
friendsRouter.get("/page", async (req, res) => {
  const me = await prisma.user.findUnique({ where: { id: req.userId }, select: { showCooking: true } });
  const page = buildFriendsPage(await cookingFacts(req.userId));
  res.json({ showCooking: me?.showCooking ?? null, ...page });
});

// GET /api/friends/:id - one friend's screen (lib/friendsPage.js buildFriendDetail). 404 when
// they are not your friend.
friendsRouter.get("/:id", async (req, res) => {
  const friendId = String(req.params.id);
  if (!(await areFriends(req.userId, friendId))) return res.status(404).json(fail(req, "share.notFriends"));
  const mine = await prisma.groupMember.findMany({ where: { userId: req.userId, status: "member" }, select: { groupId: true } });
  const both = await prisma.groupMember.findMany({
    where: { userId: friendId, status: "member", groupId: { in: mine.map((m) => m.groupId) } },
    include: { group: { select: { id: true, name: true, colour: true } } },
  });
  const detail = buildFriendDetail(await cookingFacts(req.userId), friendId, both.map((b) => b.group));
  if (!detail) return res.status(404).json(fail(req, "share.notFriends"));
  res.json(detail);
});

// DELETE /api/friends/:id - no longer friends (either of you can). Recipes already shared stay.
friendsRouter.delete("/:id", async (req, res) => {
  const pair = pairOf(req.userId, String(req.params.id));
  await prisma.friendship.deleteMany({ where: pair });
  res.status(204).end();
});

// POST /api/friends/:id/send { recipeId } - a copy of one of your recipes, straight into a
// friend's From friends. Only to a friend (403 otherwise). Sending one they already have does
// not copy it again (and tells them nothing): 200 { sentAt, already: true }. The friend's phone gets
// an alert when they turned that on; the answer never waits for it.
friendsRouter.post("/:id/send", async (req, res) => {
  const friendId = String(req.params.id);
  if (!(await areFriends(req.userId, friendId))) return res.status(403).json(fail(req, "share.notFriends"));
  const source = await ownRecipe(req.userId, req.body?.recipeId);
  if (!source) return res.status(404).json(fail(req, "notFound.recipe"));
  const had = await prisma.recipe.findFirst({ where: { userId: friendId, sharedSourceId: source.id }, select: { sharedAt: true } });
  if (had) return res.json({ sentAt: had.sharedAt, already: true });
  const me = await prisma.user.findUnique({ where: { id: req.userId }, select: { id: true, name: true, nickname: true } });
  const copy = await prisma.$transaction((tx) => copyRecipeTo(tx, source, friendId, { id: me.id, name: friendName(me) }));
  recordUsage(req.userId, "recipe_sent_to_friend");
  tellFriendRecipe(copy, friendName(me)).catch((err) => console.error("Couldn't tell a friend about a recipe:", err.message));
  res.status(201).json({ sentAt: copy.sharedAt, already: false });
});
