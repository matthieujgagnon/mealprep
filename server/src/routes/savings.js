import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { fail } from "../lib/i18n.js";

// The savings total (client lib/savings.js): what each "Done shopping" saved.
export const savingsRouter = Router();

const BASES = new Set(["regular", "usual", "off"]);
const MAX_ITEMS = 100;
// Far above any grocery item: a number past these is a mistake, not a saving.
const MAX_SAVED = 500;
const MAX_PAID = 2000;
// How far back GET reaches: the every-trip sheet shows four months.
const KEEP_DAYS = 130;

const money = (n, max) => (typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= max ? Math.round(n * 100) / 100 : null);
const text = (s, max) => (typeof s === "string" && s.trim() ? s.trim().slice(0, max) : null);

// A trip's items as the client's tripItems makes them: { name, store, saved,
// paid, basis }. Anything else is dropped, and an item that saved nothing.
export function cleanTripItems(items) {
  if (!Array.isArray(items)) return [];
  const out = [];
  for (const item of items.slice(0, MAX_ITEMS)) {
    if (!item || typeof item !== "object") continue;
    const name = text(item.name, 120);
    const store = text(item.store, 60);
    const saved = money(item.saved, MAX_SAVED);
    if (!name || !store || !saved) continue;
    out.push({ name, store, saved, paid: money(item.paid, MAX_PAID), basis: BASES.has(item.basis) ? item.basis : "regular" });
  }
  return out;
}

const shape = (trip) => ({ id: trip.id, createdAt: trip.createdAt, total: trip.total, items: trip.items });

// GET /api/savings - the trips of the last few months, newest first. The
// client sums them by month in the user's own time zone.
savingsRouter.get("/", async (req, res) => {
  const since = new Date(Date.now() - KEEP_DAYS * 24 * 60 * 60 * 1000);
  const trips = await prisma.savingsTrip.findMany({
    where: { userId: req.userId, createdAt: { gte: since } },
    orderBy: { createdAt: "desc" },
  });
  res.json(trips.map(shape));
});

// POST /api/savings { items } - one Done shopping's sale items. 201 with the
// trip, or 204 when nothing on it saved anything (nothing is kept).
savingsRouter.post("/", async (req, res) => {
  if (!Array.isArray(req.body?.items)) {
    return res.status(400).json(fail(req, "required", { fields: "items" }));
  }
  const items = cleanTripItems(req.body.items);
  if (items.length === 0) return res.status(204).end();
  const total = Math.round(items.reduce((sum, i) => sum + i.saved, 0) * 100) / 100;
  const trip = await prisma.savingsTrip.create({ data: { userId: req.userId, items, total } });
  res.status(201).json(shape(trip));
});

// GET /api/savings/month?since=ISO - the rest of Home's monthly report, from
// `since` (the start of the month in the person's own time zone, sent by the
// client, like the trips it sums by month): meals cooked ("I cooked this" on
// a planned meal, not a planned leftover eaten), and foods that left Inventory
// used up or tossed. Examples never count as the person's own activity.
savingsRouter.get("/month", async (req, res) => {
  const since = new Date(String(req.query.since || ""));
  const oldest = Date.now() - 40 * 24 * 60 * 60 * 1000;
  if (Number.isNaN(since.getTime()) || since.getTime() < oldest || since.getTime() > Date.now()) {
    return res.status(400).json(fail(req, "required", { fields: "since" }));
  }
  const [cooked, used] = await Promise.all([
    prisma.plannerEntry.count({ where: { userId: req.userId, isExample: false, isLeftover: false, leftoverItemId: null, cookedAt: { gte: since } } }),
    prisma.pantryConsumptionLog.groupBy({ by: ["action"], where: { userId: req.userId, createdAt: { gte: since } }, _count: { _all: true } }),
  ]);
  const count = (action) => used.find((u) => u.action === action)?._count._all || 0;
  res.json({ cooked, usedUp: count("consumed"), tossed: count("wasted") });
});
