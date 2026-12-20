import { PHOTO_STAMP, profilePhotoUrl } from "../lib/profilePhoto.js";
import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { hashPassword, verifyPassword, createSession, destroySession, requireAuth } from "../lib/auth.js";
import { seedPlaceholderRecipesForUser } from "../lib/placeholders.js";
import { createExamples, examplesEnabled } from "../lib/examples.js";
import { emailStatus, sendPasswordResetEmail } from "../lib/mailer.js";
import { createResetToken, resetUrlFor } from "../lib/resetLink.js";
import { fail, langOf, msg, normalizeLang } from "../lib/i18n.js";
import { cleanWeekendDays, cleanWeekendFlag, DEFAULT_WEEKEND_DAYS } from "../lib/weekendDays.js";
import { checkAdmin, isAdminEmail } from "../lib/admin.js";
import { clientIp, limitsOn, makeLimiter } from "../lib/rateLimit.js";
import { recordUsage, rememberConsent } from "../lib/usage.js";
import { cleanPickup, pickupOf } from "../lib/pickupDays.js";
import { binFixesOf, cleanBinFixes } from "../lib/binFixes.js";

export const authRouter = Router();

// Guards against a rapid double-click (or a deliberate spam-click) filling
// someone's inbox with reset emails - not a real rate limit, just avoids the
// obviously wasteful case of sending several links within the same minute.
// It counts emails that were actually sent: kept in memory (a restart clears
// it, which only lets one repeat through), not read off the unused links in the
// database, because a link made in Admin is an unused link too and must not
// stop the email.
const RESET_REQUEST_COOLDOWN_MS = 2 * 60 * 1000;
const lastResetEmailAt = new Map(); // account id -> when its last reset email went out

function rememberResetEmail(userId, now = Date.now()) {
  for (const [id, at] of lastResetEmailAt) if (now - at >= RESET_REQUEST_COOLDOWN_MS) lastResetEmailAt.delete(id);
  lastResetEmailAt.set(userId, now);
}

// Limits on tries, now that anyone can sign up (lib/rateLimit.js): a few new
// accounts per address per hour, and a few wrong passwords per email and per
// address every 15 minutes (a right password clears that email's count).
const signupLimit = makeLimiter({ max: 5, windowMs: 60 * 60 * 1000 });
const loginEmailLimit = makeLimiter({ max: 10, windowMs: 15 * 60 * 1000 });
const loginIpLimit = makeLimiter({ max: 50, windowMs: 15 * 60 * 1000 });

// `isAdmin` only decides whether the app shows the Admin link: the server
// checks ADMIN_EMAILS again on every /api/admin call (lib/admin.js).
function serializeUser(user, isAdmin = false) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    nickname: user.nickname || null,
    locale: user.locale || null,
    weekendDays: user.weekendDays ?? DEFAULT_WEEKEND_DAYS,
    weekendOn: user.weekendOn ?? true,
    weekendEve: user.weekendEve ?? true,
    shareUsage: Boolean(user.shareUsage),
    friendsTab: user.friendsTab ?? true,
    showCooking: user.showCooking ?? null,
    // The profile photo's address (lib/profilePhoto.js), or null: the coloured letter shows instead.
    photoUrl: profilePhotoUrl(user.id, user.profilePhoto?.updatedAt),
    welcomePending: Boolean(user.welcomePending),
    pickup: pickupOf(user),
    binFixes: binFixesOf(user),
    // Whether the app may open with "Still good?" (client lib/stillGood.js). On unless
    // STILL_GOOD_CHECK=off, which the browser tests' main server sets: their Inventory items with a
    // close use-by would otherwise all open the check-in over the page under test.
    checkIn: String(process.env.STILL_GOOD_CHECK ?? "").trim().toLowerCase() !== "off",
    isAdmin,
  };
}

// The person's full name (asked at signup, or on Home when the account has none) and an optional
// nickname. Home greets by the nickname, or else the first word of the name (client lib/greetName.js).
// Trimmed, spaces squeezed; a name up to 80 characters, a nickname up to 40. Anything else is null.
const NAME_MAX = 80;
const NICKNAME_MAX = 40;
function cleanText(value, max) {
  if (typeof value !== "string") return null;
  const text = value.trim().replace(/\s+/g, " ");
  return text && text.length <= max ? text : null;
}
const cleanName = (value) => cleanText(value, NAME_MAX);
const cleanNickname = (value) => cleanText(value, NICKNAME_MAX);

