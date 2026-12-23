-- idempotent: safe to re-run
-- The Directory's own table, for people held nowhere else.
CREATE TABLE IF NOT EXISTS "Contact" (
    "id" TEXT NOT NULL,
    "agencyId" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT '',
    "phone" TEXT,
    "email" TEXT,
    "kind" TEXT NOT NULL DEFAULT 'enquiry',
    "notes" TEXT NOT NULL DEFAULT '',
    "source" TEXT NOT NULL DEFAULT '',
    "marketingAt" TIMESTAMP(3),
    "marketingHow" TEXT NOT NULL DEFAULT '',
    "addedById" TEXT,
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Contact_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "Enquiry" ADD COLUMN IF NOT EXISTS "contactId" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "Contact_agencyId_phone_key" ON "Contact"("agencyId", "phone");
CREATE INDEX IF NOT EXISTS "Contact_agencyId_email_idx" ON "Contact"("agencyId", "email");
CREATE INDEX IF NOT EXISTS "Enquiry_contactId_idx" ON "Enquiry"("contactId");

DO $$ BEGIN
  ALTER TABLE "Contact" ADD CONSTRAINT "Contact_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "Enquiry" ADD CONSTRAINT "Enquiry_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Everyone who has enquired and isn't held anywhere else, once each: by number, or by email when they gave no number.
INSERT INTO "Contact" ("id", "agencyId", "name", "phone", "email", "kind", "source", "checkedAt", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, who."agencyId", who."name", who."phone", who."email", who."kind", who."source", who."createdAt", who."createdAt", CURRENT_TIMESTAMP
FROM (
  SELECT DISTINCT ON (e."agencyId", COALESCE(e."phone", LOWER(e."email")))
    e."agencyId", e."name", e."phone", LOWER(e."email") AS "email", e."createdAt",
    CASE WHEN e."kind" = 'valuation' THEN 'owner' ELSE 'enquiry' END AS "kind",
    CASE e."source" WHEN 'text' THEN 'Text' WHEN 'linkbot' THEN 'Swarmp Push' WHEN 'phone' THEN 'Phone call' WHEN 'email' THEN 'Email' WHEN 'walk_in' THEN 'Walk-in' WHEN 'website' THEN 'Website' WHEN 'rightmove' THEN 'Rightmove' WHEN 'zoopla' THEN 'Zoopla' ELSE 'Other' END AS "source"
  FROM "Enquiry" e
  WHERE e."applicantId" IS NULL AND e."contactId" IS NULL AND COALESCE(e."phone", e."email") IS NOT NULL
  ORDER BY e."agencyId", COALESCE(e."phone", LOWER(e."email")), (e."name" = ''), e."createdAt" DESC
) who
WHERE NOT EXISTS (SELECT 1 FROM "Contact" x WHERE x."agencyId" = who."agencyId" AND (x."phone" = who."phone" OR x."email" = who."email"))
  AND NOT EXISTS (SELECT 1 FROM "User" x WHERE x."agencyId" = who."agencyId" AND x."mobile" = who."phone")
  AND NOT EXISTS (SELECT 1 FROM "Applicant" x WHERE x."agencyId" = who."agencyId" AND (x."phone" = who."phone" OR LOWER(x."email") = who."email"))
  AND NOT EXISTS (SELECT 1 FROM "Landlord" x WHERE x."agencyId" = who."agencyId" AND (x."phone" = who."phone" OR LOWER(x."email") = who."email"))
  AND NOT EXISTS (SELECT 1 FROM "Partner" x WHERE x."agencyId" = who."agencyId" AND (x."phone" = who."phone" OR LOWER(x."email") = who."email"))
  AND NOT EXISTS (SELECT 1 FROM "Tenancy" x WHERE x."agencyId" = who."agencyId" AND (x."phone" = who."phone" OR LOWER(x."email") = who."email"))
ON CONFLICT ("agencyId", "phone") DO NOTHING;

UPDATE "Enquiry" e SET "contactId" = c."id"
FROM "Contact" c
WHERE e."contactId" IS NULL AND e."applicantId" IS NULL AND c."agencyId" = e."agencyId"
  AND (c."phone" = e."phone" OR (e."phone" IS NULL AND c."email" = LOWER(e."email")));
