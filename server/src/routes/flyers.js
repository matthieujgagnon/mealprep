import { Router } from "express";
import multer from "multer";
import { GoogleGenAI, Type, ApiError } from "@google/genai";
import { prisma } from "../lib/prisma.js";
import { buildImportReport, HISTORY_WINDOW_MS } from "../lib/importReport.js";
import { currentDeals, forgetAllDeals } from "./deals.js";
import { flyerScope, pastWhere } from "../lib/sharedFlyers.js";
import { keepProductMatches } from "../lib/productMatches.js";
import { keepProductLinks } from "../lib/productLinks.js";
import { listFlippStores, isValidPostalCode } from "../lib/flipp.js";
import { assertFlippNotPaused, pauseFlipp } from "../lib/flippPause.js";
import { countingFetch, recordFlippRequests } from "../lib/flippLog.js";
import {
  getOrCreateSettings,
  repairPastFlippRows,
  runImportForUser,
  serializeSettings,
  updateSettings,
} from "../lib/flyerImport.js";
import { fail, langOf, msg } from "../lib/i18n.js";
import { aiLimitFailure, callGemini, takeAiUse } from "../lib/aiLimit.js";

export const flyersRouter = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 32 * 1024 * 1024 },
});

// PDF for a normal single-store flyer, or a photo/screenshot for anything
// else worth extracting deals from (e.g. a curated weekly roundup image
// posted by someone else, rather than a store's own flyer).
const ACCEPTED_MIMETYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp"];

const CATEGORIES = ["protein", "produce", "dairy", "bakery", "staple", "other"];

// Gemini's structured-output schema has no "nullable" support here, so
// validUntil comes back as "" (not null) when the flyer has no printed
// date - converted to a real null before it hits the DB.
const DEALS_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    deals: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          item: { type: Type.STRING },
          store: {
            type: Type.STRING,
            description:
              "the specific grocery store this item's price is attributed to - ONLY when this " +
              "image mixes deals from several different stores (e.g. a curated weekly roundup " +
              "graphic) and a label, logo, or caption names which store this particular item is " +
              "from. Omit entirely for a normal single-store flyer where every item is already " +
              "from the same store - do not repeat or guess a store name in that case.",
          },
          matchName: {
            type: Type.STRING,
            description:
              "item translated to a plain English grocery-ingredient name (lowercase, no brand, " +
              "no cut/packaging detail beyond what a recipe would name it - e.g. 'brocoli' -> " +
              "'broccoli', 'poitrine de poulet désossée' -> 'chicken breast'). If item is already " +
              "in English, repeat it here in the same simplified form.",
          },
          price: { type: Type.STRING },
          unitPrice: {
            type: Type.NUMBER,
            description:
              "price reduced to a single number per one unitBasis unit, doing any multi-buy or " +
              "package-size math yourself (e.g. '2 for $5' -> 2.5, '900g for $1.99' converted to " +
              "price per lb, '$3.49 each' -> 3.49). Omit entirely (do not guess or default to 0) " +
              "if the printed price can't be confidently reduced to one number this way.",
          },
          unitBasis: {
            type: Type.STRING,
            enum: ["lb", "each", "L"],
            description:
              "the unit unitPrice is expressed in - 'lb' for anything priced by weight (convert " +
              "kg/g/oz to lb), 'L' for anything priced by volume (convert mL to L), 'each' for " +
              "anything priced by count/piece. Omit alongside unitPrice if omitted.",
          },
          category: { type: Type.STRING, enum: CATEGORIES },
          validUntil: {
            type: Type.STRING,
            description: "YYYY-MM-DD if the flyer states a valid-until date, else an empty string",
          },
        },
        required: ["item", "matchName", "price", "category", "validUntil"],
      },
    },
  },
  required: ["deals"],
};

