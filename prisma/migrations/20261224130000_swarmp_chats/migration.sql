-- idempotent: safe to re-run
-- Swarmp keeps separate conversations, with files. What was said before becomes each person's first one.
CREATE TABLE IF NOT EXISTS "SwarmpChat" (
    "id" TEXT NOT NULL,
    "agencyId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "model" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SwarmpChat_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "SwarmpChat_userId_lastAt_idx" ON "SwarmpChat"("userId", "lastAt");

DO $$ BEGIN
  ALTER TABLE "SwarmpChat" ADD CONSTRAINT "SwarmpChat_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "SwarmpChat" ADD CONSTRAINT "SwarmpChat_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE "BotMessage" ADD COLUMN IF NOT EXISTS "chatId" TEXT;
ALTER TABLE "BotMessage" ADD COLUMN IF NOT EXISTS "fileIds" TEXT[] DEFAULT ARRAY[]::TEXT[];

INSERT INTO "SwarmpChat" ("id", "agencyId", "userId", "title", "createdAt", "lastAt")
SELECT 'first-' || "userId", MIN("agencyId"), "userId", 'Your first conversation', MIN("createdAt"), MAX("createdAt")
FROM "BotMessage" WHERE "chatId" IS NULL GROUP BY "userId"
ON CONFLICT ("id") DO NOTHING;

UPDATE "BotMessage" SET "chatId" = 'first-' || "userId" WHERE "chatId" IS NULL;

CREATE INDEX IF NOT EXISTS "BotMessage_chatId_createdAt_idx" ON "BotMessage"("chatId", "createdAt");

DO $$ BEGIN
  ALTER TABLE "BotMessage" ADD CONSTRAINT "BotMessage_chatId_fkey" FOREIGN KEY ("chatId") REFERENCES "SwarmpChat"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
