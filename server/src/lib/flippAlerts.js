// Warning signs that the Flipp import is becoming a problem, shown on the
// Admin page's Flipp requests card and emailed to Matt once each:
//
//   refused  - Flipp answered 401, 403 or 429, so the app paused itself
//              (lib/flippPause.js). The most serious: Flipp may be blocking us.
//   failing  - a day into the flyer week, no import has worked yet.
//   silent   - a day into the flyer week, no import has even run (the
//              weekly wake-up didn't happen, or auto-import is off).
//   spike    - this week's requests are over twice the usual week's (the
//              median of the weeks before): something may be looping.
//   errors   - three or more imports this week couldn't read every flyer.
//
// The email goes to FLIPP_ALERT_EMAIL_TO, else FEEDBACK_EMAIL_TO (Matt), in
// that account's language; nothing is sent when neither is set.
import { prisma } from "./prisma.js";
import { DEFAULT_AI_DAILY_LIMIT } from "./aiLimit.js";
import { latestFlyerStart } from "./flipp.js";
import { flippTracker } from "./flippLog.js";
import { escapeHtml, sendEmail } from "./mailer.js";
import { msg } from "./i18n.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const SPIKE_FACTOR = 2;
const SPIKE_MIN = 500; // a small week doubling isn't worth a warning
const ERRORS_MIN = 3;
const KEEP_SENT = 30;

function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// The warnings for a tracker answer (lib/flippLog.js flippTracker) plus this
// week's import rows ({ ok, status }), most serious first:
// [{ code, level: "alert" | "watch", vars }].
export function flippWarnings({ pause, weeks, thisWeekImports }, now = new Date()) {
  const out = [];
  const weekStart = latestFlyerStart(now).getTime();
  const dayIn = now.getTime() - weekStart >= DAY_MS;
  if (pause) out.push({ code: "refused", level: "alert", vars: { status: pause.status ?? "?", until: pause.until } });
  if (!pause && dayIn && thisWeekImports.length === 0) out.push({ code: "silent", level: "alert", vars: {} });
  if (!pause && dayIn && thisWeekImports.length > 0 && !thisWeekImports.some((r) => r.ok)) {
    out.push({ code: "failing", level: "alert", vars: { tries: thisWeekImports.length } });
  }
  const current = weeks.at(-1)?.calls || 0;
  const usual = median(weeks.slice(0, -1).map((w) => w.calls).filter((n) => n > 0));
  if (usual > 0 && current >= SPIKE_MIN && current > usual * SPIKE_FACTOR) {
    out.push({ code: "spike", level: "watch", vars: { calls: current, usual: Math.round(usual) } });
  }
  const failed = thisWeekImports.filter((r) => !r.ok && !r.status).length;
  if (failed >= ERRORS_MIN && thisWeekImports.some((r) => r.ok)) out.push({ code: "errors", level: "watch", vars: { failed } });
  return out;
}

// The tracker with its warnings: what GET /api/admin/flipp answers.
export async function flippStatus(now = new Date(), db = prisma) {
  const [tracker, thisWeekImports] = await Promise.all([
    flippTracker(now, db),
    db.flippRequest.findMany({ where: { kind: "import", at: { gte: latestFlyerStart(now) } }, select: { ok: true, status: true } }),
  ]);
  return { ...tracker, warnings: flippWarnings({ ...tracker, thisWeekImports }, now), emails: Boolean(alertAddress()) };
}

function parseSent(json) {
  try {
    const list = JSON.parse(json || "[]");
    return Array.isArray(list) ? list.filter((s) => typeof s === "string") : [];
  } catch {
    return [];
  }
}

export function alertAddress(env = process.env) {
  return String(env.FLIPP_ALERT_EMAIL_TO || env.FEEDBACK_EMAIL_TO || "").trim();
}

// One email listing the warnings, in "en" or "fr".
export function alertEmail(warnings, lang = "fr", appUrl = process.env.APP_URL) {
  const base = String(appUrl || "").replace(/\/+$/, "");
  const lines = warnings
    .map((w) => {
      const locale = lang === "en" ? "en-CA" : "fr-CA";
      const vars = Object.fromEntries(Object.entries(w.vars).map(([k, v]) => [k, typeof v === "number" && k !== "status" ? v.toLocaleString(locale) : v]));
      if (w.vars.until) vars.until = new Date(w.vars.until).toLocaleDateString(locale, { weekday: "long", month: "long", day: "numeric", timeZone: "America/Toronto" });
      return `<li>${escapeHtml(msg(lang, `email.flipp.${w.code}`, vars))}</li>`;
    })
    .join("");
  return {
    subject: msg(lang, "email.flippSubject", { first: msg(lang, `email.flippShort.${warnings[0].code}`) }),
    html: `
      <html lang="${lang === "en" ? "en" : "fr"}"><body>
        <p>${escapeHtml(msg(lang, "email.flippIntro"))}</p>
        <ul>${lines}</ul>
        ${base ? `<p><a href="${escapeHtml(`${base}/admin`)}">${escapeHtml(msg(lang, "email.flippOpen"))}</a></p>` : ""}
      </body></html>`,
  };
}

// Emails the warnings not sent yet this flyer week, once each. Never throws.
// Resolves to the codes emailed.
export async function checkFlippAlerts({ now = new Date(), db = prisma, send = sendEmail, to = alertAddress(), log = console } = {}) {
  try {
    const { warnings } = await flippStatus(now, db);
    if (!warnings.length || !to) return [];
    const week = latestFlyerStart(now).toISOString().slice(0, 10);
    const settings = await db.appSettings.findUnique({ where: { id: "app" } });
    const sent = parseSent(settings?.flippAlertsSent);
    const fresh = warnings.filter((w) => !sent.includes(`${w.code}:${week}`));
    if (!fresh.length) return [];
    const owner = await db.user.findFirst({ where: { email: { equals: to, mode: "insensitive" } }, select: { locale: true } });
    const { subject, html } = alertEmail(fresh, owner?.locale === "en" ? "en" : "fr");
    await send({ to, subject, html, remember: false });
    const next = JSON.stringify([...sent, ...fresh.map((w) => `${w.code}:${week}`)].slice(-KEEP_SENT));
    await db.appSettings.upsert({
      where: { id: "app" },
      update: { flippAlertsSent: next },
      create: { id: "app", aiDailyLimit: DEFAULT_AI_DAILY_LIMIT, flippAlertsSent: next },
    });
    return fresh.map((w) => w.code);
  } catch (err) {
    log.error("Flipp warning email not sent:", err.message);
    return [];
  }
}
