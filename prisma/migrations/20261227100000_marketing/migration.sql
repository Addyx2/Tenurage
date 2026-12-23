-- idempotent: safe to re-run
-- When and how someone agreed to marketing texts, on every record of theirs. Nobody has until it's recorded.
ALTER TABLE "Applicant" ADD COLUMN IF NOT EXISTS "marketingAt" TIMESTAMP(3), ADD COLUMN IF NOT EXISTS "marketingHow" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Tenancy" ADD COLUMN IF NOT EXISTS "marketingAt" TIMESTAMP(3), ADD COLUMN IF NOT EXISTS "marketingHow" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Landlord" ADD COLUMN IF NOT EXISTS "marketingAt" TIMESTAMP(3), ADD COLUMN IF NOT EXISTS "marketingHow" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Partner" ADD COLUMN IF NOT EXISTS "marketingAt" TIMESTAMP(3), ADD COLUMN IF NOT EXISTS "marketingHow" TEXT NOT NULL DEFAULT '';
