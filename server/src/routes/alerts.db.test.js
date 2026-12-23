import { createDecipheriv, createECDH, hkdfSync } from "node:crypto";
import express from "express";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as webpush from "web-push";

const { prisma } = await import("../lib/prisma.js");
const { alertsRouter } = await import("./alerts.js");
const { MAX_DEVICES, pushKey, tellFriendRecipe } = await import("../lib/alerts.js");

// Alerts against the real database: which devices are kept, who is told, and what happens to a device
// that is gone. Nothing is sent: the sender is a stand-in. Skipped when no database is reachable.
let dbUp = true;
try {
  await prisma.$queryRaw`SELECT 1`;
} catch {
  dbUp = false;
}

describe.skipIf(!dbUp)("alerts (database)", () => {
  const stamp = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const phone = createECDH("prime256v1");
  phone.generateKeys();
  const auth = Buffer.alloc(16, 7);
  const device = (n) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${stamp}-${n}`, keys: { p256dh: phone.getPublicKey("base64url"), auth: auth.toString("base64url") } });
  let server;
  let base;
  let sam;
  let julie;
  let copy;

  const call = (user, url, method = "GET", body) =>
    fetch(`${base}${url}`, { method, headers: { "Content-Type": "application/json", "x-test-user": user.id }, body: body && JSON.stringify(body) });
  const endpoints = async (user) => (await prisma.pushDevice.findMany({ where: { userId: user.id } })).map((d) => d.endpoint);

  beforeAll(async () => {
    sam = await prisma.user.create({ data: { email: `al-sam-${stamp}@example.com`, passwordHash: "x", name: "Sam", locale: "en" } });
    julie = await prisma.user.create({ data: { email: `al-julie-${stamp}@example.com`, passwordHash: "x", name: "Julie" } });
    copy = await prisma.recipe.create({ data: { userId: sam.id, title: "Lemon chicken orzo", instructions: "[]" } });
    const app = express();
    app.use(express.json());
    app.use((req, res, next) => {
      req.userId = req.get("x-test-user");
      next();
    });
    app.use("/api/alerts", alertsRouter);
    await new Promise((resolve) => {
      server = app.listen(0, resolve);
    });
    base = `http://127.0.0.1:${server.address().port}`;
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: [sam.id, julie.id] } } });
    await new Promise((resolve) => server.close(resolve));
  });

  it("makes one key and keeps it", async () => {
    const { publicKey } = await (await call(sam, "/api/alerts/key")).json();
    expect(publicKey).toBe((await pushKey()).publicKey);
    expect(await prisma.pushKey.count()).toBe(1);
  });

  it("refuses an address that is not a push service", async () => {
    expect((await call(sam, "/api/alerts/devices", "POST", { ...device(0), endpoint: "https://example.com/x" })).status).toBe(400);
    expect(await endpoints(sam)).toEqual([]);
  });

  it("tells the person's devices, scrambled so only the device can read it", async () => {
    expect((await call(sam, "/api/alerts/devices", "POST", device(1))).status).toBe(204);
    expect((await call(sam, "/api/alerts/devices", "POST", device(1))).status).toBe(204); // the same device again is one row
    let request;
    const result = await tellFriendRecipe(copy, "Matt", async (to, payload, options) => {
      request = webpush.generateRequestDetails(to, payload, options);
    });
    expect(result).toEqual({ sent: 1 });
    expect(request.endpoint).toBe(device(1).endpoint);
    expect(request.body.toString("latin1")).not.toContain("orzo");
    expect(JSON.parse(decrypt(request.body))).toMatchObject({ title: "Matt sent you a recipe", body: "Lemon chicken orzo", url: `/?recipe=${copy.id}` });
  });

  // RFC 8291, the phone's side: what a browser does with the message.
  function decrypt(body) {
    const salt = body.subarray(0, 16);
    const keyLength = body[20];
    const from = body.subarray(21, 21 + keyLength);
    const text = body.subarray(21 + keyLength);
    const info = Buffer.concat([Buffer.from("WebPush: info\0"), phone.getPublicKey(), from]);
    const secret = Buffer.from(hkdfSync("sha256", phone.computeSecret(from), auth, info, 32));
    const key = Buffer.from(hkdfSync("sha256", secret, salt, "Content-Encoding: aes128gcm\0", 16));
    const nonce = Buffer.from(hkdfSync("sha256", secret, salt, "Content-Encoding: nonce\0", 12));
    const open = createDecipheriv("aes-128-gcm", key, nonce);
    open.setAuthTag(text.subarray(-16));
    const plain = Buffer.concat([open.update(text.subarray(0, -16)), open.final()]);
    return plain.subarray(0, plain.lastIndexOf(2)).toString("utf8");
  }

  it("forgets a device that is gone, and keeps one that only failed", async () => {
    await call(sam, "/api/alerts/devices", "POST", device(2));
    const result = await tellFriendRecipe(copy, "Matt", async ({ endpoint }) => {
      throw Object.assign(new Error("no"), { statusCode: endpoint.endsWith("-1") ? 410 : 500 });
    });
    expect(result).toEqual({ sent: 0 });
    expect(await endpoints(sam)).toEqual([device(2).endpoint]);
  });

  it("moves a device to the account that said yes last, and only its owner can turn it off", async () => {
    await call(julie, "/api/alerts/devices", "POST", device(2));
    expect(await endpoints(sam)).toEqual([]);
    await call(sam, "/api/alerts/devices", "DELETE", { endpoint: device(2).endpoint });
    expect(await endpoints(julie)).toEqual([device(2).endpoint]);
    await call(julie, "/api/alerts/devices", "DELETE", { endpoint: device(2).endpoint });
    expect(await endpoints(julie)).toEqual([]);
  });

  it("keeps the latest devices only", async () => {
    for (let n = 10; n < 11 + MAX_DEVICES; n++) await call(julie, "/api/alerts/devices", "POST", device(n));
    const kept = await endpoints(julie);
    expect(kept).toHaveLength(MAX_DEVICES);
    expect(kept).not.toContain(device(10).endpoint);
  });
});
