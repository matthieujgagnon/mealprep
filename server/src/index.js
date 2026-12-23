import "./lib/asyncErrors.js";
import express from "express";
import cors from "cors";
import compression from "compression";
import cookieParser from "cookie-parser";
import path from "path";
import { fileURLToPath } from "url";
import { requireAuth } from "./lib/auth.js";
import { requireAdmin, warnAboutAdminEmails } from "./lib/admin.js";
import { authRouter } from "./routes/auth.js";
import { recipesRouter } from "./routes/recipes.js";
import { plannerRouter } from "./routes/planner.js";
import { dealsRouter, forgetAllDeals, warmDeals } from "./routes/deals.js";
import { flyersRouter } from "./routes/flyers.js";
import { grocerySectionsRouter } from "./routes/grocerySections.js";
import { groceryCheckedRouter } from "./routes/groceryChecked.js";
import { groceryExtraItemsRouter } from "./routes/groceryExtraItems.js";
import { groceryItemOverridesRouter } from "./routes/groceryItemOverrides.js";
import { inventoryLayoutRouter } from "./routes/inventoryLayout.js";
import { recipeCategoriesRouter } from "./routes/recipeCategories.js";
import { pantryInventoryRouter } from "./routes/pantryInventory.js";
import { receiptsRouter } from "./routes/receipts.js";
import { pantryLocationsRouter } from "./routes/pantryLocations.js";
import { watchlistRouter } from "./routes/watchlist.js";
import { recipeImagesRouter } from "./routes/recipeImages.js";
import { aboutYouRouter } from "./routes/aboutYou.js";
import { profilePhotoRouter } from "./routes/profilePhoto.js";
import { cronRouter } from "./routes/cron.js";
import { adminRouter } from "./routes/admin.js";
import { ingredientNamesRouter } from "./routes/ingredientNames.js";
import { feedbackRouter } from "./routes/feedback.js";
import { cleanOldTrails } from "./lib/feedback.js";
import { inventoryLinksRouter } from "./routes/inventoryLinks.js";
import { examplesRouter } from "./routes/examples.js";
import { savingsRouter } from "./routes/savings.js";
import { friendsRouter, shareRouter } from "./routes/share.js";
import { alertsRouter } from "./routes/alerts.js";
import { groupsRouter } from "./routes/groups.js";
import { familyRouter } from "./routes/family.js";
import { usageRouter } from "./routes/usage.js";
import { cleanOldUsage, recordApiActions } from "./lib/usage.js";
import { startFlyerScheduler } from "./lib/flyerImport.js";
import { fail } from "./lib/i18n.js";
import { applyKeepAliveTimeouts } from "./lib/keepAlive.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const app = express();
// Render terminates TLS at its own proxy and forwards plain HTTP internally,
// so without this Express would see every request as insecure and never
// consider `secure: true` cookies (see lib/auth.js) safe to send.
app.set("trust proxy", 1);
// Gzip JSON and the app bundle - the Flyers list alone is ~1 MB uncompressed.
app.use(compression());
app.use(cors());
app.use(cookieParser());
// A feedback can carry a small screenshot (lib/feedback.js cleanScreenshot), more than the
// 100 kB every other route is allowed. Parsed here first, so the line after it skips it.
app.use("/api/feedback", express.json({ limit: "1mb" }));
// "Import from file" sends a recipe file of up to 2 MB as text (routes/recipes.js import-file).
app.use("/api/recipes/import-file", express.json({ limit: "4mb" })); // JSON escaping can grow 2 MB of HTML
app.use(express.json());

app.get("/api/health", (req, res) => res.json({ ok: true }));
// Records changes saved through the API for accounts that share their usage
// (lib/usage.js). It only listens for each answer; it never changes one.
app.use("/api", recordApiActions);
app.use("/api/auth", authRouter);
// Machine-to-machine: checks its own shared secret instead of a session.
app.use("/api/cron", cronRouter);

