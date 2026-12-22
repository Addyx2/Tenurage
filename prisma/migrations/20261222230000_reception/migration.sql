-- idempotent: safe to re-run
-- Reception: enquiries, triaged to the assistant or to Teamline.
CREATE TABLE IF NOT EXISTS "Enquiry" (
    "id" TEXT NOT NULL,
    "agencyId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "externalId" TEXT,
    "name" TEXT NOT NULL DEFAULT '',
    "phone" TEXT,
    "email" TEXT,
    "message" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'other',
    "urgent" BOOLEAN NOT NULL DEFAULT false,
    "pick" TEXT NOT NULL DEFAULT 'TEAM',
    "pickReason" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'NEW',
    "assigneeId" TEXT,
    "applicantId" TEXT,
    "propertyId" TEXT,
    "draft" TEXT,
    "draftStatus" TEXT,
    "draftAt" TIMESTAMP(3),
    "reply" TEXT,
    "repliedAt" TIMESTAMP(3),
    "routedAt" TIMESTAMP(3),
    "doneAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Enquiry_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "Enquiry_agencyId_status_createdAt_idx" ON "Enquiry"("agencyId", "status", "createdAt");
CREATE INDEX IF NOT EXISTS "Enquiry_agencyId_phone_idx" ON "Enquiry"("agencyId", "phone");
CREATE UNIQUE INDEX IF NOT EXISTS "Enquiry_agencyId_source_externalId_key" ON "Enquiry"("agencyId", "source", "externalId");

DO $$ BEGIN
  ALTER TABLE "Enquiry" ADD CONSTRAINT "Enquiry_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "Enquiry" ADD CONSTRAINT "Enquiry_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "Enquiry" ADD CONSTRAINT "Enquiry_applicantId_fkey" FOREIGN KEY ("applicantId") REFERENCES "Applicant"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "Enquiry" ADD CONSTRAINT "Enquiry_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Messages Linkbot had passed on that nobody has dealt with yet move into Reception.
INSERT INTO "Enquiry" ("id", "agencyId", "source", "externalId", "name", "phone", "email", "message", "kind", "pick", "pickReason", "applicantId", "createdAt", "updatedAt")
SELECT 'enq_' || e."id", e."agencyId", 'linkbot', e."id", COALESCE(e."metadata"->>'name', ''), a."phone", a."email", e."summary",
       CASE WHEN e."metadata"->>'kind' IN ('offer', 'question', 'complaint', 'cancellation') THEN e."metadata"->>'kind' ELSE 'other' END,
       'TEAM', 'Passed on by Linkbot', a."id", e."createdAt", CURRENT_TIMESTAMP
FROM "AuditEvent" e LEFT JOIN "Applicant" a ON a."id" = e."targetId" AND a."agencyId" = e."agencyId"
WHERE e."action" = 'linkbot.message'
ON CONFLICT DO NOTHING;
