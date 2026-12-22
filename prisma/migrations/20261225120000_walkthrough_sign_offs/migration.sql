-- idempotent: safe to re-run
-- Walkthroughs: tenants signing move-in records, and comparing them with the move-out ones.
CREATE TABLE IF NOT EXISTS "WalkthroughSignOff" (
    "id" TEXT NOT NULL,
    "agencyId" TEXT NOT NULL,
    "walkthroughId" TEXT NOT NULL,
    "tenancyId" TEXT,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "token" TEXT,
    "textedAt" TIMESTAMP(3),
    "openedAt" TIMESTAMP(3),
    "signedAt" TIMESTAMP(3),
    "signedName" TEXT,
    "notes" JSONB NOT NULL DEFAULT '[]',
    "ip" TEXT,
    "browser" TEXT,
    "seal" TEXT,
    "proof" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WalkthroughSignOff_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "WalkthroughComparison" (
    "id" TEXT NOT NULL,
    "agencyId" TEXT NOT NULL,
    "beforeId" TEXT NOT NULL,
    "afterId" TEXT NOT NULL,
    "rooms" JSONB NOT NULL DEFAULT '[]',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WalkthroughComparison_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "WalkthroughChange" (
    "id" TEXT NOT NULL,
    "comparisonId" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "what" TEXT NOT NULL,
    "beforePhotoId" TEXT,
    "beforeBox" JSONB,
    "afterPhotoId" TEXT,
    "afterBox" JSONB,
    "status" TEXT NOT NULL DEFAULT 'CONFIRMED',
    "byName" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WalkthroughChange_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "WalkthroughSignOff_token_key" ON "WalkthroughSignOff"("token");

CREATE INDEX IF NOT EXISTS "WalkthroughSignOff_agencyId_signedAt_idx" ON "WalkthroughSignOff"("agencyId", "signedAt");

CREATE INDEX IF NOT EXISTS "WalkthroughSignOff_walkthroughId_idx" ON "WalkthroughSignOff"("walkthroughId");

CREATE INDEX IF NOT EXISTS "WalkthroughSignOff_tenancyId_idx" ON "WalkthroughSignOff"("tenancyId");

CREATE INDEX IF NOT EXISTS "WalkthroughComparison_agencyId_idx" ON "WalkthroughComparison"("agencyId");

CREATE INDEX IF NOT EXISTS "WalkthroughComparison_afterId_idx" ON "WalkthroughComparison"("afterId");

CREATE UNIQUE INDEX IF NOT EXISTS "WalkthroughComparison_beforeId_afterId_key" ON "WalkthroughComparison"("beforeId", "afterId");

CREATE INDEX IF NOT EXISTS "WalkthroughChange_comparisonId_roomId_idx" ON "WalkthroughChange"("comparisonId", "roomId");

DO $$ BEGIN
  ALTER TABLE "WalkthroughSignOff" ADD CONSTRAINT "WalkthroughSignOff_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "WalkthroughSignOff" ADD CONSTRAINT "WalkthroughSignOff_walkthroughId_fkey" FOREIGN KEY ("walkthroughId") REFERENCES "Walkthrough"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "WalkthroughSignOff" ADD CONSTRAINT "WalkthroughSignOff_tenancyId_fkey" FOREIGN KEY ("tenancyId") REFERENCES "Tenancy"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "WalkthroughComparison" ADD CONSTRAINT "WalkthroughComparison_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "WalkthroughComparison" ADD CONSTRAINT "WalkthroughComparison_beforeId_fkey" FOREIGN KEY ("beforeId") REFERENCES "Walkthrough"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "WalkthroughComparison" ADD CONSTRAINT "WalkthroughComparison_afterId_fkey" FOREIGN KEY ("afterId") REFERENCES "Walkthrough"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "WalkthroughChange" ADD CONSTRAINT "WalkthroughChange_comparisonId_fkey" FOREIGN KEY ("comparisonId") REFERENCES "WalkthroughComparison"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
