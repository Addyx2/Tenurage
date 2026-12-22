-- idempotent: safe to re-run
-- Maintenance: repairs and their history. Disposition: offers through to let or sold.
-- Legals: tenancies, and the notices given on them.
CREATE TABLE IF NOT EXISTS "Repair" (
    "id" TEXT NOT NULL,
    "agencyId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "details" TEXT NOT NULL DEFAULT '',
    "urgency" TEXT NOT NULL DEFAULT 'ROUTINE',
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "reporterName" TEXT NOT NULL DEFAULT '',
    "reporterPhone" TEXT,
    "reporterEmail" TEXT,
    "partnerId" TEXT,
    "assigneeId" TEXT,
    "visitAt" TIMESTAMP(3),
    "costPence" INTEGER,
    "enquiryId" TEXT,
    "createdById" TEXT,
    "doneAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Repair_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "RepairNote" (
    "id" TEXT NOT NULL,
    "repairId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "byName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RepairNote_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "Deal" (
    "id" TEXT NOT NULL,
    "agencyId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "applicantId" TEXT,
    "market" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "email" TEXT,
    "amount" INTEGER NOT NULL,
    "conditions" TEXT NOT NULL DEFAULT '',
    "stage" TEXT NOT NULL DEFAULT 'OFFERED',
    "offeredOn" DATE NOT NULL,
    "toldOn" DATE,
    "acceptedOn" DATE,
    "closedOn" DATE,
    "closedNote" TEXT NOT NULL DEFAULT '',
    "steps" JSONB NOT NULL DEFAULT '{}',
    "enquiryId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Deal_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "Tenancy" (
    "id" TEXT NOT NULL,
    "agencyId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "dealId" TEXT,
    "tenants" TEXT NOT NULL,
    "phone" TEXT,
    "email" TEXT,
    "rent" INTEGER NOT NULL,
    "rentDay" INTEGER NOT NULL DEFAULT 1,
    "rentChangedOn" DATE,
    "startOn" DATE NOT NULL,
    "endOn" DATE,
    "rightToRentOn" DATE,
    "rightToRentUntil" DATE,
    "termsOn" DATE,
    "depositPence" INTEGER,
    "depositOn" DATE,
    "protectedOn" DATE,
    "depositScheme" TEXT NOT NULL DEFAULT '',
    "depositInfoOn" DATE,
    "link" TEXT,
    "notes" TEXT NOT NULL DEFAULT '',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Tenancy_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "LegalNotice" (
    "id" TEXT NOT NULL,
    "agencyId" TEXT NOT NULL,
    "tenancyId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "grounds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "newRent" INTEGER,
    "servedOn" DATE NOT NULL,
    "effectiveOn" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "link" TEXT,
    "notes" TEXT NOT NULL DEFAULT '',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LegalNotice_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "Repair_agencyId_status_idx" ON "Repair"("agencyId", "status");

CREATE INDEX IF NOT EXISTS "Repair_propertyId_idx" ON "Repair"("propertyId");

CREATE INDEX IF NOT EXISTS "Repair_enquiryId_idx" ON "Repair"("enquiryId");

CREATE INDEX IF NOT EXISTS "RepairNote_repairId_createdAt_idx" ON "RepairNote"("repairId", "createdAt");

CREATE INDEX IF NOT EXISTS "Deal_agencyId_stage_idx" ON "Deal"("agencyId", "stage");

CREATE INDEX IF NOT EXISTS "Deal_propertyId_idx" ON "Deal"("propertyId");

CREATE INDEX IF NOT EXISTS "Deal_enquiryId_idx" ON "Deal"("enquiryId");

CREATE UNIQUE INDEX IF NOT EXISTS "Tenancy_dealId_key" ON "Tenancy"("dealId");

CREATE INDEX IF NOT EXISTS "Tenancy_agencyId_endOn_idx" ON "Tenancy"("agencyId", "endOn");

CREATE INDEX IF NOT EXISTS "Tenancy_propertyId_idx" ON "Tenancy"("propertyId");

CREATE INDEX IF NOT EXISTS "LegalNotice_agencyId_status_idx" ON "LegalNotice"("agencyId", "status");

CREATE INDEX IF NOT EXISTS "LegalNotice_tenancyId_idx" ON "LegalNotice"("tenancyId");

DO $$ BEGIN
  ALTER TABLE "Repair" ADD CONSTRAINT "Repair_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "Repair" ADD CONSTRAINT "Repair_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "Repair" ADD CONSTRAINT "Repair_partnerId_fkey" FOREIGN KEY ("partnerId") REFERENCES "Partner"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "Repair" ADD CONSTRAINT "Repair_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "RepairNote" ADD CONSTRAINT "RepairNote_repairId_fkey" FOREIGN KEY ("repairId") REFERENCES "Repair"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "Deal" ADD CONSTRAINT "Deal_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "Deal" ADD CONSTRAINT "Deal_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "Deal" ADD CONSTRAINT "Deal_applicantId_fkey" FOREIGN KEY ("applicantId") REFERENCES "Applicant"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "Tenancy" ADD CONSTRAINT "Tenancy_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "Tenancy" ADD CONSTRAINT "Tenancy_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "Tenancy" ADD CONSTRAINT "Tenancy_dealId_fkey" FOREIGN KEY ("dealId") REFERENCES "Deal"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "LegalNotice" ADD CONSTRAINT "LegalNotice_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "LegalNotice" ADD CONSTRAINT "LegalNotice_tenancyId_fkey" FOREIGN KEY ("tenancyId") REFERENCES "Tenancy"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
