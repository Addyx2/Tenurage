-- idempotent: safe to re-run
-- Legals: landlords, who owns each property, the agency's agreements with them, and other legal records.
CREATE TABLE IF NOT EXISTS "Landlord" (
    "id" TEXT NOT NULL,
    "agencyId" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'PERSON',
    "name" TEXT NOT NULL,
    "companyNumber" TEXT,
    "contact" TEXT NOT NULL DEFAULT '',
    "phone" TEXT,
    "email" TEXT,
    "address" TEXT NOT NULL DEFAULT '',
    "abroad" BOOLEAN NOT NULL DEFAULT false,
    "taxApproval" TEXT NOT NULL DEFAULT '',
    "identityOn" DATE,
    "notes" TEXT NOT NULL DEFAULT '',
    "archivedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Landlord_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "Ownership" (
    "id" TEXT NOT NULL,
    "agencyId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "tenure" TEXT,
    "held" TEXT NOT NULL DEFAULT 'SOLE',
    "titleNumber" TEXT NOT NULL DEFAULT '',
    "provedOn" DATE,
    "leaseEndsOn" DATE,
    "freeholder" TEXT NOT NULL DEFAULT '',
    "lenderConsent" TEXT,
    "freeholderConsent" TEXT,
    "link" TEXT,
    "notes" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Ownership_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "OwnershipShare" (
    "ownershipId" TEXT NOT NULL,
    "landlordId" TEXT NOT NULL,
    "shareBp" INTEGER NOT NULL,

    CONSTRAINT "OwnershipShare_pkey" PRIMARY KEY ("ownershipId","landlordId")
);

CREATE TABLE IF NOT EXISTS "Agreement" (
    "id" TEXT NOT NULL,
    "agencyId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "landlordId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "signedOn" DATE,
    "signedAway" BOOLEAN NOT NULL DEFAULT false,
    "startOn" DATE NOT NULL,
    "fixedUntil" DATE,
    "noticeDays" INTEGER,
    "endedOn" DATE,
    "feeBp" INTEGER,
    "feePence" INTEGER,
    "repairLimitPence" INTEGER,
    "link" TEXT,
    "notes" TEXT NOT NULL DEFAULT '',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Agreement_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "LegalMatter" (
    "id" TEXT NOT NULL,
    "agencyId" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'other',
    "title" TEXT NOT NULL,
    "propertyId" TEXT,
    "landlordId" TEXT,
    "nextOn" DATE,
    "nextWhat" TEXT NOT NULL DEFAULT '',
    "reference" TEXT NOT NULL DEFAULT '',
    "link" TEXT,
    "notes" TEXT NOT NULL DEFAULT '',
    "closedOn" DATE,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LegalMatter_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "Landlord_agencyId_archivedAt_idx" ON "Landlord"("agencyId", "archivedAt");

CREATE UNIQUE INDEX IF NOT EXISTS "Ownership_propertyId_key" ON "Ownership"("propertyId");

CREATE INDEX IF NOT EXISTS "Ownership_agencyId_idx" ON "Ownership"("agencyId");

CREATE INDEX IF NOT EXISTS "OwnershipShare_landlordId_idx" ON "OwnershipShare"("landlordId");

CREATE INDEX IF NOT EXISTS "Agreement_agencyId_endedOn_idx" ON "Agreement"("agencyId", "endedOn");

CREATE INDEX IF NOT EXISTS "Agreement_propertyId_idx" ON "Agreement"("propertyId");

CREATE INDEX IF NOT EXISTS "Agreement_landlordId_idx" ON "Agreement"("landlordId");

CREATE INDEX IF NOT EXISTS "LegalMatter_agencyId_closedOn_idx" ON "LegalMatter"("agencyId", "closedOn");

DO $$ BEGIN
  ALTER TABLE "Landlord" ADD CONSTRAINT "Landlord_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "Ownership" ADD CONSTRAINT "Ownership_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "Ownership" ADD CONSTRAINT "Ownership_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "OwnershipShare" ADD CONSTRAINT "OwnershipShare_ownershipId_fkey" FOREIGN KEY ("ownershipId") REFERENCES "Ownership"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "OwnershipShare" ADD CONSTRAINT "OwnershipShare_landlordId_fkey" FOREIGN KEY ("landlordId") REFERENCES "Landlord"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "Agreement" ADD CONSTRAINT "Agreement_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "Agreement" ADD CONSTRAINT "Agreement_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "Agreement" ADD CONSTRAINT "Agreement_landlordId_fkey" FOREIGN KEY ("landlordId") REFERENCES "Landlord"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "LegalMatter" ADD CONSTRAINT "LegalMatter_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "LegalMatter" ADD CONSTRAINT "LegalMatter_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "LegalMatter" ADD CONSTRAINT "LegalMatter_landlordId_fkey" FOREIGN KEY ("landlordId") REFERENCES "Landlord"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
