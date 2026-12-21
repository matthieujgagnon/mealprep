import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { fail } from "../lib/i18n.js";

export const groceryItemOverridesRouter = Router();

// GET /api/grocery-item-overrides - the removed rows, custom quantities, names
// and notes, and rows put back on the list (see GroceryItemOverride).
groceryItemOverridesRouter.get("/", async (req, res) => {
  const overrides = await prisma.groceryItemOverride.findMany({
    where: { userId: req.userId },
  });
  res.json(overrides);
});

// PUT /api/grocery-item-overrides { key, quantity?, name?, note?, removed?, hidden?, keep? }
// Only the fields sent change. A row left with no custom quantity, name or
// note, not removed and not put back on the list is deleted, so "reset" and
// "restore" leave nothing behind.
// Responds with the override, or null once there's nothing left of it.
groceryItemOverridesRouter.put("/", async (req, res) => {
  const { key } = req.body;
  if (!key) return res.status(400).json(fail(req, "required", { fields: "key" }));

  const data = {};
  if ("quantity" in req.body) {
    const q = typeof req.body.quantity === "string" ? req.body.quantity.trim() : "";
    data.quantity = q ? q.slice(0, 60) : null;
  }
  const text = (field, max) => {
    if (!(field in req.body)) return;
    const v = typeof req.body[field] === "string" ? req.body[field].trim().replace(/\s+/g, " ") : "";
    data[field] = v ? v.slice(0, max) : null;
  };
  text("name", 80);
  text("note", 120);
  if ("removed" in req.body) data.removed = !!req.body.removed;
  if ("hidden" in req.body) data.hidden = !!req.body.hidden;
  if ("keep" in req.body) data.keep = !!req.body.keep;
  if (data.removed === false) data.hidden = false; // put back = visible again

  const where = { userId_key: { userId: req.userId, key } };
  const saved = await prisma.groceryItemOverride.upsert({
    where,
    create: { userId: req.userId, key, ...data },
    update: data,
  });
  if (!saved.quantity && !saved.name && !saved.note && !saved.removed && !saved.keep) {
    await prisma.groceryItemOverride.delete({ where });
    return res.json(null);
  }
  res.json(saved);
});

// POST /api/grocery-item-overrides/clear { keys } - forgets everything saved
// about these rows. The list calls it for rows whose meals have all left the
// plan: a removal lasts only as long as the meals that need the item.
groceryItemOverridesRouter.post("/clear", async (req, res) => {
  const { keys } = req.body;
  if (!Array.isArray(keys)) return res.status(400).json(fail(req, "required", { fields: "keys" }));
  const names = keys.filter((k) => typeof k === "string" && k && !k.startsWith("extra-"));
  await prisma.groceryItemOverride.deleteMany({ where: { userId: req.userId, key: { in: names } } });
  res.status(204).send();
});
