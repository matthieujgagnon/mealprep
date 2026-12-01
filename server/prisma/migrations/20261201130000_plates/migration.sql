-- The meal maker's plates. Add-only: one new column on "Recipe"; nothing is dropped, renamed or rewritten.
--
-- "isPlate" is on only for a recipe the meal maker made (a protein, a starch and vegetables picked
-- on their own). It is off for every existing recipe, so nothing already saved changes.
ALTER TABLE "Recipe" ADD COLUMN "isPlate" BOOLEAN NOT NULL DEFAULT false;
