-- idempotent: safe to re-run
-- Walkthroughs: rooms photographed live and shown in 3D, with the items in them and their prices.
CREATE TABLE IF NOT EXISTS "Walkthrough" (
    "id" TEXT NOT NULL,
    "agencyId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "createdById" TEXT,
    "byName" TEXT NOT NULL,
    "lat" DOUBLE PRECISION,
    "lng" DOUBLE PRECISION,
    "lockedAt" TIMESTAMP(3),
    "lockedBy" TEXT,
    "seal" TEXT,
    "shareToken" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Walkthrough_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "WalkthroughRoom" (
    "id" TEXT NOT NULL,
    "walkthroughId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "doneAt" TIMESTAMP(3),
    "plan" JSONB NOT NULL DEFAULT '{}',
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fit" JSONB,
    "corners" JSONB NOT NULL DEFAULT '[]',
    "cameraHeight" DOUBLE PRECISION NOT NULL DEFAULT 1.4,
    "ceiling" DOUBLE PRECISION NOT NULL DEFAULT 2.4,
    "doors" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WalkthroughRoom_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "WalkthroughPhoto" (
    "id" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "fileId" TEXT NOT NULL,
    "shot" INTEGER NOT NULL,
    "yaw" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "pitch" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "roll" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "takenAt" TIMESTAMP(3) NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "matchedAt" TIMESTAMP(3),
    "lat" DOUBLE PRECISION,
    "lng" DOUBLE PRECISION,
    "accuracy" DOUBLE PRECISION,
    "camera" TEXT NOT NULL DEFAULT '',
    "doubt" TEXT,

    CONSTRAINT "WalkthroughPhoto_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "WalkthroughItem" (
    "id" TEXT NOT NULL,
    "walkthroughId" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "photoId" TEXT,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'other',
    "brand" TEXT NOT NULL DEFAULT '',
    "model" TEXT NOT NULL DEFAULT '',
    "condition" TEXT NOT NULL DEFAULT '',
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "box" JSONB,
    "status" TEXT NOT NULL DEFAULT 'CONFIRMED',
    "pricePence" INTEGER,
    "priceSource" TEXT,
    "priceUrl" TEXT,
    "priceTitle" TEXT,
    "priceShop" TEXT,
    "priceCheckedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WalkthroughItem_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "Walkthrough_shareToken_key" ON "Walkthrough"("shareToken");

CREATE INDEX IF NOT EXISTS "Walkthrough_agencyId_createdAt_idx" ON "Walkthrough"("agencyId", "createdAt");

CREATE INDEX IF NOT EXISTS "Walkthrough_propertyId_idx" ON "Walkthrough"("propertyId");

CREATE INDEX IF NOT EXISTS "WalkthroughRoom_walkthroughId_position_idx" ON "WalkthroughRoom"("walkthroughId", "position");

CREATE UNIQUE INDEX IF NOT EXISTS "WalkthroughPhoto_fileId_key" ON "WalkthroughPhoto"("fileId");

CREATE INDEX IF NOT EXISTS "WalkthroughPhoto_roomId_shot_idx" ON "WalkthroughPhoto"("roomId", "shot");

CREATE INDEX IF NOT EXISTS "WalkthroughItem_walkthroughId_idx" ON "WalkthroughItem"("walkthroughId");

CREATE INDEX IF NOT EXISTS "WalkthroughItem_roomId_idx" ON "WalkthroughItem"("roomId");

DO $$ BEGIN
  ALTER TABLE "Walkthrough" ADD CONSTRAINT "Walkthrough_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "Walkthrough" ADD CONSTRAINT "Walkthrough_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "WalkthroughRoom" ADD CONSTRAINT "WalkthroughRoom_walkthroughId_fkey" FOREIGN KEY ("walkthroughId") REFERENCES "Walkthrough"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "WalkthroughPhoto" ADD CONSTRAINT "WalkthroughPhoto_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "WalkthroughRoom"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "WalkthroughItem" ADD CONSTRAINT "WalkthroughItem_walkthroughId_fkey" FOREIGN KEY ("walkthroughId") REFERENCES "Walkthrough"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "WalkthroughItem" ADD CONSTRAINT "WalkthroughItem_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "WalkthroughRoom"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "WalkthroughItem" ADD CONSTRAINT "WalkthroughItem_photoId_fkey" FOREIGN KEY ("photoId") REFERENCES "WalkthroughPhoto"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
