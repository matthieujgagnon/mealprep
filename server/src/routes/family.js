import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { fail } from "../lib/i18n.js";
import { mondayKey } from "../lib/plannedDates.js";
import { KID_IDEAS_PER_WEEK, MEMBER_COLOURS, NAME_MAX, ROLES, clampPicks, cleanDiets, ideasLeft } from "../../../client/src/lib/family.js";

// Family vote, step 1 (rules: client/src/lib/family.js; design: the "Cookbook | Family Meal Voting"
// canvas). Mounted at /api/family behind requireAuth and, for now, requireAdmin (not shown to
// testers yet). Everything lives on the signed-in account: its family profiles (the owner's own
// row is made on first open), each week's ballot, ranked votes and who's home. The owner votes
// "as" any of the profiles (a kid has no login; another adult is a profile until step 2 invites
// them by link). Approving a meal for a day only records the family's choice: the vote is kept
// apart from the Planner (Matt, Dec 20 2026), and a parent adds a winner to the Planner themselves
// if they want (the screen's "Add to Planner" opens the app's own slot picker).
export const familyRouter = Router();

const isDay = (d) => Number.isInteger(d) && d >= 0 && d <= 6;

function cleanName(value) {
  return typeof value === "string" ? value.trim().slice(0, NAME_MAX) : "";
}

// The owner's family, oldest first, made with the owner's own row on first open.
async function membersOf(userId) {
  const rows = await prisma.familyMember.findMany({ where: { ownerId: userId }, orderBy: [{ position: "asc" }, { createdAt: "asc" }] });
  if (rows.some((m) => m.isSelf)) return rows;
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { name: true, nickname: true, email: true } });
  const name = cleanName(user?.nickname || user?.name?.split(/\s+/)[0] || user?.email?.split("@")[0] || "Moi") || "Moi";
  const self = await prisma.familyMember.create({ data: { ownerId: userId, isSelf: true, name, role: "parent", colour: MEMBER_COLOURS[0], position: 0 } });
  return [self, ...rows];
}

async function weekOf(userId, weekStart) {
  return prisma.familyWeek.upsert({
    where: { ownerId_weekStart: { ownerId: userId, weekStart } },
    update: {},
    create: { ownerId: userId, weekStart },
  });
}

function weekKey(req) {
  return mondayKey(req.query.week ?? req.body?.weekStart);
}

const RECIPE_FIELDS = { id: true, title: true, photoUrl: true, photos: true, tags: true, isExample: true, ingredients: { select: { name: true }, orderBy: { position: "asc" } } };

function serializeRecipe(r) {
  return { ...r, photos: r.photos ? JSON.parse(r.photos) : [], tags: r.tags ? JSON.parse(r.tags) : [] };
}

// GET /api/family?week=YYYY-MM-DD - the whole screen for a week:
// { weekStart, picksEach, members, nominations: [{ id, recipe, parentsPick, addedById, vetoed,
//   approvedDay }], votes: [{ memberId, nominationId, rank }], away: [{ memberId, dayOfWeek }] }.
async function screen(userId, weekStart) {
  const members = await membersOf(userId);
  const week = await weekOf(userId, weekStart);
  const nominations = await prisma.familyNomination.findMany({
    where: { weekId: week.id },
    orderBy: { createdAt: "asc" },
    include: { recipe: { select: RECIPE_FIELDS } },
  });
  const [votes, away] = await Promise.all([
    prisma.familyVote.findMany({ where: { weekId: week.id }, select: { memberId: true, nominationId: true, rank: true } }),
    prisma.familyAway.findMany({ where: { weekId: week.id }, select: { memberId: true, dayOfWeek: true } }),
  ]);
  return {
    weekStart,
    picksEach: week.picksEach,
    members: members.map(({ ownerId, ...m }) => m),
    nominations: nominations.map(({ weekId, recipeId, ...n }) => ({ ...n, recipe: serializeRecipe(n.recipe) })),
    votes,
    away,
  };
}

familyRouter.get("/", async (req, res) => {
  const weekStart = weekKey(req);
  if (!weekStart) return res.status(400).json(fail(req, "required", { fields: "week" }));
  res.json(await screen(req.userId, weekStart));
});

// POST /api/family/members { name, role, colour?, diets? } - add a person (a kid, the other parent,
// an adult who lives here).
familyRouter.post("/members", async (req, res) => {
  const name = cleanName(req.body.name);
  if (!name) return res.status(400).json(fail(req, "family.nameRequired"));
  const members = await membersOf(req.userId);
  const used = new Set(members.map((m) => m.colour));
  const colour = MEMBER_COLOURS.includes(req.body.colour) ? req.body.colour : MEMBER_COLOURS.find((c) => !used.has(c)) ?? MEMBER_COLOURS[members.length % MEMBER_COLOURS.length];
  const member = await prisma.familyMember.create({
    data: {
      ownerId: req.userId,
      name,
      role: ROLES.includes(req.body.role) ? req.body.role : "kid",
      colour,
      diets: cleanDiets(req.body.diets),
      position: members.length,
    },
  });
  const { ownerId, ...out } = member;
  res.status(201).json(out);
});

