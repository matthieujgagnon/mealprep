-- To sort (Flyers step 3): Matt's answers for flyer lines the rules can't read.
ALTER TABLE "ProductMatch" ADD COLUMN "sortedAt" TIMESTAMP(3);
ALTER TABLE "ProductMatch" ADD COLUMN "label" JSONB;
ALTER TABLE "ProductMatch" ADD COLUMN "parts" JSONB;
