-- Apply once to an existing Phase 2 V1 SQLite database.
BEGIN;
ALTER TABLE "SmeOrder" ADD COLUMN "business" JSONB;
ALTER TABLE "SmeOrder" ADD COLUMN "businessAssessment" JSONB;
ALTER TABLE "SmeOrder" ADD COLUMN "financialReview" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "SmeOrder" ADD COLUMN "customerDraft" TEXT;

CREATE TABLE "SmeDecision" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "orderId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'SUGGESTED',
    "evidence" JSONB NOT NULL,
    "evidenceKey" TEXT NOT NULL,
    "actor" TEXT NOT NULL,
    "outcome" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "SmeDecision_orderId_fkey"
      FOREIGN KEY ("orderId") REFERENCES "SmeOrder" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "SmeDecision_orderId_createdAt_idx" ON "SmeDecision"("orderId", "createdAt");
COMMIT;
