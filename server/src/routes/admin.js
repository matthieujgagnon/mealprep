import { Router } from "express";
import { flippStatus } from "../lib/flippAlerts.js";
import { resumeFlipp } from "../lib/flippPause.js";
import { prisma } from "../lib/prisma.js";
import { memberRows, normalizeEmail } from "../lib/admin.js";
import { makeAdminResetLink } from "../lib/resetLink.js";
import { collectPersonalData, deleteAccount, personalCounts, personalReport } from "../lib/personalData.js";
import { fail } from "../lib/i18n.js";
import { adminIngredientNamesRouter } from "./adminIngredientNames.js";
import { currentDeals, forgetAllDeals } from "./deals.js";
import { flyerScope } from "../lib/sharedFlyers.js";
import { PRODUCT_GROUPS } from "../lib/productGroups.js";
import { AISLES } from "../lib/dealAisle.js";
import { cleanLabelFix, cleanParts, toSortList } from "../lib/toSort.js";
import {
  FEEDBACK_LIST_LIMIT,
  FEEDBACK_MAX_IDS,
  FEEDBACK_ORDER,
  cleanFeedbackListQuery,
  feedbackCounts,
  feedbackCursor,
  feedbackListWhere,
  feedbackRow,
  trailRecipeIds,
} from "../lib/feedback.js";
import { personTimeline, statsSummary } from "../lib/usage.js";
import {
  DEFAULT_AI_DAILY_LIMIT,
  MAX_AI_DAILY_LIMIT,
  aiDay,
  aiUsageRows,
  cleanAiLimit,
  getAiLimit,
  setAiLimit,
} from "../lib/aiLimit.js";

// Admin only. index.js mounts this router behind requireAuth and requireAdmin,
// so every route here (and any added later) refuses non-admins with 403
// before it runs.
export const adminRouter = Router();

// POST, PUT and DELETE /api/admin/ingredient-names: Matt's changes to the ingredient names table.
adminRouter.use("/ingredient-names", adminIngredientNamesRouter);

// GET /api/admin/members - every account's id, email, signup date and last
// active (see memberRows in lib/admin.js). No other personal data.
adminRouter.get("/members", async (req, res) => {
  const users = await prisma.user.findMany({
    select: {
      id: true,
      email: true,
      createdAt: true,
      lastActiveAt: true,
      sessions: { select: { createdAt: true }, orderBy: { createdAt: "desc" }, take: 1 },
    },
  });
  res.json({ members: memberRows(users) });
});

// POST /api/admin/members/:id/reset-link - a one-time link for that account to
// choose a new password: it works once, expires in an hour and replaces any
// link the account hadn't used yet (lib/resetLink.js). It is the same reset page
// and rules as the emailed link, for when email can't be sent. The link is in the
// answer only; it is not stored anywhere an admin can read it back, and the log
// says who it was made for, never the link.
adminRouter.post("/members/:id/reset-link", async (req, res) => {
  const member = await prisma.user.findUnique({ where: { id: req.params.id }, select: { id: true, email: true } });
  if (!member) return res.status(404).json(fail(req, "notFound.member"));
  const { url, expiresAt } = await makeAdminResetLink(member.id, { req });
  console.log(`Admin ${req.userId} made a reset link for ${member.email}.`);
  res.status(201).json({ url, expiresAt });
});

// Law 25 (lib/personalData.js). GET /api/admin/members/:id/summary - what the
// delete check lists: the email and how many rows of each kind the account holds.
adminRouter.get("/members/:id/summary", async (req, res) => {
  const data = await collectPersonalData(req.params.id);
  if (!data) return res.status(404).json(fail(req, "notFound.member"));
  res.json({ id: req.params.id, email: data.account.email, self: req.params.id === req.userId, counts: personalCounts(data) });
});

