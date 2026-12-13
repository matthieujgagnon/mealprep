-- Products: one row per real product (brand + group + size + words), and
-- each flyer line linked to its product. Add-only: the lines are linked by
-- the server at start-up (lib/productLinks.js), nothing existing changes.
CREATE TABLE "Product" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "brandId" TEXT,
    "groupId" TEXT NOT NULL,
    "grams" INTEGER,
    "ml" INTEGER,
    "count" INTEGER,
    "words" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Product_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Product_key_key" ON "Product"("key");

ALTER TABLE "FlyerDeal" ADD COLUMN "productId" TEXT;
CREATE INDEX "FlyerDeal_productId_idx" ON "FlyerDeal"("productId");
ALTER TABLE "FlyerDeal" ADD CONSTRAINT "FlyerDeal_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE;
