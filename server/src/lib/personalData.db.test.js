import express from "express";
import cookieParser from "cookie-parser";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "./prisma.js";
import { requireAuth } from "./auth.js";
import { requireAdmin } from "./admin.js";
import { readZip } from "./zip.js";
import { authRouter } from "../routes/auth.js";
import { adminRouter } from "../routes/admin.js";

// Law 25's two admin buttons against the real database, mounted as in
// server/src/index.js. Skipped when no database is reachable.
let dbUp = true;
try {
  await prisma.$queryRaw`SELECT 1`;
} catch {
  dbUp = false;
}

describe.skipIf(!dbUp)("/api/admin/members/:id report and delete", () => {
  const stamp = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const adminEmail = `law25-admin-${stamp}@example.com`;
  const memberEmail = `law25-member-${stamp}@example.com`;
  let server;
  let base;
  let savedAdminEmails;
  let adminCookie;
  let memberCookie;
  let adminId;
  let memberId;
  const since = new Date();

  async function call(path, { cookie, method = "GET", body } = {}) {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const type = res.headers.get("content-type") || "";
    const data = type.includes("json") ? await res.json() : Buffer.from(await res.arrayBuffer());
    return { status: res.status, headers: res.headers, data, cookie: res.headers.get("set-cookie")?.split(";")[0] };
  }

  beforeAll(async () => {
    savedAdminEmails = process.env.ADMIN_EMAILS;
    const app = express();
    app.use(cookieParser());
    app.use(express.json());
    app.use("/api/auth", authRouter);
    app.use("/api/admin", requireAuth, requireAdmin, adminRouter);
    await new Promise((resolve) => {
      server = app.listen(0, resolve);
    });
    base = `http://127.0.0.1:${server.address().port}`;
    process.env.ADMIN_EMAILS = "";
    adminCookie = (await call("/api/auth/signup", { method: "POST", body: { email: adminEmail, password: "longenough1" } })).cookie;
    memberCookie = (await call("/api/auth/signup", { method: "POST", body: { email: memberEmail, password: "longenough1", name: "Sam" } })).cookie;
    process.env.ADMIN_EMAILS = adminEmail;
    adminId = (await prisma.user.findUnique({ where: { email: adminEmail } })).id;
    memberId = (await prisma.user.findUnique({ where: { email: memberEmail } })).id;
    await prisma.user.update({ where: { id: memberId }, data: { locale: "fr" } });
    await prisma.recipe.create({
      data: { userId: memberId, title: "Pâté chinois", instructions: "Bake.", ingredients: { create: [{ name: "boeuf haché", quantity: 1, unit: "lb" }] } },
    });
    await prisma.recipeImage.create({ data: { userId: memberId, mimeType: "image/png", data: Buffer.from([137, 80, 78, 71]) } });
    await prisma.feedback.create({
      data: { userId: memberId, kind: "idea", message: "More soups", page: "home", locale: "fr", device: "phone", screen: "390x844", browser: "Safari", appVersion: "abc" },
    });
  });

  afterAll(async () => {
    process.env.ADMIN_EMAILS = savedAdminEmails ?? "";
    if (savedAdminEmails === undefined) delete process.env.ADMIN_EMAILS;
    await prisma.user.deleteMany({ where: { id: { in: [adminId, memberId].filter(Boolean) } } });
    await prisma.privacyRequest.deleteMany({ where: { createdAt: { gte: since } } });
    await new Promise((resolve) => server.close(resolve));
    await prisma.$disconnect();
  });

  it("is for admins only", async () => {
    expect((await call(`/api/admin/members/${adminId}/summary`, { cookie: memberCookie })).status).toBe(403);
    expect((await call(`/api/admin/members/${adminId}/report`, { cookie: memberCookie })).status).toBe(403);
    expect((await call(`/api/admin/members/${adminId}`, { cookie: memberCookie, method: "DELETE", body: { email: adminEmail } })).status).toBe(403);
  });

  it("counts what the account holds", async () => {
    const res = await call(`/api/admin/members/${memberId}/summary`, { cookie: adminCookie });
    expect(res.status).toBe(200);
    expect(res.data).toMatchObject({ email: memberEmail, self: false, counts: { recipeImages: 1, feedback: 1 } });
    expect(res.data.counts.recipes).toBeGreaterThan(0);
    expect(res.data.counts.sessions).toBeGreaterThan(0);
    expect((await call(`/api/admin/members/nope/summary`, { cookie: adminCookie })).status).toBe(404);
  });

  it("downloads their info as a zip, without the password or sign-in keys", async () => {
    const res = await call(`/api/admin/members/${memberId}/report`, { cookie: adminCookie });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/zip");
    expect(res.headers.get("content-disposition")).toMatch(/cookbook-law25-member-.*\.zip/);
    const files = readZip(res.data);
    const html = files["report.html"].toString("utf8");
    expect(html).toContain('<html lang="fr">');
    expect(html).toContain("Pâté chinois");
    expect(html).toContain("More soups");
    const json = JSON.parse(files["data.json"].toString("utf8"));
    expect(json.account.email).toBe(memberEmail);
    expect(json.recipes.find((r) => r.title === "Pâté chinois").ingredients[0].name).toBe("boeuf haché");
    const all = files["data.json"].toString("utf8") + html;
    expect(all).not.toContain("passwordHash");
    const session = await prisma.session.findFirst({ where: { userId: memberId } });
    expect(all).not.toContain(session.id);
    expect(Object.keys(files).some((n) => n.startsWith("photos/") && n.endsWith(".png"))).toBe(true);
    expect(await prisma.privacyRequest.count({ where: { kind: "report", createdAt: { gte: since } } })).toBe(1);
  });

  it("deletes only with the email typed, never the admin's own account, and takes everything", async () => {
    expect((await call(`/api/admin/members/${adminId}`, { cookie: adminCookie, method: "DELETE", body: { email: adminEmail } })).status).toBe(400);
    expect((await call(`/api/admin/members/${memberId}`, { cookie: adminCookie, method: "DELETE", body: { email: "someone@else.com" } })).status).toBe(400);
    expect(await prisma.user.count({ where: { id: memberId } })).toBe(1);

    const res = await call(`/api/admin/members/${memberId}`, { cookie: adminCookie, method: "DELETE", body: { email: ` ${memberEmail.toUpperCase()} ` } });
    expect(res.status).toBe(200);
    expect(await prisma.user.count({ where: { id: memberId } })).toBe(0);
    expect(await prisma.recipe.count({ where: { userId: memberId } })).toBe(0);
    expect(await prisma.recipeImage.count({ where: { userId: memberId } })).toBe(0);
    expect(await prisma.feedback.count({ where: { userId: memberId } })).toBe(0);
    expect(await prisma.session.count({ where: { userId: memberId } })).toBe(0);
    // Signed out: their cookie no longer works.
    expect((await call("/api/auth/me", { cookie: memberCookie })).status).toBe(401);
    const log = await prisma.privacyRequest.findMany({ where: { kind: "delete", createdAt: { gte: since } } });
    expect(log).toHaveLength(1);
    expect(Object.keys(log[0]).sort()).toEqual(["createdAt", "id", "kind"]);
    expect((await call(`/api/admin/members/${memberId}`, { cookie: adminCookie, method: "DELETE", body: { email: memberEmail } })).status).toBe(404);
  });
});
