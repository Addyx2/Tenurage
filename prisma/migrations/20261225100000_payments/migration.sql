-- idempotent: safe to re-run
-- Payments: read-only bank links, the money that came in, the rent owed, and messages about late rent.
CREATE TABLE IF NOT EXISTS "PaymentSettings" (
    "agencyId" TEXT NOT NULL,
    "trackFrom" DATE NOT NULL,
    "firstDays" INTEGER NOT NULL DEFAULT 3,
    "secondDays" INTEGER NOT NULL DEFAULT 8,
    "autoTenants" BOOLEAN NOT NULL DEFAULT false,
    "autoLandlords" BOOLEAN NOT NULL DEFAULT false,
    "checkedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PaymentSettings_pkey" PRIMARY KEY ("agencyId")
);

CREATE TABLE IF NOT EXISTS "BankLink" (
    "id" TEXT NOT NULL,
    "agencyId" TEXT NOT NULL,
    "bankId" TEXT NOT NULL,
    "bankName" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "state" TEXT NOT NULL,
    "consentId" TEXT,
    "secrets" TEXT,
    "confirmBy" TIMESTAMP(3),
    "lastError" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BankLink_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "BankAccount" (
    "id" TEXT NOT NULL,
    "agencyId" TEXT NOT NULL,
    "linkId" TEXT,
    "externalId" TEXT,
    "name" TEXT NOT NULL,
    "last4" TEXT NOT NULL DEFAULT '',
    "followed" BOOLEAN NOT NULL DEFAULT true,
    "checkedTo" DATE,
    "readFrom" DATE,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BankAccount_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "BankPayment" (
    "id" TEXT NOT NULL,
    "agencyId" TEXT NOT NULL,
    "accountId" TEXT,
    "key" TEXT NOT NULL,
    "receivedOn" DATE NOT NULL,
    "amountPence" INTEGER NOT NULL,
    "payer" TEXT NOT NULL DEFAULT '',
    "reference" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'NEW',
    "tenancyId" TEXT,
    "matchedBy" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BankPayment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "RentCharge" (
    "id" TEXT NOT NULL,
    "agencyId" TEXT NOT NULL,
    "tenancyId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'RENT',
    "label" TEXT NOT NULL DEFAULT 'Rent',
    "dueOn" DATE NOT NULL,
    "amountPence" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RentCharge_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "RentMessage" (
    "id" TEXT NOT NULL,
    "agencyId" TEXT NOT NULL,
    "tenancyId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "audience" TEXT NOT NULL,
    "landlordId" TEXT,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "body" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'READY',
    "error" TEXT,
    "sentBy" TEXT NOT NULL DEFAULT '',
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RentMessage_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "RentPause" (
    "tenancyId" TEXT NOT NULL,
    "agencyId" TEXT NOT NULL,
    "until" DATE,
    "reason" TEXT NOT NULL,
    "byName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RentPause_pkey" PRIMARY KEY ("tenancyId")
);

CREATE INDEX IF NOT EXISTS "PaymentSettings_checkedAt_idx" ON "PaymentSettings"("checkedAt");
CREATE UNIQUE INDEX IF NOT EXISTS "BankLink_state_key" ON "BankLink"("state");

CREATE INDEX IF NOT EXISTS "BankLink_agencyId_idx" ON "BankLink"("agencyId");
CREATE INDEX IF NOT EXISTS "BankAccount_agencyId_idx" ON "BankAccount"("agencyId");

CREATE UNIQUE INDEX IF NOT EXISTS "BankAccount_linkId_externalId_key" ON "BankAccount"("linkId", "externalId");
CREATE INDEX IF NOT EXISTS "BankPayment_agencyId_status_receivedOn_idx" ON "BankPayment"("agencyId", "status", "receivedOn");

CREATE INDEX IF NOT EXISTS "BankPayment_tenancyId_idx" ON "BankPayment"("tenancyId");
CREATE UNIQUE INDEX IF NOT EXISTS "BankPayment_agencyId_key_key" ON "BankPayment"("agencyId", "key");

CREATE INDEX IF NOT EXISTS "RentCharge_agencyId_dueOn_idx" ON "RentCharge"("agencyId", "dueOn");
CREATE UNIQUE INDEX IF NOT EXISTS "RentCharge_tenancyId_key_key" ON "RentCharge"("tenancyId", "key");

CREATE INDEX IF NOT EXISTS "RentMessage_agencyId_status_idx" ON "RentMessage"("agencyId", "status");
CREATE UNIQUE INDEX IF NOT EXISTS "RentMessage_tenancyId_key_key" ON "RentMessage"("tenancyId", "key");

CREATE INDEX IF NOT EXISTS "RentPause_agencyId_idx" ON "RentPause"("agencyId");

DO $$ BEGIN
  ALTER TABLE "PaymentSettings" ADD CONSTRAINT "PaymentSettings_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "BankLink" ADD CONSTRAINT "BankLink_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "BankAccount" ADD CONSTRAINT "BankAccount_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "BankAccount" ADD CONSTRAINT "BankAccount_linkId_fkey" FOREIGN KEY ("linkId") REFERENCES "BankLink"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "BankPayment" ADD CONSTRAINT "BankPayment_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "BankPayment" ADD CONSTRAINT "BankPayment_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "BankAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "BankPayment" ADD CONSTRAINT "BankPayment_tenancyId_fkey" FOREIGN KEY ("tenancyId") REFERENCES "Tenancy"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "RentCharge" ADD CONSTRAINT "RentCharge_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "RentCharge" ADD CONSTRAINT "RentCharge_tenancyId_fkey" FOREIGN KEY ("tenancyId") REFERENCES "Tenancy"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "RentMessage" ADD CONSTRAINT "RentMessage_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "RentMessage" ADD CONSTRAINT "RentMessage_tenancyId_fkey" FOREIGN KEY ("tenancyId") REFERENCES "Tenancy"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "RentMessage" ADD CONSTRAINT "RentMessage_landlordId_fkey" FOREIGN KEY ("landlordId") REFERENCES "Landlord"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "RentPause" ADD CONSTRAINT "RentPause_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "RentPause" ADD CONSTRAINT "RentPause_tenancyId_fkey" FOREIGN KEY ("tenancyId") REFERENCES "Tenancy"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
