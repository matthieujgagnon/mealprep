-- Each Flipp flyer is saved once, shared by every account, instead of once
-- per account (four accounts held the same 1,642 rows a week).

ALTER TABLE "FlyerDeal" ADD COLUMN "shared" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "FlyerDeal" ADD COLUMN "flyerId" TEXT;
ALTER TABLE "FlyerSettings" ADD COLUMN "flyerIds" TEXT NOT NULL DEFAULT '[]';

-- Past weeks' Flipp prices become one shared history: one row per store,
-- name, printed price and flyer week (weeks start Thursday 12:00 UTC, when
-- Quebec flyers turn over), the earliest copy kept. This week's rows stay
-- with their account until its next import replaces them with the shared copy.
DELETE FROM "FlyerDeal" d
USING (
  SELECT id, row_number() OVER (
    PARTITION BY store, lower(item), price, date_trunc('week', "createdAt" - interval '3 days 12 hours')
    ORDER BY "createdAt", id
  ) AS n
  FROM "FlyerDeal"
  WHERE source = 'Flipp' AND "isCurrent" = false
) dup
WHERE d.id = dup.id AND dup.n > 1;

UPDATE "FlyerDeal" SET shared = true, "userId" = NULL WHERE source = 'Flipp' AND "isCurrent" = false;

CREATE INDEX "FlyerDeal_shared_flyerId_idx" ON "FlyerDeal"("shared", "flyerId");
CREATE INDEX "FlyerDeal_shared_createdAt_idx" ON "FlyerDeal"("shared", "createdAt");
