-- Feedback reports say what happened, not only where (Dec 18 2026).
-- Add-only: two new nullable columns on Feedback, no default, so every existing row
-- stays as it is (both null). "expected" is the optional "What did you expect to
-- happen?" box; "trail" is the last steps, problems and what was open, as the person
-- chose to send it. The trail is set back to null after 90 days (the message stays).
ALTER TABLE "Feedback" ADD COLUMN "expected" TEXT;
ALTER TABLE "Feedback" ADD COLUMN "trail" JSONB;