// GET /api/admin/members/:id/report - "Download their info": a .zip with
// report.html (in their language), data.json and the files they uploaded.
// Nothing is emailed: the admin attaches it to their answer. One line goes in
// PrivacyRequest (the kind and the date, never who); the log says nothing about who either.
adminRouter.get("/members/:id/report", async (req, res) => {
  const report = await personalReport(req.params.id);
  if (!report) return res.status(404).json(fail(req, "notFound.member"));
  await prisma.privacyRequest.create({ data: { kind: "report" } });
  console.log(`Admin ${req.userId} downloaded an account's information (Law 25).`);
  res.set("Content-Type", "application/zip");
  res.set("Content-Disposition", `attachment; filename="${report.fileName}"`);
  res.set("Cache-Control", "no-store");
  res.send(report.zip);
});

// DELETE /api/admin/members/:id { email } - "Delete account…": the account and
// everything it holds, at once and for good (no Undo). The body must repeat the
// account's email, and an admin can't delete their own account here.
adminRouter.delete("/members/:id", async (req, res) => {
  if (req.params.id === req.userId) return res.status(400).json(fail(req, "deleteSelf"));
  const member = await prisma.user.findUnique({ where: { id: req.params.id }, select: { email: true } });
  if (!member) return res.status(404).json(fail(req, "notFound.member"));
  if (normalizeEmail(req.body?.email) !== normalizeEmail(member.email)) return res.status(400).json(fail(req, "deleteEmailMismatch"));
  if (!(await deleteAccount(req.params.id))) return res.status(404).json(fail(req, "notFound.member"));
  console.log(`Admin ${req.userId} deleted an account on request (Law 25).`);
  res.json({ deleted: true });
});

// GET /api/admin/stats?admins=1 - the Stats page: totals, the first-steps
// funnel, the most-opened pages and one row per account (statsSummary in
// lib/usage.js). Admin accounts are left out unless admins=1.
adminRouter.get("/stats", async (req, res) => {
  res.json(await statsSummary({ includeAdmins: req.query.admins === "1" }));
});

// GET /api/admin/stats/:userId/timeline - that account's journey: when it
// signed up, whether it shares its usage, and its last 300 usage events.
adminRouter.get("/stats/:userId/timeline", async (req, res) => {
  const user = await prisma.user.findUnique({ where: { id: req.params.userId }, select: { id: true, createdAt: true, shareUsage: true } });
  if (!user) return res.status(404).json(fail(req, "notFound.member"));
  res.json({ signedUpAt: user.createdAt, sharesUsage: user.shareUsage, events: await personTimeline(user.id) });
});

// GET /api/admin/ai-usage - the daily limit and what each account has used of
// it today (the Quebec calendar day, see lib/aiLimit.js): email and count.
adminRouter.get("/ai-usage", async (req, res) => {
  const day = aiDay();
  const [limit, users, usage] = await Promise.all([
    getAiLimit(),
    prisma.user.findMany({ select: { id: true, email: true } }),
    prisma.aiUsage.findMany({ where: { day }, select: { userId: true, count: true } }),
  ]);
  res.json({ day, limit, defaultLimit: DEFAULT_AI_DAILY_LIMIT, maxLimit: MAX_AI_DAILY_LIMIT, members: aiUsageRows(users, usage) });
});

// PUT /api/admin/ai-limit { limit } - the most Gemini-backed actions (flyer
// and receipt reading) one account can do in a day. 0 pauses them for all.
adminRouter.put("/ai-limit", async (req, res) => {
  const limit = cleanAiLimit(req.body?.limit);
  if (limit === null) return res.status(400).json(fail(req, "aiLimitBad"));
  await setAiLimit(limit);
  res.json({ limit });
});

// GET /api/admin/flipp - the Flipp tracker: requests per flyer week (last 8),
// the latest imports and store-picker lists, the pause if Flipp refused us,
// and the warning signs (lib/flippLog.js, flippPause.js, flippAlerts.js).
adminRouter.get("/flipp", async (req, res) => {
  res.json(await flippStatus());
});

