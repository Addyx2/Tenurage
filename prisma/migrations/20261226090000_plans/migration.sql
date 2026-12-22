-- idempotent: safe to re-run
-- Plans, and the credits each agency's Swarmp work is paid from.
-- Agencies already here get Ultra, so nothing they use is taken away. New ones start on Solo.
ALTER TABLE "Agency" ADD COLUMN IF NOT EXISTS "plan" TEXT NOT NULL DEFAULT 'ultra';
ALTER TABLE "Agency" ALTER COLUMN "plan" SET DEFAULT 'solo';
ALTER TABLE "Agency" ADD COLUMN IF NOT EXISTS "meterLimit" INTEGER;
ALTER TABLE "Agency" ADD COLUMN IF NOT EXISTS "creditsTold" TEXT;

ALTER TABLE "LiveCall" ADD COLUMN IF NOT EXISTS "handedAt" TIMESTAMP(3);

CREATE TABLE IF NOT EXISTS "CreditUse" (
    "agencyId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "kind" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "times" INTEGER NOT NULL,

    CONSTRAINT "CreditUse_pkey" PRIMARY KEY ("agencyId", "day", "kind")
);

DO $$ BEGIN
  ALTER TABLE "CreditUse" ADD CONSTRAINT "CreditUse_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