// POST /api/auth/signup { email, password, name?, nickname?, shareUsage?, locale? } -
// creates an account. Anyone can sign up (invite codes ended in 2026-11; the
// old InviteCode rows are kept for history). shareUsage is the "help improve
// the app" box on the form (lib/usage.js), off unless ticked.
// The very first account ever created automatically inherits every
// pre-existing row (userId still null, from this app's single-user era,
// before accounts existed) rather than leaving that data stranded and
// invisible to everyone - see the backfill below. Every signup after that
// just starts empty, same as any normal new account.
authRouter.post("/signup", async (req, res) => {
  const { email, password, name } = req.body;
  if (!email || !email.trim() || !password) {
    return res.status(400).json(fail(req, "emailPasswordRequired"));
  }
  if (limitsOn() && !signupLimit.take(clientIp(req))) {
    return res.status(429).json(fail(req, "tooManyTries"));
  }

  const isFirstUser = (await prisma.user.count()) === 0;

  if (password.length < 8) {
    return res.status(400).json(fail(req, "passwordTooShort"));
  }
  const normalizedEmail = email.trim().toLowerCase();

  const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } });
  if (existing) {
    return res.status(409).json(fail(req, "emailTaken"));
  }
  // An ADMIN_EMAILS email with no account can't be claimed by signing up
  // with it (signup doesn't verify emails). The answer is the same as for a
  // taken email, so it doesn't tell anyone which emails are admins.
  if (isAdminEmail(normalizedEmail)) {
    console.warn("Signup refused: that email is in ADMIN_EMAILS but has no account. Only list emails that already have an account.");
    return res.status(409).json(fail(req, "emailTaken"));
  }

  const passwordHash = await hashPassword(password);
  const shareUsage = req.body.shareUsage === true;
  let user;
  try {
    user = await prisma.user.create({
      data: {
        email: normalizedEmail,
        name: cleanName(name),
        nickname: cleanNickname(req.body.nickname),
        passwordHash,
        locale: normalizeLang(req.body.locale) || langOf(req),
        shareUsage,
        shareUsageAt: shareUsage ? new Date() : null,
        // A new account opens on the welcome screen, where the person picks how to start
        // (POST /api/auth/welcome). With NEW_ACCOUNT_EXAMPLES=off there is no welcome screen and
        // the account starts empty (the browser tests' server runs that way, except two specs).
        welcomePending: examplesEnabled(),
      },
    });
  } catch (err) {
    // The same email signed up between the check above and now.
    if (err.code === "P2002") return res.status(409).json(fail(req, "emailTaken"));
    throw err;
  }

  if (isFirstUser) {
    await prisma.$transaction([
      prisma.recipe.updateMany({ where: { userId: null }, data: { userId: user.id } }),
      prisma.recipeCategory.updateMany({ where: { userId: null }, data: { userId: user.id } }),
      prisma.grocerySection.updateMany({ where: { userId: null }, data: { userId: user.id } }),
      prisma.groceryAssignment.updateMany({ where: { userId: null }, data: { userId: user.id } }),
      prisma.groceryCheckedItem.updateMany({ where: { userId: null }, data: { userId: user.id } }),
      // Shared flyer rows (userId null too) belong to no one.
      prisma.flyerDeal.updateMany({ where: { userId: null, shared: false }, data: { userId: user.id } }),
      prisma.plannerEntry.updateMany({ where: { userId: null }, data: { userId: user.id } }),
    ]);
  }
  // Idempotent (checks for an existing row before creating each one), so
  // this is a safe no-op for the first user if the backfill above already
  // gave them pre-existing placeholder recipes, and correctly creates a
  // fresh set for every other case (first user with no legacy data at all,
  // or any later signup).
  await seedPlaceholderRecipesForUser(user.id);

  await createSession(res, user.id);
  rememberConsent(user.id, user.shareUsage);
  recordUsage(user.id, "signup", { detail: user.locale });
  res.status(201).json(serializeUser(user));
});

// POST /api/auth/login { email, password }
authRouter.post("/login", async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) {
    return res.status(400).json(fail(req, "emailPasswordRequired"));
  }
  const normalizedEmail = email.trim().toLowerCase();
  if (limitsOn() && (!loginEmailLimit.take(normalizedEmail) || !loginIpLimit.take(clientIp(req)))) {
    return res.status(429).json(fail(req, "tooManyTries"));
  }
  const user = await prisma.user.findUnique({ where: { email: normalizedEmail }, include: PHOTO_STAMP });
  if (!user || !(await verifyPassword(password, user.passwordHash))) {
    return res.status(401).json(fail(req, "wrongLogin"));
  }
  loginEmailLimit.reset(normalizedEmail);
  await createSession(res, user.id);
  recordUsage(user.id, "login");
  res.json(serializeUser(user, await checkAdmin(user)));
});

// POST /api/auth/logout
authRouter.post("/logout", async (req, res) => {
  await destroySession(req, res);
  res.status(204).send();
});

