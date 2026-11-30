-- The product database (ProductMatch): every flyer item name seen and its product group. Add-only: one new table.
-- CreateTable
CREATE TABLE "ProductMatch" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'rule',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductMatch_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ProductMatch_name_key" ON "ProductMatch"("name");

-- CreateIndex
CREATE INDEX "ProductMatch_groupId_idx" ON "ProductMatch"("groupId");
