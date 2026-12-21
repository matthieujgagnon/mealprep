-- Edit item on the grocery list: your own name for a row and a short note. Both optional.
ALTER TABLE "GroceryItemOverride" ADD COLUMN "name" TEXT;
ALTER TABLE "GroceryItemOverride" ADD COLUMN "note" TEXT;
