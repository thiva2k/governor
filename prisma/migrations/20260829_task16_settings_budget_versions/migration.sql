ALTER TABLE "UserSettings"
  ADD COLUMN "notificationPreferences" JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE "Budget"
  ADD COLUMN "version" INTEGER NOT NULL DEFAULT 0,
  ADD CONSTRAINT "Budget_version_nonnegative" CHECK ("version" >= 0);