// POST /api/auth/welcome { choice: "kitchen" | "examples" | "empty" } - the welcome screen's
// answer, once per account. "examples" makes the example recipes, planned week and Inventory
// (lib/examples.js, tagged « Exemple », removable in one tap): the person asked for them by
// pressing "Look around first", which says what it adds. "kitchen" and "empty" make nothing here
// (the kitchen picker adds its foods through its own confirmation, in the browser). If the
// examples cannot be made the answer is still saved: the person starts without them, and
// « Ajouter des exemples » is in the account menu.
authRouter.post("/welcome", requireAuth, async (req, res) => {
  const choice = req.body?.choice;
  if (!["kitchen", "examples", "empty"].includes(choice)) {
    return res.status(400).json(fail(req, "mustBeOneOf", { field: "choice", options: "kitchen, examples, empty" }));
  }
  const user = await prisma.user.findUnique({ where: { id: req.userId }, include: PHOTO_STAMP });
  let examples = false;
  if (user.welcomePending && choice === "examples" && examplesEnabled()) {
    try {
      examples = Boolean(await createExamples(user.id, { lang: user.locale }));
    } catch (err) {
      console.error("The example content could not be made from the welcome screen; the account starts without it:", err);
    }
  }
  const saved = user.welcomePending ? await prisma.user.update({ where: { id: user.id }, data: { welcomePending: false }, include: PHOTO_STAMP }) : user;
  if (user.welcomePending) recordUsage(user.id, "welcome", { detail: choice });
  res.json({ ...serializeUser(saved, await checkAdmin(saved)), examples });
});

// GET /api/auth/me - the logged-in user, or 401 if not logged in. Used on
// every app load to decide whether to show the login form or the app.
authRouter.get("/me", requireAuth, async (req, res) => {
  const user = await prisma.user.findUnique({ where: { id: req.userId }, include: PHOTO_STAMP });
  if (!user) return res.status(401).json(fail(req, "notLoggedIn"));
  res.json(serializeUser(user, await checkAdmin(user)));
});

// PATCH /api/auth/me { locale?: "fr" | "en", pickup?: { compost?, recycling?, garbage?, remind? }, binFixes?: { kind: bin },
// weekendDays?: [0-6, ...],
// weekendOn?: boolean, weekendEve?: boolean, shareUsage?: boolean, friendsTab?: boolean, showCooking?: boolean, name?: string, nickname?: string } -
// the person's full name and nickname (Home's greeting, see cleanName; an empty nickname clears it),
// the account's language (for
// the app on every device and for the emails it sends) and the Planner's
// weekend: its days, whether it is shown, and whether it takes in the supper
// before its first day.
authRouter.patch("/me", requireAuth, async (req, res) => {
  const data = {};
  if (req.body?.locale !== undefined) {
    const locale = normalizeLang(req.body.locale);
    if (!locale || String(req.body.locale).length > 5) return res.status(400).json(fail(req, "badLocale"));
    data.locale = locale;
  }
  if (req.body?.name !== undefined) {
    const name = cleanName(req.body.name);
    if (!name) return res.status(400).json(fail(req, "nameRequired"));
    data.name = name;
  }
  if (req.body?.nickname !== undefined) {
    const blank = typeof req.body.nickname === "string" && !req.body.nickname.trim();
    const nickname = blank ? null : cleanNickname(req.body.nickname);
    if (!blank && !nickname) return res.status(400).json(fail(req, "badNickname"));
    data.nickname = nickname;
  }
  if (req.body?.weekendDays !== undefined) {
    const weekendDays = cleanWeekendDays(req.body.weekendDays);
    if (!weekendDays) return res.status(400).json(fail(req, "badWeekendDays"));
    data.weekendDays = weekendDays;
  }
  for (const key of ["weekendOn", "weekendEve"]) {
    if (req.body?.[key] === undefined) continue;
    const flag = cleanWeekendFlag(req.body[key]);
    if (flag === null) return res.status(400).json(fail(req, "badWeekendDays"));
    data[key] = flag;
  }
  // "Help improve the app" in the account menu (lib/usage.js).
  if (req.body?.shareUsage !== undefined) {
    if (typeof req.body.shareUsage !== "boolean") return res.status(400).json(fail(req, "required", { fields: "shareUsage" }));
    data.shareUsage = req.body.shareUsage;
    data.shareUsageAt = new Date();
  }
  // The account menu's "From friends tab" switch: whether Recipes shows From friends while it is empty.
  if (req.body?.friendsTab !== undefined) {
    if (typeof req.body.friendsTab !== "boolean") return res.status(400).json(fail(req, "required", { fields: "friendsTab" }));
    data.friendsTab = req.body.friendsTab;
  }
  // The Friends page's "Friends can see when I cook their recipes" (asked once after "I cooked this").
  if (req.body?.showCooking !== undefined) {
    if (typeof req.body.showCooking !== "boolean") return res.status(400).json(fail(req, "required", { fields: "showCooking" }));
    data.showCooking = req.body.showCooking;
  }
  // The account menu's "Pickup days" (lib/pickupDays.js).
  if (req.body?.pickup !== undefined) {
    const pickup = cleanPickup(req.body.pickup);
    if (!pickup) return res.status(400).json(fail(req, "badPickup"));
    Object.assign(data, pickup);
  }
  // "What goes where": the whole set of the account's bin corrections (lib/binFixes.js).
  if (req.body?.binFixes !== undefined) {
    const fixes = cleanBinFixes(req.body.binFixes);
    if (!fixes) return res.status(400).json(fail(req, "badBinFixes"));
    data.binFixes = fixes;
  }
  if (Object.keys(data).length === 0) return res.status(400).json(fail(req, "badLocale"));
  const user = await prisma.user.update({ where: { id: req.userId }, data, include: PHOTO_STAMP });
  if (data.shareUsage !== undefined) rememberConsent(user.id, user.shareUsage);
  res.json(serializeUser(user, await checkAdmin(user)));
});

