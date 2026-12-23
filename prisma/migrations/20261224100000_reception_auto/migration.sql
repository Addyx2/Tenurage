-- idempotent: safe to re-run
-- Swarmp picks up enquiries itself: it answers, books and hands over.
ALTER TABLE "Enquiry" ADD COLUMN IF NOT EXISTS "auto" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Enquiry" ADD COLUMN IF NOT EXISTS "nextAt" TIMESTAMP(3);
ALTER TABLE "Enquiry" ADD COLUMN IF NOT EXISTS "outcome" TEXT;
ALTER TABLE "Enquiry" ADD COLUMN IF NOT EXISTS "outcomeHref" TEXT;
CREATE INDEX IF NOT EXISTS "Enquiry_nextAt_idx" ON "Enquiry"("nextAt");
ALTER TABLE "Linkbot" ADD COLUMN IF NOT EXISTS "reception" TEXT NOT NULL DEFAULT 'approve';
