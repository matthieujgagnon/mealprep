import express, { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { fail } from "../lib/i18n.js";
import { ACCEPTED, MAX_BYTES, canSeeProfilePhoto, profilePhotoUrl, shrinkProfilePhoto } from "../lib/profilePhoto.js";

export const profilePhotoRouter = Router();

// POST /api/profile-photo - body is the photo itself (Content-Type set to its type). The browser
// sends the square it cropped; the server shrinks it and drops what is hidden in the file
// (lib/profilePhoto.js), then replaces the person's photo. Returns { photoUrl }.
profilePhotoRouter.post("/", express.raw({ type: () => true, limit: MAX_BYTES }), async (req, res) => {
  const mimeType = String(req.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
  if (!ACCEPTED.includes(mimeType)) return res.status(415).json(fail(req, "photoType"));
  if (!Buffer.isBuffer(req.body) || req.body.length === 0) return res.status(400).json(fail(req, "photoEmpty"));
  let data;
  try {
    data = await shrinkProfilePhoto(req.body);
  } catch {
    return res.status(415).json(fail(req, "photoType"));
  }
  const saved = await prisma.profilePhoto.upsert({
    where: { userId: req.userId },
    create: { userId: req.userId, mimeType: "image/jpeg", data },
    update: { mimeType: "image/jpeg", data },
    select: { updatedAt: true },
  });
  res.status(201).json({ photoUrl: profilePhotoUrl(req.userId, saved.updatedAt) });
});

// DELETE /api/profile-photo - removes the photo for good (the row is deleted, not hidden).
profilePhotoRouter.delete("/", async (req, res) => {
  await prisma.profilePhoto.deleteMany({ where: { userId: req.userId } });
  res.status(204).send();
});

// GET /api/profile-photo/:userId - the photo, for the person, their friends and the people in a
// group with them; 404 for anyone else (the same answer as no photo, so it says nothing).
profilePhotoRouter.get("/:userId", async (req, res) => {
  const ownerId = req.params.userId;
  if (!(await canSeeProfilePhoto(req.userId, ownerId))) return res.status(404).json(fail(req, "notFound.photo"));
  const photo = await prisma.profilePhoto.findUnique({ where: { userId: ownerId } });
  if (!photo) return res.status(404).json(fail(req, "notFound.photo"));
  res.set("Content-Type", photo.mimeType);
  // The address changes with every new photo (?v=), so the browser may keep each one; private,
  // because who may see it depends on the viewer.
  res.set("Cache-Control", "private, max-age=31536000, immutable");
  res.send(photo.data);
});
