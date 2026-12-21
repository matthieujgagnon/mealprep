-- CreateTable
CREATE TABLE "FlippRequest" (
    "id" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "kind" TEXT NOT NULL,
    "postalCode" TEXT NOT NULL,
    "calls" INTEGER NOT NULL,
    "itemPages" INTEGER NOT NULL DEFAULT 0,
    "reused" INTEGER NOT NULL DEFAULT 0,
    "skipped" INTEGER NOT NULL DEFAULT 0,
    "ok" BOOLEAN NOT NULL,
    "status" INTEGER,

    CONSTRAINT "FlippRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FlippRequest_at_idx" ON "FlippRequest"("at");

-- AlterTable
ALTER TABLE "AppSettings" ADD COLUMN "flippAlertsSent" TEXT NOT NULL DEFAULT '[]';
