import express from "express";
import cookieParser from "cookie-parser";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "./prisma.js";
import { hashPassword, requireAuth } from "./auth.js";
import { requireAdmin } from "./admin.js";
import { cleanOldUsage, recordApiActions, KEEP_DAYS } from "./usage.js";
import { authRouter } from "../routes/auth.js";
import { adminRouter } from "../routes/admin.js";
import { usageRouter } from "../routes/usage.js";
import { feedbackRouter } from "../routes/feedback.js";

// Open signup and usage events against the real database, mounted as in
// server/src/index.js. Skipped when no database is reachable.
let dbUp = true;
try {
  await prisma.$queryRaw`SELECT 1`;
} catch {
  dbUp = false;
}

describe.skipIf(!dbUp)("open signup and usage events", () => {
  const stamp = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const adminEmail = `usage-admin-${stamp}@example.com`;
  let server;
  let base;
  let savedAdminEmails;
  const created = [];

  async function call(path, { cookie, method = "GET", body } = {}) {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, cookie: res.headers.get("set-cookie")?.split(";")[0], data: await res.json().catch(() => null) };
  }

  async function signUp(email, extra = {}) {
    const res = await call("/api/auth/signup", { method: "POST", body: { email, password: "longenough1", ...extra } });
    expect(res.status).toBe(201);
    created.push(res.data.id);
    return res;
  }

  const events = (userId, where = {}) => prisma.usageEvent.findMany({ where: { userId, ...where }, orderBy: { createdAt: "asc" } });
  const settle = () => new Promise((resolve) => setTimeout(resolve, 150)); // recording never holds up an answer

  beforeAll(async () => {
    savedAdminEmails = process.env.ADMIN_EMAILS;
    const app = express();
    app.use(cookieParser());
    app.use(express.json());
    app.use("/api", recordApiActions);
    app.use("/api/auth", authRouter);
    app.use("/api/usage", requireAuth, usageRouter);
    app.use("/api/feedback", requireAuth, feedbackRouter);
    app.use("/api/admin", requireAuth, requireAdmin, adminRouter);
    await new Promise((resolve) => {
      server = app.listen(0, resolve);
    });
    base = `http://127.0.0.1:${server.address().port}`;
  });

  afterAll(async () => {
    process.env.ADMIN_EMAILS = savedAdminEmails ?? "";
    if (savedAdminEmails === undefined) delete process.env.ADMIN_EMAILS;
    await prisma.user.deleteMany({ where: { id: { in: created } } });
    await new Promise((resolve) => server.close(resolve));
    await prisma.$disconnect();
  });

  it("signs anyone up with no code, sharing off unless the box was ticked", async () => {
    const quiet = await signUp(`quiet-${stamp}@example.com`);
    expect(quiet.data.shareUsage).toBe(false);
    await call("/api/usage", { method: "POST", cookie: quiet.cookie, body: { events: [{ name: "screen_view", detail: "home" }] } });
    await settle();
    expect(await events(quiet.data.id)).toEqual([]);

    const sharer = await signUp(`sharer-${stamp}@example.com`, { shareUsage: true });
    expect(sharer.data.shareUsage).toBe(true);
    await settle();
    expect((await events(sharer.data.id)).map((e) => e.name)).toEqual(["signup"]);
  });

  it("keeps only known names, known screens and numbers from the browser", async () => {
    const res = await signUp(`browser-${stamp}@example.com`, { shareUsage: true });
    const answer = await call("/api/usage", {
      method: "POST",
      cookie: res.cookie,
      body: {
        events: [
          { name: "screen_view", detail: "planner", props: { width: 390, words: "what I typed" } },
          { name: "screen_view", detail: "my secret note" },
          { name: "login" },
          { name: "made_up" },
        ],
      },
    });
    expect(answer.status).toBe(204);
    const saved = await events(res.data.id, { name: "screen_view" });
    expect(saved.map((e) => [e.detail, e.props])).toEqual([
      ["planner", { width: 390 }],
      [null, null],
    ]);
    expect(await events(res.data.id, { name: { in: ["login", "made_up"] } })).toEqual([]);
  });

  it("records a change saved through the API with its route, and the switch in the account menu", async () => {
    const res = await signUp(`api-${stamp}@example.com`);
    const on = await call("/api/auth/me", { method: "PATCH", cookie: res.cookie, body: { shareUsage: true } });
    expect(on.data.shareUsage).toBe(true);
    await call("/api/feedback", { method: "POST", cookie: res.cookie, body: { message: "hello", kind: "idea", page: "home" } });
    // What the app does on its own (the aisle lookup, the daily tidy-up) is not the person's.
    await call("/api/deals/aisles", { method: "POST", cookie: res.cookie, body: { names: ["milk"] } });
    await call("/api/pantry-inventory/leftovers/settle", { method: "POST", cookie: res.cookie, body: { today: "2026-11-29" } });
    await settle();
    const api = await events(res.data.id, { name: "api" });
    expect(api.map((e) => e.detail)).toContain("POST /api/feedback");
    expect(api.map((e) => e.detail)).not.toContain("POST /api/deals/aisles");
    expect(api.map((e) => e.detail)).not.toContain("POST /api/pantry-inventory/leftovers/settle");
    expect(JSON.stringify(api)).not.toContain("hello");

    await call("/api/auth/me", { method: "PATCH", cookie: res.cookie, body: { shareUsage: false } });
    await call("/api/feedback", { method: "POST", cookie: res.cookie, body: { message: "again", kind: "idea", page: "home" } });
    await settle();
    expect((await events(res.data.id, { name: "api" })).length).toBe(api.length);
  });

  it("deletes events older than the keeping time", async () => {
    const res = await signUp(`old-${stamp}@example.com`, { shareUsage: true });
    const old = new Date(Date.now() - (KEEP_DAYS + 1) * 24 * 60 * 60 * 1000);
    await prisma.usageEvent.create({ data: { userId: res.data.id, name: "screen_view", detail: "home", createdAt: old } });
    await cleanOldUsage();
    expect(await events(res.data.id, { createdAt: { lt: new Date(Date.now() - KEEP_DAYS * 24 * 60 * 60 * 1000) } })).toEqual([]);
  });

  it("shows the Stats page to an admin only, with each person's counts and a funnel that adds up", async () => {
    const member = await signUp(`member-${stamp}@example.com`, { shareUsage: true });
    expect((await call("/api/admin/stats", { cookie: member.cookie })).status).toBe(403);
    expect((await call(`/api/admin/stats/${member.data.id}/timeline`, { cookie: member.cookie })).status).toBe(403);

    // An admin email can't sign up, so the admin is made straight in the database.
    const admin = await prisma.user.create({ data: { email: adminEmail, passwordHash: await hashPassword("longenough1") } });
    created.push(admin.id);
    process.env.ADMIN_EMAILS = adminEmail;
    const login = await call("/api/auth/login", { method: "POST", body: { email: adminEmail, password: "longenough1" } });
    const stats = await call("/api/admin/stats", { cookie: login.cookie });
    expect(stats.status).toBe(200);
    expect(stats.data.people.some((p) => p.email === adminEmail)).toBe(false);
    const row = stats.data.people.find((p) => p.email === `member-${stamp}@example.com`);
    expect(row).toMatchObject({ sharesUsage: true, recipesSaved: 0, mealsPlanned: 0 });
    expect(row.activeDays).toHaveLength(14);
    expect(stats.data.funnel.map((s) => s.key)).toEqual(["signedUp", "imported", "planned", "cooked", "grocery"]);
    expect(stats.data.funnel[0].count).toBe(stats.data.totals.users);
    for (let i = 1; i < stats.data.funnel.length; i++) expect(stats.data.funnel[i].count).toBeLessThanOrEqual(stats.data.funnel[0].count);

    expect(Array.isArray(stats.data.insights)).toBe(true);
    expect(stats.data.insights.length).toBeGreaterThan(0);
    expect(stats.data.insights.every((i) => i.key && [1, 2, 3].includes(i.level))).toBe(true);

    const withAdmins = await call("/api/admin/stats?admins=1", { cookie: login.cookie });
    expect(withAdmins.data.people.some((p) => p.email === adminEmail)).toBe(true);

    const timeline = await call(`/api/admin/stats/${member.data.id}/timeline`, { cookie: login.cookie });
    expect(timeline.data.events.map((e) => e.name)).toContain("signup");
    expect(timeline.data.sharesUsage).toBe(true);
    expect(new Date(timeline.data.signedUpAt).getTime()).toBeGreaterThan(0);
  });
});
