-- The Friends page: whether the friend who shared a recipe may see when you cook it. Null until asked once.
ALTER TABLE "User" ADD COLUMN "showCooking" BOOLEAN;