// POST /api/admin/flipp/resume - lift the pause before next Thursday.
adminRouter.post("/flipp/resume", async (req, res) => {
  await resumeFlipp();
  res.json(await flippStatus());
});

// GET /api/admin/feedback?box=inbox|archive&before=<cursor> - what testers sent,
// newest first, one page of FEEDBACK_LIST_LIMIT, with who sent it and the details
// the app attached. `box` is the inbox (the default) or the archive; `before` is the
// `nextCursor` of the page before, for the next, older one (null when there is no
// more). `counts` is over everything: { inbox, archive, notDone } (lib/feedback.js).
adminRouter.get("/feedback", async (req, res) => {
  const query = cleanFeedbackListQuery(req.query);
  if (query.error) return res.status(400).json(fail(req, query.error, query.vars));
  const [rows, counts] = await Promise.all([
    prisma.feedback.findMany({
      where: feedbackListWhere(query.box, query.cursor),
      orderBy: FEEDBACK_ORDER,
      take: FEEDBACK_LIST_LIMIT + 1, // one extra, only to know whether there is an older page
      include: { user: { select: { email: true } }, screenshot: { select: { feedbackId: true } } },
    }),
    feedbackCounts(),
  ]);
  const page = rows.slice(0, FEEDBACK_LIST_LIMIT);
  // The titles of the recipes the trails name (by id), for the inbox only; each
  // only from the account that sent that feedback.
  const wanted = page.flatMap((row) => trailRecipeIds(row.trail).map((id) => ({ id, userId: row.userId })));
  const recipes = wanted.length ? await prisma.recipe.findMany({ where: { OR: wanted }, select: { id: true, title: true } }) : [];
  res.json({
    items: page.map(feedbackRow),
    recipeTitles: Object.fromEntries(recipes.map((recipe) => [recipe.id, recipe.title])),
    nextCursor: rows.length > page.length ? feedbackCursor(page[page.length - 1]) : null,
    counts,
  });
});

// GET /api/admin/feedback/:id/screenshot - the screenshot a person added to a feedback
// (a JPEG), for the inbox's thumbnail and the big view; 404 when there is none.
adminRouter.get("/feedback/:id/screenshot", async (req, res) => {
  const shot = await prisma.feedbackScreenshot.findUnique({ where: { feedbackId: String(req.params.id) } });
  if (!shot) return res.sendStatus(404);
  res.set("Cache-Control", "private, max-age=3600");
  res.type(shot.type).send(Buffer.from(shot.body));
});

// POST /api/admin/feedback/archive-done - moves every done feedback in the inbox to
// the archive at once (the ones not done stay). Answers with the ids it moved, so
// its Undo can put back exactly those and nothing archived before.
adminRouter.post("/feedback/archive-done", async (req, res) => {
  const now = new Date();
  await prisma.feedback.updateMany({ where: { archivedAt: null, doneAt: { not: null } }, data: { archivedAt: now } });
  const moved = await prisma.feedback.findMany({ where: { archivedAt: now }, select: { id: true } });
  res.json({ ids: moved.map((row) => row.id), counts: await feedbackCounts() });
});

// POST /api/admin/feedback/unarchive { ids } - puts those feedbacks back in the inbox
// (the Undo of "Archive all done"). Ids that are not archived are left as they are.
adminRouter.post("/feedback/unarchive", async (req, res) => {
  const ids = req.body?.ids;
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > FEEDBACK_MAX_IDS || ids.some((id) => typeof id !== "string")) {
    return res.status(400).json(fail(req, "required", { fields: "ids" }));
  }
  const { count } = await prisma.feedback.updateMany({ where: { id: { in: ids }, archivedAt: { not: null } }, data: { archivedAt: null } });
  res.json({ moved: count, counts: await feedbackCounts() });
});

