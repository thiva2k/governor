-- Task 11: forward-only CSV import lifecycle metadata and lookup indexes.
CREATE TYPE "ImportConflictDecision" AS ENUM ('SKIP', 'REPLACE', 'KEEP_EXISTING', 'MERGE_METADATA');

ALTER TABLE "ImportBatch"
  ADD COLUMN "idempotencyKey" TEXT,
  ADD COLUMN "uploadDigest" TEXT,
  ADD COLUMN "mapping" JSONB,
  ADD COLUMN "currency" VARCHAR(3) NOT NULL DEFAULT 'LKR',
  ADD COLUMN "delimiter" VARCHAR(1) NOT NULL DEFAULT ',',
  ADD COLUMN "decimalSeparator" VARCHAR(1) NOT NULL DEFAULT '.';

-- Existing batches predate uploads; retain their records with audited placeholders.
UPDATE "ImportBatch"
SET "idempotencyKey" = 'legacy-import-batch:' || "id"::text,
    "uploadDigest" = 'legacy:' || "id"::text,
    "mapping" = '{}'::jsonb
WHERE "idempotencyKey" IS NULL;

ALTER TABLE "ImportBatch"
  ALTER COLUMN "idempotencyKey" SET NOT NULL,
  ALTER COLUMN "uploadDigest" SET NOT NULL,
  ALTER COLUMN "mapping" SET NOT NULL;

ALTER TABLE "ImportRow"
  ADD COLUMN "userLocked" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "conflictDecision" "ImportConflictDecision",
  ADD COLUMN "primaryKey" TEXT,
  ADD COLUMN "provider" "SyncProvider" NOT NULL DEFAULT 'MANUAL',
  ADD COLUMN "dedupeKey" TEXT,
  ADD COLUMN "dedupeClaimKey" TEXT,
  ADD COLUMN "validationErrors" JSONB,
  ADD COLUMN "importedTransactionId" UUID,
  ADD COLUMN "reconciledAt" TIMESTAMPTZ(3);

DROP INDEX "ImportRow_importBatchId_fingerprint_key";

UPDATE "ImportRow"
SET "dedupeKey" = 'legacy-import-row:' || "id"::text,
    "dedupeClaimKey" = 'legacy-import-row:' || "id"::text
WHERE "dedupeKey" IS NULL;

ALTER TABLE "ImportRow"
  ALTER COLUMN "accountId" SET NOT NULL,
  ALTER COLUMN "dedupeKey" SET NOT NULL;

CREATE UNIQUE INDEX "ImportBatch_idempotencyKey_key" ON "ImportBatch"("idempotencyKey");
CREATE INDEX "ImportBatch_userId_idempotencyKey_idx" ON "ImportBatch"("userId", "idempotencyKey");
CREATE INDEX "ImportRow_accountId_providerTransactionId_idx" ON "ImportRow"("accountId", "providerTransactionId");
CREATE INDEX "ImportRow_accountId_primaryKey_idx" ON "ImportRow"("accountId", "primaryKey");
CREATE INDEX "ImportRow_accountId_fingerprint_idx" ON "ImportRow"("accountId", "fingerprint");
CREATE INDEX "ImportRow_importBatchId_state_idx" ON "ImportRow"("importBatchId", "state");
CREATE UNIQUE INDEX "ImportRow_importBatchId_dedupeClaimKey_key" ON "ImportRow"("importBatchId", "dedupeClaimKey");
CREATE UNIQUE INDEX "ImportRow_provider_accountId_dedupeClaimKey_key" ON "ImportRow"("provider", "accountId", "dedupeClaimKey");

ALTER TABLE "ImportBatch"
  ADD CONSTRAINT "ImportBatch_delimiter_valid" CHECK ("delimiter" IN (',', E'\\t')),
  ADD CONSTRAINT "ImportBatch_decimal_separator_valid" CHECK ("decimalSeparator" IN ('.', ','));
ALTER TABLE "ImportRow"
  ADD CONSTRAINT "ImportRow_claim_state_consistency" CHECK (
    ("state" IN ('PARSED', 'PENDING_RECONCILIATION', 'IMPORTED')) = ("dedupeClaimKey" IS NOT NULL)
  );
