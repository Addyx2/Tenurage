-- idempotent: safe to re-run
-- Paying for a plan by PayPal, a month at a time, until Stripe is set up.
ALTER TABLE "Agency" ADD COLUMN IF NOT EXISTS "paidUntil" TIMESTAMP(3);
ALTER TABLE "Agency" ADD COLUMN IF NOT EXISTS "payTold" TEXT;

CREATE TABLE IF NOT EXISTS "PlanPayment" (
    "id" TEXT NOT NULL,
    "agencyId" TEXT NOT NULL,
    "plan" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "pence" INTEGER NOT NULL,
    "share" DOUBLE PRECISION NOT NULL,
    "until" TIMESTAMP(3) NOT NULL,
    "voucher" TEXT,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "confirmedAt" TIMESTAMP(3),
    "confirmedById" TEXT,

    CONSTRAINT "PlanPayment_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "PlanPayment_agencyId_confirmedAt_idx" ON "PlanPayment"("agencyId", "confirmedAt");

DO $$ BEGIN
  ALTER TABLE "PlanPayment" ADD CONSTRAINT "PlanPayment_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
