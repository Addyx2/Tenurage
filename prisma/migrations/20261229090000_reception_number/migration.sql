-- idempotent: safe to re-run
-- A number of Reception's own, texts that come from the agency's name, and which of our numbers a text used.
ALTER TABLE "Linkbot" ADD COLUMN IF NOT EXISTS "textAs" TEXT NOT NULL DEFAULT 'name';
ALTER TABLE "Linkbot" ADD COLUMN IF NOT EXISTS "senderId" TEXT;
ALTER TABLE "Linkbot" ADD COLUMN IF NOT EXISTS "receptionNumber" TEXT;
ALTER TABLE "Linkbot" ADD COLUMN IF NOT EXISTS "receptionNumberSid" TEXT;
ALTER TABLE "Linkbot" ADD COLUMN IF NOT EXISTS "receptionNumberStatus" TEXT NOT NULL DEFAULT 'none';
ALTER TABLE "Linkbot" ADD COLUMN IF NOT EXISTS "receptionNumberError" TEXT;
ALTER TABLE "Linkbot" ADD COLUMN IF NOT EXISTS "receptionCalls" TEXT NOT NULL DEFAULT 'swarmp';
ALTER TABLE "SmsMessage" ADD COLUMN IF NOT EXISTS "line" TEXT;