// POST /api/flyers/upload - upload a grocery flyer PDF, or a photo/screenshot
// of one (e.g. a curated weekly deals roundup someone else posted) for a
// named source; Gemini (free tier - see GEMINI_API_KEY below) reads it and
// extracts structured deals, which replace that source's previous rows
// outright (a new upload supersedes the old one under the same source).
flyersRouter.post("/upload", upload.single("file"), async (req, res) => {
  const { store } = req.body;
  if (!store || !store.trim()) {
    return res.status(400).json(fail(req, "required", { fields: "store" }));
  }
  if (!req.file) {
    return res.status(400).json(fail(req, "fileRequired"));
  }
  if (!ACCEPTED_MIMETYPES.includes(req.file.mimetype)) {
    return res.status(400).json(fail(req, "fileType"));
  }

  // The daily limit on Gemini readings (lib/aiLimit.js). Taken here, after the
  // file passed the checks above, so a request that never reaches Gemini
  // doesn't use one up.
  const use = await takeAiUse(req.userId);
  if (!use.ok) return res.status(429).json(aiLimitFailure(req, use));

  try {
    const client = new GoogleGenAI({});
    const response = await callGemini(use, () => client.models.generateContent({
      model: "gemini-3.6-flash",
      contents: [
        {
          inlineData: {
            data: req.file.buffer.toString("base64"),
            mimeType: req.file.mimetype,
          },
        },
        "You extract grocery flyer specials from a scanned/printed flyer, or " +
          "from a photo/screenshot of one (which may show a single store's " +
          "flyer, or a curated roundup image mixing deals from several " +
          "different stores) - which may be in French, English, or another " +
          "language. List every distinct priced item you can read. For each: " +
          "a short item name as printed (e.g. 'Boneless chicken breast' or " +
          "'Brocoli'), which store it's from if the image mixes several (see " +
          "store below), an English translation of that name for ingredient " +
          "matching (see matchName below), the price exactly as printed " +
          "including any unit (e.g. '$4.99/lb', '2 for $5'), that same price " +
          "reduced to one comparable per-unit number (see " +
          "unitPrice/unitBasis below) when you can do so confidently, a " +
          "category, and the stated valid-until date if one is printed. Do " +
          "not invent items or prices that aren't legible.",
      ],
      config: {
        responseMimeType: "application/json",
        responseJsonSchema: DEALS_SCHEMA,
      },
    }));

    const parsed = JSON.parse(response.text);
    if (!parsed || !Array.isArray(parsed.deals)) {
      return res.status(502).json(fail(req, "flyerUnreadable"));
    }

    const UNIT_BASES = ["lb", "each", "L"];
    // `source` identifies this upload for replace-on-reupload purposes (the
    // name typed in the form - "Metro," or "Le Rabais" for a recurring
    // multi-store roundup). `store` is the actual store each item's price is
    // from - per-item when Gemini could tell them apart, else the source
    // name, which is the same value for a normal single-store flyer.
    const source = store.trim();
    const deals = parsed.deals.map((d) => {
      // A confident unitPrice requires a matching unitBasis too - either
      // both are usable or neither is, since a bare number with no unit
      // can't be compared against anything.
      const hasUnitPrice = typeof d.unitPrice === "number" && d.unitPrice > 0 && UNIT_BASES.includes(d.unitBasis);
      return {
        item: d.item,
        userId: req.userId,
        store: (d.store && d.store.trim()) || source,
        source,
        matchName: d.matchName || d.item,
        price: d.price,
        unitPrice: hasUnitPrice ? d.unitPrice : null,
        unitBasis: hasUnitPrice ? d.unitBasis : null,
        category: CATEGORIES.includes(d.category) ? d.category : "other",
        validUntil: d.validUntil || null,
      };
    });

    await prisma.$transaction([
      // Scoped to this user first and foremost - without that, two accounts
      // both typing "Metro" would supersede/see each other's deals. Also
      // matches pre-migration rows (source null, store equal to what's now
      // the source name) so re-uploading a store that already has old rows
      // from before `source` existed supersedes them too, rather than
      // leaving them stranded forever - that legacy case only ever applies
      // to whichever account inherited the pre-account data (see auth.js).
      // Flips isCurrent to false rather than deleting, so this week's prices
      // join price history instead of being wiped - see isCurrent's comment
      // on the FlyerDeal model.
      prisma.flyerDeal.updateMany({
        where: { userId: req.userId, isCurrent: true, OR: [{ source }, { source: null, store: source }] },
        data: { isCurrent: false },
      }),
      prisma.flyerDeal.createMany({ data: deals }),
      // Keeps the original file so its page can be viewed later (see GET
      // /image/:source below) - upsert rather than delete+create like the
      // deals above, since it's a single row per (userId, source).
      prisma.flyerUpload.upsert({
        where: { userId_source: { userId: req.userId, source } },
        create: { userId: req.userId, source, mimeType: req.file.mimetype, data: req.file.buffer },
        update: { mimeType: req.file.mimetype, data: req.file.buffer },
      }),
    ]);
    await keepProductMatches(deals);
    await keepProductLinks({ userId: req.userId, isCurrent: true, source });

    res.status(201).json({ store: source, count: deals.length });
  } catch (err) {
    if (err instanceof ApiError) {
      if (err.status === 401 || err.status === 403) {
        console.error("Gemini authentication error:", err.message);
        return res.status(502).json(fail(req, "geminiKey"));
      }
      if (err.status === 429) {
        return res.status(429).json(fail(req, "geminiRate"));
      }
      console.error("Gemini API error:", err.status, err.message);
      return res.status(502).json(fail(req, "geminiError", { detail: err.message }));
    }
    console.error("Flyer upload failed:", err);
    res.status(500).json(fail(req, "flyerFailed"));
  }
});

