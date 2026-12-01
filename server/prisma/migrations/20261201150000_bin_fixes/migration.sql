-- "What goes where": the account's own corrections to where a kind of food or packaging goes
-- ({ "food:meat": "garbage" }), for a town whose rules differ from the app's table. null = none.
-- Add-only: nothing existing is changed.
ALTER TABLE "User" ADD COLUMN "binFixes" JSONB;
