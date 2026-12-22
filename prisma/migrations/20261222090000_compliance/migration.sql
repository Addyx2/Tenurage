-- idempotent: safe to re-run
-- Compliance: certificates, licences, tests and memberships, and each property's region.
ALTER TABLE "Property" ADD COLUMN IF NOT EXISTS "region" TEXT;

CREATE TABLE IF NOT EXISTS "ComplianceRecord" (
    "id" TEXT NOT NULL,
    "agencyId" TEXT NOT NULL,
    "propertyId" TEXT,
    "kind" TEXT NOT NULL,
    "notNeeded" BOOLEAN NOT NULL DEFAULT false,
    "issuedOn" DATE,
    "expiresOn" DATE,
    "rating" TEXT,
    "exemptUntil" DATE,
    "reference" TEXT NOT NULL DEFAULT '',
    "link" TEXT,
    "notes" TEXT NOT NULL DEFAULT '',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ComplianceRecord_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "ComplianceRecord_agencyId_kind_idx" ON "ComplianceRecord"("agencyId", "kind");
CREATE INDEX IF NOT EXISTS "ComplianceRecord_propertyId_idx" ON "ComplianceRecord"("propertyId");

DO $$ BEGIN
  ALTER TABLE "ComplianceRecord" ADD CONSTRAINT "ComplianceRecord_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "ComplianceRecord" ADD CONSTRAINT "ComplianceRecord_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
