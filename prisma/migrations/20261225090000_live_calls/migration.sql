-- idempotent: safe to re-run
-- Swarmp talking on the phone: who answers, and each call it talks on.
ALTER TABLE "Linkbot" ADD COLUMN IF NOT EXISTS "calls" TEXT NOT NULL DEFAULT 'office';

CREATE TABLE IF NOT EXISTS "LiveCall" (
    "id" TEXT NOT NULL,
    "agencyId" TEXT NOT NULL,
    "pushCallId" TEXT,
    "enquiryId" TEXT,
    "phone" TEXT,
    "name" TEXT NOT NULL DEFAULT '',
    "line" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'RINGING',
    "sessionId" TEXT,
    "holder" TEXT,
    "relay" TEXT,
    "lines" JSONB NOT NULL DEFAULT '[]',
    "callerMs" INTEGER NOT NULL DEFAULT 0,
    "swarmpMs" INTEGER NOT NULL DEFAULT 0,
    "handled" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "next" TEXT,
    "followUp" TEXT,
    "summary" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "answeredAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),

    CONSTRAINT "LiveCall_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "LiveCall_sessionId_key" ON "LiveCall"("sessionId");
CREATE INDEX IF NOT EXISTS "LiveCall_agencyId_createdAt_idx" ON "LiveCall"("agencyId", "createdAt");
CREATE INDEX IF NOT EXISTS "LiveCall_enquiryId_idx" ON "LiveCall"("enquiryId");
CREATE INDEX IF NOT EXISTS "LiveCall_status_createdAt_idx" ON "LiveCall"("status", "createdAt");

DO $$ BEGIN
  ALTER TABLE "LiveCall" ADD CONSTRAINT "LiveCall_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "LiveCall" ADD CONSTRAINT "LiveCall_enquiryId_fkey" FOREIGN KEY ("enquiryId") REFERENCES "Enquiry"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
