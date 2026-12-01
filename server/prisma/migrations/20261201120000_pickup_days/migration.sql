-- Pickup days (the account menu's "Pickup days"): the day of the week each bin goes out
-- (0 = Monday ... 6 = Sunday, null = not set), and whether the app reminds the evening before.
-- Add-only: nothing existing is changed.
ALTER TABLE "User" ADD COLUMN "pickupCompost" INTEGER;
ALTER TABLE "User" ADD COLUMN "pickupRecycling" INTEGER;
ALTER TABLE "User" ADD COLUMN "pickupGarbage" INTEGER;
ALTER TABLE "User" ADD COLUMN "pickupRemind" BOOLEAN NOT NULL DEFAULT true;
