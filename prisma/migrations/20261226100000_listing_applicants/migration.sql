-- idempotent: safe to re-run
-- Applicants the office puts on a listing by hand.
CREATE TABLE IF NOT EXISTS "ListingApplicant" (
    "propertyId" TEXT NOT NULL,
    "applicantId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ListingApplicant_pkey" PRIMARY KEY ("propertyId", "applicantId")
);

CREATE INDEX IF NOT EXISTS "ListingApplicant_applicantId_idx" ON "ListingApplicant"("applicantId");

DO $$ BEGIN
  ALTER TABLE "ListingApplicant" ADD CONSTRAINT "ListingApplicant_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "ListingApplicant" ADD CONSTRAINT "ListingApplicant_applicantId_fkey" FOREIGN KEY ("applicantId") REFERENCES "Applicant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
