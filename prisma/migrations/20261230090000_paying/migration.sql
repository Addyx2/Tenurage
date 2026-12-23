-- idempotent: safe to re-run
-- Paying for a plan through Stripe, and what each month's meter came to.
ALTER TABLE "Agency" ADD COLUMN IF NOT EXISTS "stripeCustomerId" TEXT;
ALTER TABLE "Agency" ADD COLUMN IF NOT EXISTS "stripeSubId" TEXT;
ALTER TABLE "Agency" ADD COLUMN IF NOT EXISTS "payState" TEXT;
ALTER TABLE "Agency" ADD COLUMN IF NOT EXISTS "payDue" TIMESTAMP(3);
ALTER TABLE "Agency" ADD COLUMN IF NOT EXISTS "payEnds" TIMESTAMP(3);
ALTER TABLE "Agency" ADD COLUMN IF NOT EXISTS "paidFrom" TIMESTAMP(3);
ALTER TABLE "Agency" ADD COLUMN IF NOT EXISTS "nextPlan" TEXT;
ALTER TABLE "Agency" ADD COLUMN IF NOT EXISTS "nextPlanFrom" TIMESTAMP(3);
ALTER TABLE "Agency" ADD COLUMN IF NOT EXISTS "creditsMonth" TEXT;
ALTER TABLE "Agency" ADD COLUMN IF NOT EXISTS "creditsGiven" INTEGER;
ALTER TABLE "Agency" ADD COLUMN IF NOT EXISTS "freeUntil" TIMESTAMP(3);
ALTER TABLE "Agency" ADD COLUMN IF NOT EXISTS "voucher" JSONB;
CREATE UNIQUE INDEX IF NOT EXISTS "Agency_stripeCustomerId_key" ON "Agency"("stripeCustomerId");

CREATE TABLE IF NOT EXISTS "MeterBill" (
    "agencyId" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "pence" INTEGER NOT NULL,
    "itemId" TEXT,
    "billedAt" TIMESTAMP(3),

    CONSTRAINT "MeterBill_pkey" PRIMARY KEY ("agencyId", "month")
);

DO $$ BEGIN
  ALTER TABLE "MeterBill" ADD CONSTRAINT "MeterBill_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