// POST /api/auth/forgot-password { email } - answers { sent, message }. It
// never says "sent" unless an email really went out, and the answer never
// depends on which emails have an account:
//  - If email can't be sent at all (no Resend key or sender address, or a send
//    failed in the last few minutes, see lib/mailer.js) the answer is
//    { sent: false } for every email typed, decided before any account is looked
//    at, and the server logs why.
//  - Otherwise the answer is { sent: true } whether or not the email has an
//    account. Mailing the link (rather than returning it in the response) is
//    what actually proves the requester owns that inbox.
//  - If the send itself fails, the server logs Resend's reason, removes the link
//    it just made, and answers { sent: false }. That is the one answer that
//    needs a real account (only a real send can fail); the failure is
//    remembered for a few minutes so the next people get the same answer
//    whichever email they type.
authRouter.post("/forgot-password", async (req, res) => {
  const { email } = req.body;
  if (!email || !email.trim()) {
    return res.status(400).json(fail(req, "emailRequired"));
  }

  const sentResponse = () => res.json({ sent: true, message: msg(req, "resetSent") });
  const unavailableResponse = () => res.json({ sent: false, message: msg(req, "emailUnavailable") });

  const status = emailStatus();
  if (status !== "ready") {
    console.error(
      status === "notSetUp"
        ? "Password reset email not sent: email isn't set up. The server needs both RESEND_API_KEY and EMAIL_FROM."
        : "Password reset email not sent: the email service failed a few minutes ago, so it isn't being tried again yet."
    );
    return unavailableResponse();
  }

  const user = await prisma.user.findUnique({ where: { email: email.trim().toLowerCase() } });
  if (!user) return sentResponse();

  const lastSent = lastResetEmailAt.get(user.id);
  if (lastSent && Date.now() - lastSent < RESET_REQUEST_COOLDOWN_MS) return sentResponse();

  const token = await createResetToken(user.id);

  try {
    await sendPasswordResetEmail(user.email, resetUrlFor(token.id, { req }), user.locale || langOf(req));
  } catch (err) {
    console.error("Failed to send password reset email:", err.message);
    await prisma.passwordResetToken.delete({ where: { id: token.id } }).catch(() => {});
    return unavailableResponse();
  }

  rememberResetEmail(user.id);
  sentResponse();
});

// POST /api/auth/reset-password { token, password } - the actual password
// change. Also signs out every existing session for the account: a
// password reset is exactly the moment someone might be recovering from a
// compromised account, so anything already logged in (possibly the
// attacker) shouldn't get to stay logged in past this point.
authRouter.post("/reset-password", async (req, res) => {
  const { token, password } = req.body;
  if (!token || !password) {
    return res.status(400).json(fail(req, "tokenPasswordRequired"));
  }
  if (password.length < 8) {
    return res.status(400).json(fail(req, "passwordTooShort"));
  }

  const resetToken = await prisma.passwordResetToken.findUnique({ where: { id: token } });
  if (!resetToken || resetToken.usedAt || resetToken.expiresAt < new Date()) {
    return res.status(400).json(fail(req, "resetInvalid"));
  }

  const passwordHash = await hashPassword(password);
  await prisma.$transaction([
    prisma.user.update({ where: { id: resetToken.userId }, data: { passwordHash } }),
    prisma.passwordResetToken.update({ where: { id: token }, data: { usedAt: new Date() } }),
    prisma.session.deleteMany({ where: { userId: resetToken.userId } }),
  ]);

  res.json({ message: msg(req, "passwordUpdated") });
});