// PATCH /api/admin/feedback/:id { done?, archived? } - Matt's Done tick (and un-tick)
// and his Archive (and Back to inbox). They are separate: archiving doesn't tick Done,
// and a done one stays done in the archive. These two are the only things about a
// feedback that can change; the words and details stay as they were sent, and
// archiving never deletes anything.
adminRouter.patch("/feedback/:id", async (req, res) => {
  const { done, archived } = req.body && typeof req.body === "object" ? req.body : {};
  const wrong = (value) => value !== undefined && typeof value !== "boolean";
  if ((done === undefined && archived === undefined) || wrong(done) || wrong(archived)) {
    return res.status(400).json(fail(req, "required", { fields: "done, archived" }));
  }
  const found = await prisma.feedback.findUnique({ where: { id: req.params.id } });
  if (!found) return res.status(404).json(fail(req, "notFound.feedback"));
  const data = {};
  if (done !== undefined) data.doneAt = done ? found.doneAt ?? new Date() : null;
  if (archived !== undefined) data.archivedAt = archived ? found.archivedAt ?? new Date() : null;
  const row = await prisma.feedback.update({ where: { id: found.id }, data, include: { user: { select: { email: true } } } });
  res.json({ item: feedbackRow(row), counts: await feedbackCounts() });
});

// GET /api/admin/to-sort - this week's flyer lines the rules can't read as
// one product (lib/toSort.js), the person's stores first, and the kinds a
// line can be sorted into.
adminRouter.get("/to-sort", async (req, res) => {
  const [deals, answered, scope] = await Promise.all([
    currentDeals(req.userId),
    prisma.productMatch.findMany({ where: { sortedAt: { not: null } }, select: { name: true } }),
    flyerScope(req.userId),
  ]);
  // The names as printed: the tidy title moves sizes to the end, and a
  // choice tile is split where each product's size was printed.
  const own = deals.filter((d) => !d.partOf);
  const printed = new Map(
    (await prisma.flyerDeal.findMany({ where: { id: { in: own.map((d) => d.id) } }, select: { id: true, item: true } })).map((r) => [r.id, r.item]),
  );
  const items = toSortList(
    own.map((d) => ({ ...d, item: printed.get(d.id) ?? d.item })),
    new Set(answered.map((a) => a.name)),
    scope.stores,
  );
  res.json({
    items,
    // Kind ids; the page names them (flyers.groupName.<id>, aisles.<id>).
    groups: [...new Set(PRODUCT_GROUPS.map((g) => g.id))],
    aisles: AISLES.map((a) => a.id),
  });
});

// POST /api/admin/to-sort { key, groupId?, label?, parts? } - Matt's answer
// for one line: "Yes, right" sends only the key; a fix sends what he
// changed. Kept for every account; the line never comes back to sort.
adminRouter.post("/to-sort", async (req, res) => {
  const key = typeof req.body?.key === "string" ? req.body.key.slice(0, 300) : "";
  if (!key) return res.status(400).json({ error: "Missing key" });
  const label = cleanLabelFix(req.body.label);
  const parts = cleanParts(req.body.parts);
  const known = new Set([...PRODUCT_GROUPS.map((g) => g.id), ...AISLES.map((a) => a.id)]);
  const groupId = typeof req.body.groupId === "string" && known.has(req.body.groupId) ? req.body.groupId : null;
  const existing = await prisma.productMatch.findUnique({ where: { name: key } });
  const data = {
    sortedAt: new Date(),
    label: label ?? undefined,
    parts: parts ?? undefined,
    ...(groupId ? { groupId, source: "admin" } : {}),
  };
  if (existing) await prisma.productMatch.update({ where: { name: key }, data });
  else await prisma.productMatch.create({ data: { name: key, groupId: groupId || (known.has(req.body.currentGroupId) ? req.body.currentGroupId : "other"), source: groupId ? "admin" : "rule", ...data } });
  forgetAllDeals();
  res.json({ ok: true });
});