async function ownMember(userId, id) {
  return prisma.familyMember.findFirst({ where: { id, ownerId: userId } });
}

// PATCH /api/family/members/:id { name?, role?, colour?, diets? } - the owner stays a parent.
familyRouter.patch("/members/:id", async (req, res) => {
  const member = await ownMember(req.userId, req.params.id);
  if (!member) return res.status(404).json(fail(req, "family.notFound"));
  const data = {};
  if (req.body.name !== undefined) {
    data.name = cleanName(req.body.name);
    if (!data.name) return res.status(400).json(fail(req, "family.nameRequired"));
  }
  if (ROLES.includes(req.body.role) && !member.isSelf) data.role = req.body.role;
  if (MEMBER_COLOURS.includes(req.body.colour)) data.colour = req.body.colour;
  if (req.body.diets !== undefined) data.diets = cleanDiets(req.body.diets);
  const updated = await prisma.familyMember.update({ where: { id: member.id }, data });
  const { ownerId, ...out } = updated;
  res.json(out);
});

// DELETE /api/family/members/:id - their votes and away days go with them.
familyRouter.delete("/members/:id", async (req, res) => {
  const member = await ownMember(req.userId, req.params.id);
  if (!member) return res.status(404).json(fail(req, "family.notFound"));
  if (member.isSelf) return res.status(400).json(fail(req, "family.selfStays"));
  await prisma.familyMember.delete({ where: { id: member.id } });
  res.json({ ok: true });
});

// PATCH /api/family/week { weekStart, picksEach } - 2 to 4. Fewer picks drops the ranks past it.
familyRouter.patch("/week", async (req, res) => {
  const weekStart = weekKey(req);
  if (!weekStart) return res.status(400).json(fail(req, "required", { fields: "weekStart" }));
  const week = await weekOf(req.userId, weekStart);
  const picksEach = clampPicks(req.body.picksEach);
  await prisma.$transaction([
    prisma.familyWeek.update({ where: { id: week.id }, data: { picksEach } }),
    prisma.familyVote.deleteMany({ where: { weekId: week.id, rank: { gt: picksEach } } }),
  ]);
  res.json(await screen(req.userId, weekStart));
});

// POST /api/family/nominations { weekStart, recipeId, parentsPick?, addedById?, suggest? } - put one of
// the owner's recipes on the ballot. Already there: it only becomes a parents' pick if asked.
// With suggest (Kid mode's "Suggest a meal"), it waits for a parent instead ("suggested"), and the
// kid (addedById) must have an idea left this week (KID_IDEAS_PER_WEEK).
familyRouter.post("/nominations", async (req, res) => {
  const weekStart = weekKey(req);
  if (!weekStart) return res.status(400).json(fail(req, "required", { fields: "weekStart" }));
  const recipe = await prisma.recipe.findFirst({ where: { id: String(req.body.recipeId || ""), userId: req.userId, isPlaceholder: false } });
  if (!recipe) return res.status(404).json(fail(req, "family.ownRecipe"));
  const week = await weekOf(req.userId, weekStart);
  const adder = typeof req.body.addedById === "string" ? await ownMember(req.userId, req.body.addedById) : null;
  const suggest = req.body.suggest === true;
  if (suggest) {
    if (!adder) return res.status(404).json(fail(req, "family.notFound"));
    const mine = await prisma.familyNomination.findMany({ where: { weekId: week.id, addedById: adder.id }, select: { addedById: true } });
    if (ideasLeft(adder.id, mine) <= 0) return res.status(400).json(fail(req, "family.ideasUsed", { count: KID_IDEAS_PER_WEEK }));
  }
  const parentsPick = !suggest && req.body.parentsPick === true;
  await prisma.familyNomination.upsert({
    where: { weekId_recipeId: { weekId: week.id, recipeId: recipe.id } },
    update: parentsPick ? { parentsPick: true, status: "ballot" } : {},
    create: { weekId: week.id, recipeId: recipe.id, parentsPick, addedById: adder?.id ?? null, status: suggest ? "suggested" : "ballot" },
  });
  res.status(201).json(await screen(req.userId, weekStart));
});

async function ownNomination(userId, id) {
  return prisma.familyNomination.findFirst({ where: { id, week: { ownerId: userId } }, include: { week: true } });
}

