-- Task 12 persists the user-provided impulse reason and deadline for a decision,
-- plus the factual answer/reason/submission instant for a daily financial check-in.
CREATE TYPE "CheckinReason" AS ENUM ('UNEXPECTED_EXPENSE', 'IMPULSE_PURCHASE', 'TRANSPORT', 'FOOD', 'EMERGENCY', 'OTHER');

ALTER TABLE "ImpulsePurchase"
  ADD COLUMN "reason" TEXT,
  ADD COLUMN "decisionExpiresAt" TIMESTAMPTZ(3);

UPDATE "ImpulsePurchase"
  SET "reason" = "name"
  WHERE "reason" IS NULL;

ALTER TABLE "ImpulsePurchase"
  ALTER COLUMN "reason" SET NOT NULL;

ALTER TABLE "FinancialCheckin"
  ADD COLUMN "followedPlan" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "reason" "CheckinReason",
  ADD COLUMN "submittedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD CONSTRAINT "FinancialCheckin_reason_matches_answer"
    CHECK (("followedPlan" AND "reason" IS NULL) OR (NOT "followedPlan" AND "reason" IS NOT NULL));

ALTER TABLE "FinancialCheckin"
  ALTER COLUMN "followedPlan" DROP DEFAULT;
