import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { CLIENT_EVENTS, MAX_BATCH, cleanClientDetail, cleanClientProps, sharesUsage } from "../lib/usage.js";

export const usageRouter = Router();

// POST /api/usage { events: [{ name, detail?, props?, at? }] } - what the
// browser saw (screens opened, a recipe card opened, ...), sent in small
// batches (client/src/lib/usage.js). Saved only if the account shares its
// usage; names the server doesn't know are dropped, a detail that isn't a
// known screen becomes null, and props keep only numbers and yes/no (never text). Always answers 204, so the
// browser never retries or shows anything.
usageRouter.post("/", async (req, res) => {
  const events = Array.isArray(req.body?.events) ? req.body.events.slice(0, MAX_BATCH) : [];
  if (events.length && (await sharesUsage(req.userId))) {
    const now = Date.now();
    const rows = events
      .filter((event) => event && CLIENT_EVENTS.has(event.name))
      .map((event) => {
        // The time it happened in the browser, if it is within the last day.
        const at = Number(event.at);
        const createdAt = Number.isFinite(at) && at <= now && now - at < 24 * 60 * 60 * 1000 ? new Date(at) : new Date(now);
        return { userId: req.userId, name: event.name, detail: cleanClientDetail(event.detail), props: cleanClientProps(event.props) ?? undefined, createdAt };
      });
    if (rows.length) await prisma.usageEvent.createMany({ data: rows }).catch((err) => console.error("Couldn't save usage events:", err.message));
  }
  res.status(204).send();
});