// PATCH /api/family/nominations/:id { vetoed?, parentsPick?, status? } - a veto keeps the meal on
// the ballot, crossed out, and takes back its day. status "ballot" adds a kid's idea to the ballot,
// "declined" is "Not this week" (the idea stays counted, off the ballot).
familyRouter.patch("/nominations/:id", async (req, res) => {
  const n = await ownNomination(req.userId, req.params.id);
  if (!n) return res.status(404).json(fail(req, "family.notFound"));
  const data = {};
  if (typeof req.body.parentsPick === "boolean") data.parentsPick = req.body.parentsPick;
  if (req.body.status === "ballot" || req.body.status === "declined") {
    data.status = req.body.status;
    if (req.body.status === "declined") {
      data.approvedDay = null;
      await prisma.familyVote.deleteMany({ where: { nominationId: n.id } });
    }
  }
  if (typeof req.body.vetoed === "boolean") {
    data.vetoed = req.body.vetoed;
    if (req.body.vetoed) data.approvedDay = null;
  }
  await prisma.familyNomination.update({ where: { id: n.id }, data });
  res.json(await screen(req.userId, n.week.weekStart));
});

// DELETE /api/family/nominations/:id - off the ballot.
familyRouter.delete("/nominations/:id", async (req, res) => {
  const n = await ownNomination(req.userId, req.params.id);
  if (!n) return res.status(404).json(fail(req, "family.notFound"));
  await prisma.familyNomination.delete({ where: { id: n.id } });
  res.json(await screen(req.userId, n.week.weekStart));
});

// PUT /api/family/votes { weekStart, memberId, ranking: [nominationId, ...] } - one person's whole
// ranking, first choice first, at most picksEach; vetoed meals can't be ranked.
familyRouter.put("/votes", async (req, res) => {
  const weekStart = weekKey(req);
  if (!weekStart) return res.status(400).json(fail(req, "required", { fields: "weekStart" }));
  const member = await ownMember(req.userId, String(req.body.memberId || ""));
  if (!member) return res.status(404).json(fail(req, "family.notFound"));
  const week = await weekOf(req.userId, weekStart);
  const ranking = [...new Set(Array.isArray(req.body.ranking) ? req.body.ranking.filter((id) => typeof id === "string") : [])];
  if (ranking.length > week.picksEach) return res.status(400).json(fail(req, "family.tooManyPicks"));
  const ok = await prisma.familyNomination.findMany({ where: { weekId: week.id, id: { in: ranking }, vetoed: false, status: "ballot" }, select: { id: true } });
  const valid = new Set(ok.map((n) => n.id));
  const rows = ranking.filter((id) => valid.has(id)).map((nominationId, i) => ({ weekId: week.id, memberId: member.id, nominationId, rank: i + 1 }));
  await prisma.$transaction([
    prisma.familyVote.deleteMany({ where: { weekId: week.id, memberId: member.id } }),
    prisma.familyVote.createMany({ data: rows }),
  ]);
  res.json(await screen(req.userId, weekStart));
});

// PUT /api/family/away { weekStart, memberId, days: [0-6] } - the suppers this person is out for.
familyRouter.put("/away", async (req, res) => {
  const weekStart = weekKey(req);
  if (!weekStart) return res.status(400).json(fail(req, "required", { fields: "weekStart" }));
  const member = await ownMember(req.userId, String(req.body.memberId || ""));
  if (!member) return res.status(404).json(fail(req, "family.notFound"));
  const week = await weekOf(req.userId, weekStart);
  const days = [...new Set(Array.isArray(req.body.days) ? req.body.days.filter(isDay) : [])];
  await prisma.$transaction([
    prisma.familyAway.deleteMany({ where: { weekId: week.id, memberId: member.id } }),
    prisma.familyAway.createMany({ data: days.map((dayOfWeek) => ({ weekId: week.id, memberId: member.id, dayOfWeek })) }),
  ]);
  res.json(await screen(req.userId, weekStart));
});

// POST /api/family/nominations/:id/approve { dayOfWeek } - the family's choice for that day's
// supper (another day moves it). Nothing goes in the Planner from here.
familyRouter.post("/nominations/:id/approve", async (req, res) => {
  const n = await ownNomination(req.userId, req.params.id);
  if (!n) return res.status(404).json(fail(req, "family.notFound"));
  const day = req.body.dayOfWeek;
  if (!isDay(day)) return res.status(400).json(fail(req, "family.dayInvalid"));
  await prisma.familyNomination.update({ where: { id: n.id }, data: { approvedDay: day, vetoed: false, status: "ballot" } });
  res.json(await screen(req.userId, n.week.weekStart));
});

// DELETE /api/family/nominations/:id/approve - take back its day.
familyRouter.delete("/nominations/:id/approve", async (req, res) => {
  const n = await ownNomination(req.userId, req.params.id);
  if (!n) return res.status(404).json(fail(req, "family.notFound"));
  await prisma.familyNomination.update({ where: { id: n.id }, data: { approvedDay: null } });
  res.json(await screen(req.userId, n.week.weekStart));
});
