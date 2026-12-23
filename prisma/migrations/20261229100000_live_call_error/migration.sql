-- idempotent: safe to re-run
-- Why Swarmp didn't pick up a call, for the office to see.
ALTER TABLE "LiveCall" ADD COLUMN IF NOT EXISTS "error" TEXT;
