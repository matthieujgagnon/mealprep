-- Recipes' From friends tab, shown while empty unless switched off in the account menu.
ALTER TABLE "User" ADD COLUMN "friendsTab" BOOLEAN NOT NULL DEFAULT true;