// GET /api/flyers/settings - where and what the weekly auto-import reads,
// and how its last run went.
flyersRouter.get("/settings", async (req, res) => {
  res.json(serializeSettings(await getOrCreateSettings(req.userId)));
});

// PUT /api/flyers/settings { postalCode?, stores?, autoImport? }
flyersRouter.put("/settings", async (req, res) => {
  try {
    const row = await updateSettings(req.userId, req.body || {});
    res.json(serializeSettings(row));
  } catch (err) {
    if (err.status === 400) {
      return res.status(400).json(err.code === "postalCode" ? fail(req, "postalCode") : fail(req, "mustBeArray", { field: "stores" }));
    }
    throw err;
  }
});

// POST /api/flyers/import - run the Flipp import now.
// Always answers 200 with the updated settings; lastImportOk says whether
// it worked.
flyersRouter.post("/import", async (req, res) => {
  res.json(await runImportForUser(req.userId));
});

// GET /api/flyers/stores?postalCode=H2T2S3 - grocery stores with a flyer on
// Flipp near that postal code, for the store picker (and a quick check
// that Flipp can be reached at all).
flyersRouter.get("/stores", async (req, res) => {
  const postalCode = req.query.postalCode || (await getOrCreateSettings(req.userId)).postalCode;
  if (!isValidPostalCode(postalCode)) {
    return res.status(400).json(fail(req, "postalCode"));
  }
  const counted = countingFetch();
  try {
    await assertFlippNotPaused();
    const stores = await listFlippStores(postalCode, { fetchImpl: counted.fetchImpl });
    await recordFlippRequests({ kind: "stores", postalCode, calls: counted.count(), ok: true });
    res.json({ stores });
  } catch (err) {
    const status = err.code === "blocked" ? err.vars?.status : null;
    await recordFlippRequests({ kind: "stores", postalCode, calls: counted.count(), ok: false, status });
    if (err.code === "blocked") await pauseFlipp(status).catch(() => {});
    const detail = err.code ? msg(langOf(req), `flipp.${err.code}`, err.vars) : err.message;
    res.status(502).json(fail(req, "flippUnreachable", { detail }));
  }
});

// GET /api/flyers/report - what the latest imports brought in, for the
// Flyers page's import check (see lib/importReport.js).
flyersRouter.get("/report", async (req, res) => {
  const [current, history] = await Promise.all([
    currentDeals(req.userId),
    prisma.flyerDeal.findMany({
      where: { ...pastWhere(req.userId, await flyerScope(req.userId)), createdAt: { gte: new Date(Date.now() - HISTORY_WINDOW_MS) } },
      select: { id: true, store: true, source: true, item: true, matchName: true, price: true, unitPrice: true, unitBasis: true, productId: true, createdAt: true },
    }),
  ]);
  const report = buildImportReport(current, history);
  res.json({ ...report, fixable: { count: report.fixable.length, examples: report.fixable.slice(0, 8) } });
});

// POST /api/flyers/report/fix-per-lb - corrects the earlier prices the
// report found saved per item though they were per lb (and amounts off
// saved as prices); each Flipp import also does this on its own.
flyersRouter.post("/report/fix-per-lb", async (req, res) => {
  const fixed = await repairPastFlippRows(await currentDeals(req.userId));
  // Shared rows: every account's history can change.
  forgetAllDeals();
  res.json({ fixed });
});

// DELETE /api/flyers - clear every uploaded flyer's deals at once (e.g. to
// drop stale rows extracted before a matching fix, without re-uploading
// each store one at a time). The shared Flipp flyers stay saved for
// everyone; this account just stops showing them until its next import.
flyersRouter.delete("/", async (req, res) => {
  await prisma.$transaction([
    prisma.flyerDeal.deleteMany({ where: { userId: req.userId } }),
    prisma.flyerUpload.deleteMany({ where: { userId: req.userId } }),
    prisma.flyerSettings.updateMany({ where: { userId: req.userId }, data: { flyerIds: "[]" } }),
  ]);
  res.status(204).send();
});

// GET /api/flyers/image/:source - the original file behind a manually-
// uploaded flyer (see FlyerUpload above), served back as-is so the browser's
// own PDF/image viewer renders it. `:source` is user-typed free text (e.g.
// "Metro") so it's matched case-sensitively via a plain param, not an id -
// encodeURIComponent'd by the client since it can contain spaces/accents.
flyersRouter.get("/image/:source", async (req, res) => {
  const upload = await prisma.flyerUpload.findUnique({
    where: { userId_source: { userId: req.userId, source: req.params.source } },
  });
  if (!upload) return res.status(404).json(fail(req, "notFound.flyerImage"));
  res.set("Content-Type", upload.mimeType);
  res.send(upload.data);
});
