-- idempotent: safe to re-run
-- Jobs an agency has its own way of doing, written down for Swarmp to follow.
CREATE TABLE IF NOT EXISTS "Skill" (
    "id" TEXT NOT NULL,
    "agencyId" TEXT NOT NULL,
    "ready" TEXT,
    "name" TEXT NOT NULL,
    "about" TEXT NOT NULL,
    "steps" TEXT NOT NULL,
    "pages" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "on" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Skill_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "Skill_agencyId_ready_key" ON "Skill"("agencyId", "ready");

DO $$ BEGIN
  ALTER TABLE "Skill" ADD CONSTRAINT "Skill_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- The skill a conversation is following, so Swarmp can open it again after an approval.
ALTER TABLE "SwarmpChat" ADD COLUMN IF NOT EXISTS "skill" TEXT;
