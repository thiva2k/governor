ALTER TABLE "Notification"
  ADD COLUMN "routineKey" TEXT;

ALTER TABLE "PushSubscription"
  ADD COLUMN "version" INTEGER NOT NULL DEFAULT 0,
  ADD CONSTRAINT "PushSubscription_version_nonnegative" CHECK ("version" >= 0);

CREATE UNIQUE INDEX "Notification_routineKey_key"
  ON "Notification" ("routineKey") WHERE "routineKey" IS NOT NULL;