// Everything below is per-account data - requireAuth attaches req.userId,
// which every route uses to scope its own queries.
app.use("/api/recipes", requireAuth, recipesRouter);
app.use("/api/planner", requireAuth, plannerRouter);
app.use("/api/deals", requireAuth, dealsRouter);
app.use("/api/flyers", requireAuth, flyersRouter);
app.use("/api/grocery-sections", requireAuth, grocerySectionsRouter);
app.use("/api/grocery-checked", requireAuth, groceryCheckedRouter);
app.use("/api/grocery-extra-items", requireAuth, groceryExtraItemsRouter);
app.use("/api/grocery-item-overrides", requireAuth, groceryItemOverridesRouter);
app.use("/api/inventory-layout", requireAuth, inventoryLayoutRouter);
app.use("/api/recipe-categories", requireAuth, recipeCategoriesRouter);
app.use("/api/pantry-inventory", requireAuth, pantryInventoryRouter);
app.use("/api/receipts", requireAuth, receiptsRouter);
app.use("/api/pantry-locations", requireAuth, pantryLocationsRouter);
app.use("/api/watchlist", requireAuth, watchlistRouter);
app.use("/api/recipe-images", requireAuth, recipeImagesRouter);
app.use("/api/about-you", requireAuth, aboutYouRouter);
app.use("/api/profile-photo", requireAuth, profilePhotoRouter);
app.use("/api/feedback", requireAuth, feedbackRouter);
app.use("/api/inventory-links", requireAuth, inventoryLinksRouter);
app.use("/api/ingredient-names", requireAuth, ingredientNamesRouter);
app.use("/api/examples", requireAuth, examplesRouter);
app.use("/api/usage", requireAuth, usageRouter);
app.use("/api/savings", requireAuth, savingsRouter);
// Share links: looking at one needs no session (a friend may not have an account yet); making
// and saving one do (routes/share.js checks each route itself).
app.use("/api/share", shareRouter);
app.use("/api/friends", requireAuth, friendsRouter);
app.use("/api/alerts", requireAuth, alertsRouter);
app.use("/api/groups", requireAuth, groupsRouter);
// Family vote, step 1: admin only until it is ready for testers (routes/family.js).
app.use("/api/family", requireAuth, requireAdmin, familyRouter);

// Admin only: requireAdmin checks ADMIN_EMAILS on the server for every
// /api/admin route and refuses everyone else with 403 (lib/admin.js).
app.use("/api/admin", requireAuth, requireAdmin, adminRouter);

// In production, this one server hosts both the API and the already-built
// React app (client/dist) — one deployment, one URL, no CORS to worry about.
// In local dev, the frontend instead runs separately via Vite (npm run dev:client),
// so this block simply won't find a dist/ folder and is skipped.
const clientDistPath = path.join(__dirname, "../../client/dist");
app.use(express.static(clientDistPath));
app.get(/^(?!\/api).*/, (req, res, next) => {
  res.sendFile(path.join(clientDistPath, "index.html"), (err) => {
    if (err) next(); // no built frontend present (local dev) — fall through
  });
});

// Anything a route throws ends here as a JSON error instead of crashing the
// server (see lib/asyncErrors.js).
app.use((err, req, res, next) => {
  console.error(`${req.method} ${req.originalUrl} failed:`, err);
  if (res.headersSent) return next(err);
  res.status(err.status || 500).json(fail(req, "generic"));
});

// Last line of defence: log a stray rejection rather than exiting.
process.on("unhandledRejection", (err) => {
  console.error("Unhandled rejection:", err);
});

// Placeholder recipes (the "quick add" Restaurant/YOLO/N-A cards) now belong
// to each account and are seeded at signup time instead - see
// lib/placeholders.js and routes/auth.js.
const port = process.env.PORT || 4000;
const server = app.listen(port, () => {
  console.log(`Server running on http://localhost:${port}`);
  // After an import the week's deals are built for every account straight
  // away, and once at start-up (or loaded from their saved copy), so nobody's
  // first visit waits for them (routes/deals.js warmDeals).
  startFlyerScheduler({ onRenamed: forgetAllDeals, onImported: () => warmDeals() });
  // And every hour: a new day changes them ("ends tomorrow", the 6 months).
  if (process.env.DEALS_WARM !== "off") {
    setTimeout(() => warmDeals(), 20 * 1000).unref();
    setInterval(() => warmDeals(), 60 * 60 * 1000).unref();
  }
  warnAboutAdminEmails().catch((err) => console.error("Couldn't check ADMIN_EMAILS:", err));
  // Usage events older than 24 months are deleted, at start and once a day (lib/usage.js).
  const cleanUsage = () => cleanOldUsage().catch((err) => console.error("Couldn't delete old usage events:", err.message));
  cleanUsage();
  setInterval(cleanUsage, 24 * 60 * 60 * 1000).unref();
  // A feedback's trail (its steps, problems, what was open) is set to null after 90 days (lib/feedback.js).
  const cleanTrails = () => cleanOldTrails().catch((err) => console.error("Couldn't clear old feedback trails:", err.message));
  cleanTrails();
  setInterval(cleanTrails, 24 * 60 * 60 * 1000).unref();
});
applyKeepAliveTimeouts(server);
