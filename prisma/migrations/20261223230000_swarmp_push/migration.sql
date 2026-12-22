-- idempotent: safe to re-run
-- Swarmp Push (once Linkbot): calls, and who in the office wrote a text.
ALTER TABLE "Linkbot" ALTER COLUMN "name" SET DEFAULT 'Swarmp Push';
UPDATE "Linkbot" SET "name" = 'Swarmp Push' WHERE "name" = 'Linkbot';
ALTER TABLE "SmsMessage" ADD COLUMN IF NOT EXISTS "sentById" TEXT;

CREATE TABLE IF NOT EXISTS "PushCall" (
    "id" TEXT NOT NULL,
    "agencyId" TEXT NOT NULL,
    "applicantId" TEXT,
    "userId" TEXT,
    "name" TEXT NOT NULL DEFAULT '',
    "phone" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "sentById" TEXT,
    "status" TEXT NOT NULL DEFAULT 'CALLING',
    "error" TEXT,
    "heardAt" TIMESTAMP(3),
    "reply" TEXT,
    "putThroughAt" TIMESTAMP(3),
    "textIfMissed" BOOLEAN NOT NULL DEFAULT false,
    "textedAt" TIMESTAMP(3),
    "providerId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),

    CONSTRAINT "PushCall_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "PushCall_agencyId_createdAt_idx" ON "PushCall"("agencyId", "createdAt");
CREATE INDEX IF NOT EXISTS "PushCall_agencyId_phone_createdAt_idx" ON "PushCall"("agencyId", "phone", "createdAt");

DO $$ BEGIN
  ALTER TABLE "PushCall" ADD CONSTRAINT "PushCall_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
