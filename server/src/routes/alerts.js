import { Router } from "express";
import { fail } from "../lib/i18n.js";
import { addDevice, cleanDevice, pushKey, removeDevice } from "../lib/alerts.js";

// The devices that get alerts (lib/alerts.js sends them). Behind requireAuth in index.js.
export const alertsRouter = Router();

// GET /api/alerts/key - the public key a browser needs to say yes: { publicKey }.
alertsRouter.get("/key", async (req, res) => {
  res.json({ publicKey: (await pushKey()).publicKey });
});

// POST /api/alerts/devices { endpoint, keys: { p256dh, auth } } - alerts on, for this device. 204.
alertsRouter.post("/devices", async (req, res) => {
  const device = cleanDevice(req.body);
  if (!device) return res.status(400).json(fail(req, "alerts.badDevice"));
  await addDevice(req.userId, device);
  res.status(204).end();
});

// DELETE /api/alerts/devices { endpoint } - alerts off, for this device. 204.
alertsRouter.delete("/devices", async (req, res) => {
  await removeDevice(req.userId, req.body?.endpoint);
  res.status(204).end();
});
