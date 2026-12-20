-- Feedback can carry a screenshot the person chose to add (Dec 20 2026).
-- Add-only: one new table, nothing existing changes. One row per feedback at most,
-- deleted with its feedback (and so with the account) and after 90 days.
CREATE TABLE "FeedbackScreenshot" (
    "feedbackId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "body" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FeedbackScreenshot_pkey" PRIMARY KEY ("feedbackId")
);

CREATE INDEX "FeedbackScreenshot_createdAt_idx" ON "FeedbackScreenshot"("createdAt");

ALTER TABLE "FeedbackScreenshot" ADD CONSTRAINT "FeedbackScreenshot_feedbackId_fkey" FOREIGN KEY ("feedbackId") REFERENCES "Feedback"("id") ON DELETE CASCADE ON UPDATE CASCADE;
