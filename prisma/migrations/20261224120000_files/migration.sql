-- idempotent: safe to re-run
-- Docs keeps files: photos, tour videos, certificates and anything else uploaded or made by Swarmp.
CREATE TABLE IF NOT EXISTS "File" (
    "id" TEXT NOT NULL,
    "agencyId" TEXT NOT NULL,
    "propertyId" TEXT,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "path" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'upload',
    "status" TEXT NOT NULL DEFAULT 'UPLOADING',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "File_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "File_path_key" ON "File"("path");

CREATE INDEX IF NOT EXISTS "File_agencyId_status_createdAt_idx" ON "File"("agencyId", "status", "createdAt");

CREATE INDEX IF NOT EXISTS "File_propertyId_idx" ON "File"("propertyId");

DO $$ BEGIN
  ALTER TABLE "File" ADD CONSTRAINT "File_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "File" ADD CONSTRAINT "File_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
