-- Open signup and usage events. Add-only: two new columns on "User" and one new table; nothing is
-- dropped, renamed or rewritten (the old "InviteCode" table stays, for history).
--
-- "shareUsage" is off for every existing account, so nobody is recorded until they say yes.
ALTER TABLE "User" ADD COLUMN "shareUsage" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "User" ADD COLUMN "shareUsageAt" TIMESTAMP(3);

-- One row per thing a person did, only while they share their usage. Deleted with the account.
CREATE TABLE "UsageEvent" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "detail" TEXT,
    "props" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UsageEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "UsageEvent_createdAt_idx" ON "UsageEvent"("createdAt");
CREATE INDEX "UsageEvent_userId_createdAt_idx" ON "UsageEvent"("userId", "createdAt");
CREATE INDEX "UsageEvent_name_createdAt_idx" ON "UsageEvent"("name", "createdAt");

ALTER TABLE "UsageEvent" ADD CONSTRAINT "UsageEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
