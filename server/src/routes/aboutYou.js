import express, { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { cleanAboutYou, hasAnswers, shouldAsk } from "../../../client/src/lib/aboutYou.js";

// "About you" (account menu › About you; rules: client/src/lib/aboutYou.js). Private: only the
// person reads or writes their own; no other route returns it (the admin's Law 25 report aside).
export const aboutYouRouter = Router();
aboutYouRouter.use(express.json());

const FIELDS = ["birthMonth", "birthDay", "birthYear", "city", "postalCode", "adults", "kids", "eats", "allergiesOk", "allergies", "allergiesOther", "cookingLevel", "favouriteStores", "heardFrom"];
const pick = (row) => (row ? Object.fromEntries(FIELDS.map((k) => [k, row[k]])) : null);

async function answer(userId) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { createdAt: true, aboutYou: true } });
  const profile = pick(user?.aboutYou) ?? cleanAboutYou({}).profile;
  const askedAt = user?.aboutYou?.askedAt ?? null;
  return { profile, askedAt, ask: shouldAsk({ createdAt: user?.createdAt, profile, askedAt }) };
}

// GET /api/about-you - the person's answers (all empty when none), and `ask`: whether Home's
// one-time card should show.
aboutYouRouter.get("/", async (req, res) => {
  res.json(await answer(req.userId));
});

// PUT /api/about-you { ...answers } - saves the whole page. What isn't understood is left empty
// (never an error); `problems` names what was typed but not understood (birthday, postalCode).
// Saving counts as answering Home's card.
aboutYouRouter.put("/", async (req, res) => {
  const { profile, problems } = cleanAboutYou(req.body || {});
  const askedAt = hasAnswers(profile) ? new Date() : undefined;
  await prisma.aboutYou.upsert({
    where: { userId: req.userId },
    create: { userId: req.userId, ...profile, ...(askedAt ? { askedAt } : {}) },
    update: { ...profile, ...(askedAt ? { askedAt } : {}) },
  });
  res.json({ ...(await answer(req.userId)), problems });
});

// POST /api/about-you/skip - Home's card: "Skip". It doesn't ask again.
aboutYouRouter.post("/skip", async (req, res) => {
  await prisma.aboutYou.upsert({ where: { userId: req.userId }, create: { userId: req.userId, askedAt: new Date() }, update: { askedAt: new Date() } });
  res.json(await answer(req.userId));
});
