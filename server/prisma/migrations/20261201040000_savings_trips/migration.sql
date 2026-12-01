-- What each shopping trip saved (SavingsTrip). Add-only: one new table.
-- CreateTable
CREATE TABLE "SavingsTrip" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "items" JSONB NOT NULL,
    "total" DOUBLE PRECISION NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SavingsTrip_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SavingsTrip_userId_createdAt_idx" ON "SavingsTrip"("userId", "createdAt");

-- AddForeignKey
ALTER TABLE "SavingsTrip" ADD CONSTRAINT "SavingsTrip_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
