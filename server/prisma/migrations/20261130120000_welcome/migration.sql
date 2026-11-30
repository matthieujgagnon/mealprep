-- The first-open choice. Add-only: one new column on "User"; nothing is dropped, renamed or rewritten.
--
-- "welcomePending" is on only for an account that has just signed up and has not yet picked how to
-- start (fill my kitchen, look around with examples, or start empty). It is off for every existing
-- account, so nobody who already uses the app sees the welcome screen.
ALTER TABLE "User" ADD COLUMN "welcomePending" BOOLEAN NOT NULL DEFAULT false;
