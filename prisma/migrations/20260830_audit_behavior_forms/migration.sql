-- Audit correction: preserve the user's impulse intent independently from
-- the financial category. Existing records remain reviewable as not sure.
CREATE TYPE "ImpulseIntent" AS ENUM ('NEED', 'WANT', 'NOT_SURE');

ALTER TABLE "ImpulsePurchase"
  ADD COLUMN "intent" "ImpulseIntent" NOT NULL DEFAULT 'NOT_SURE';

ALTER TABLE "ImpulsePurchase"
  ALTER COLUMN "intent" DROP DEFAULT;
