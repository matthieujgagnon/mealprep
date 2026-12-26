import * as webpush from "web-push";
import { prisma } from "./prisma.js";
import { msg } from "./i18n.js";

// Alerts on someone's phone (design: the "Cookbook | Friend alerts" canvas, Dec 2026). This is the
// one place that decides who is told, in what words, and how it is delivered. Today there is one way:
// a web push to each device that said yes (PushDevice). The Android and iPhone store apps, and the
// email, are later ways to deliver the same alert: add them to `deliver`, not to the routes.

const KEY_ID = "webPush";
export const MAX_DEVICES = 10; // per account; the oldest goes when one more is added
const SEND_TIMEOUT_MS = 10 * 1000;
const KEEP_TRYING_S = 24 * 60 * 60; // a phone that is off gets it for a day, then it is dropped

// The browsers' own push services. The address comes from the browser, and the server calls it, so
// nothing else is accepted (it could point the server at a private address).
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /\.push\.apple\.com$/, /\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/];

export function isPushAddress(endpoint) {
  if (typeof endpoint !== "string" || endpoint.length > 2000) return false;
  try {
    const url = new URL(endpoint);
    return url.protocol === "https:" && !url.port && !url.username && !url.password && PUSH_HOSTS.some((host) => host.test(url.hostname));
  } catch {
    return false;
  }
}

const KEY_TEXT = /^[A-Za-z0-9_-]+={0,2}$/;

// What the browser sends when a device says yes: { endpoint, keys: { p256dh, auth } }. Null when it
// isn't one (the two keys have fixed sizes: 65 and 16 bytes).
export function cleanDevice(body) {
  const { endpoint, keys } = body ?? {};
  const sized = (value, bytes) => typeof value === "string" && KEY_TEXT.test(value) && Buffer.from(value, "base64url").length === bytes;
  if (!isPushAddress(endpoint) || !sized(keys?.p256dh, 65) || !sized(keys?.auth, 16)) return null;
  return { endpoint, p256dh: keys.p256dh, auth: keys.auth };
}

// The app's signing key, made once and kept in the database, so there is no setting to fill in on
// Render. A new key would silence every device that said yes, so it is never replaced.
let keyPromise = null;
export function pushKey() {
  keyPromise ??= readKey().catch((err) => {
    keyPromise = null;
    throw err;
  });
  return keyPromise;
}

async function readKey() {
  const found = await prisma.pushKey.findUnique({ where: { id: KEY_ID } });
  if (found) return found;
  // Two servers starting at once: the first row stays, and both read it.
  await prisma.pushKey.createMany({ data: [{ id: KEY_ID, ...webpush.generateVAPIDKeys() }], skipDuplicates: true });
  return prisma.pushKey.findUnique({ where: { id: KEY_ID } });
}

// Who the push services can see is sending: the app's address (Apple refuses localhost).
function sender() {
  const url = String(process.env.APP_URL || process.env.RENDER_EXTERNAL_URL || "").trim().replace(/\/+$/, "");
  return /^https:\/\/(?!localhost)/.test(url) ? url : "https://example.com";
}

// The device said yes for this account. One device is one row: signing in to another account on it
// and saying yes there moves it.
export async function addDevice(userId, device) {
  await prisma.pushDevice.upsert({
    where: { endpoint: device.endpoint },
    update: { userId, p256dh: device.p256dh, auth: device.auth },
    create: { userId, ...device },
  });
  const extra = await prisma.pushDevice.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, skip: MAX_DEVICES, select: { id: true } });
  if (extra.length) await prisma.pushDevice.deleteMany({ where: { id: { in: extra.map((d) => d.id) } } });
}

export async function removeDevice(userId, endpoint) {
  await prisma.pushDevice.deleteMany({ where: { userId, endpoint: String(endpoint ?? "") } });
}

// "35 min", "1 h", "1 h 20": the same words in both languages. Null when the recipe has no time.
export function alertTime(minutes) {
  if (!(minutes > 0)) return null;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${String(m).padStart(2, "0")}` : `${h} h`;
}

// What the alert says, in the language of the person who gets it. `url` is where a tap goes.
export function friendRecipeAlert({ recipe, senderName, locale }) {
  const lang = locale === "en" ? "en" : "fr";
  const time = alertTime((recipe.prepTimeMinutes || 0) + (recipe.cookTimeMinutes || 0));
  return {
    title: msg(lang, "alerts.friendRecipe", { name: senderName || msg(lang, "alerts.someone") }),
    body: [recipe.title, time].filter(Boolean).join(" · "),
    recipeId: recipe.id,
    url: `/?recipe=${encodeURIComponent(recipe.id)}`,
    lang,
  };
}

// Sends one alert to every device of an account. A device whose push service says it is gone (the
// app was removed, or alerts were blocked) is forgotten. Never throws for one device.
export async function deliver(userId, alert, send = webpush.sendNotification) {
  if (process.env.PUSH_ALERTS === "off") return { sent: 0 };
  const devices = await prisma.pushDevice.findMany({ where: { userId } });
  if (devices.length === 0) return { sent: 0 };
  const { publicKey, privateKey } = await pushKey();
  const options = { vapidDetails: { subject: sender(), publicKey, privateKey }, TTL: KEEP_TRYING_S, urgency: "high", timeout: SEND_TIMEOUT_MS };
  const results = await Promise.all(
    devices.map(async (d) => {
      try {
        await send({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } }, JSON.stringify(alert), options);
        return true;
      } catch (err) {
        if (err?.statusCode === 404 || err?.statusCode === 410) await prisma.pushDevice.deleteMany({ where: { id: d.id } });
        else console.error("Couldn't send an alert:", err?.statusCode ?? err?.message);
        return false;
      }
    }),
  );
  return { sent: results.filter(Boolean).length };
}

// A friend just sent `recipe` (the copy in the account of the person who gets it).
export async function tellFriendRecipe(recipe, senderName, send) {
  const user = await prisma.user.findUnique({ where: { id: recipe.userId }, select: { locale: true } });
  return deliver(recipe.userId, friendRecipeAlert({ recipe, senderName, locale: user?.locale }), send);
}
