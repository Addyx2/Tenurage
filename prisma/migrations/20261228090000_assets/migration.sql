-- idempotent: safe to re-run
-- Assets under each property, with their history, and the insurance to set beside them.
-- AlterTable
ALTER TABLE "Repair" ADD COLUMN IF NOT EXISTS "assetId" TEXT;

-- AlterTable
ALTER TABLE "WalkthroughItem" ADD COLUMN IF NOT EXISTS "assetId" TEXT,
ADD COLUMN IF NOT EXISTS "notAsset" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE IF NOT EXISTS "Asset" (
    "id" TEXT NOT NULL,
    "agencyId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'other',
    "room" TEXT NOT NULL DEFAULT '',
    "brand" TEXT NOT NULL DEFAULT '',
    "model" TEXT NOT NULL DEFAULT '',
    "serial" TEXT NOT NULL DEFAULT '',
    "condition" TEXT NOT NULL DEFAULT '',
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "belongsTo" TEXT NOT NULL DEFAULT 'landlord',
    "fixed" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'HERE',
    "goneOn" DATE,
    "boughtOn" DATE,
    "warrantyUntil" DATE,
    "serviceDueOn" DATE,
    "details" TEXT NOT NULL DEFAULT '',
    "link" TEXT,
    "photoFileId" TEXT,
    "lifeYears" INTEGER,
    "lifeFrom" TEXT NOT NULL DEFAULT '',
    "pricePence" INTEGER,
    "priceSource" TEXT,
    "priceUrl" TEXT,
    "priceTitle" TEXT,
    "priceShop" TEXT,
    "priceCheckedAt" TIMESTAMP(3),
    "found" JSONB,
    "lookedAt" TIMESTAMP(3),
    "recalls" JSONB NOT NULL DEFAULT '[]',
    "recallOpen" BOOLEAN NOT NULL DEFAULT false,
    "recallsAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Asset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "AssetNote" (
    "id" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "byName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AssetNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "PropertyCover" (
    "id" TEXT NOT NULL,
    "agencyId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "insurer" TEXT NOT NULL DEFAULT '',
    "policyNumber" TEXT NOT NULL DEFAULT '',
    "contentsPence" INTEGER,
    "buildingsPence" INTEGER,
    "renewsOn" DATE,
    "link" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PropertyCover_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Asset_agencyId_status_idx" ON "Asset"("agencyId", "status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Asset_propertyId_status_idx" ON "Asset"("propertyId", "status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AssetNote_assetId_createdAt_idx" ON "AssetNote"("assetId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "PropertyCover_propertyId_key" ON "PropertyCover"("propertyId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "PropertyCover_agencyId_idx" ON "PropertyCover"("agencyId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Repair_assetId_idx" ON "Repair"("assetId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "WalkthroughItem_assetId_idx" ON "WalkthroughItem"("assetId");

-- AddForeignKey
ALTER TABLE "WalkthroughItem" DROP CONSTRAINT IF EXISTS "WalkthroughItem_assetId_fkey";
ALTER TABLE "WalkthroughItem" ADD CONSTRAINT "WalkthroughItem_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Asset" DROP CONSTRAINT IF EXISTS "Asset_agencyId_fkey";
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Asset" DROP CONSTRAINT IF EXISTS "Asset_propertyId_fkey";
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssetNote" DROP CONSTRAINT IF EXISTS "AssetNote_assetId_fkey";
ALTER TABLE "AssetNote" ADD CONSTRAINT "AssetNote_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PropertyCover" DROP CONSTRAINT IF EXISTS "PropertyCover_agencyId_fkey";
ALTER TABLE "PropertyCover" ADD CONSTRAINT "PropertyCover_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PropertyCover" DROP CONSTRAINT IF EXISTS "PropertyCover_propertyId_fkey";
ALTER TABLE "PropertyCover" ADD CONSTRAINT "PropertyCover_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Repair" DROP CONSTRAINT IF EXISTS "Repair_assetId_fkey";
ALTER TABLE "Repair" ADD CONSTRAINT "Repair_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE SET NULL ON UPDATE CASCADE;
