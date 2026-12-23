-- idempotent: safe to re-run
-- A demo agency, full of made-up examples, belongs to the one person who opened it.
ALTER TABLE "Agency" ADD COLUMN IF NOT EXISTS "demoForId" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "Agency_demoForId_key" ON "Agency"("demoForId");
DO $$ BEGIN
  ALTER TABLE "Agency" ADD CONSTRAINT "Agency_demoForId_fkey" FOREIGN KEY ("demoForId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
