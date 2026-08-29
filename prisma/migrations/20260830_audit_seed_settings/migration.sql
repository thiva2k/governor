ALTER TABLE "UserSettings"
  ADD COLUMN "monthlySavingsTarget" DECIMAL(14,2) NOT NULL DEFAULT 20000;

ALTER TABLE "UserSettings"
  ADD CONSTRAINT "UserSettings_monthlySavingsTarget_nonnegative"
  CHECK ("monthlySavingsTarget" >= 0);
