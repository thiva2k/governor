-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "AccountType" AS ENUM ('SPENDING', 'SAVINGS', 'CASH', 'CREDIT', 'OTHER');

-- CreateEnum
CREATE TYPE "SyncProvider" AS ENUM ('MANUAL');

-- CreateEnum
CREATE TYPE "SyncStatus" AS ENUM ('MANUAL', 'ACTIVE', 'ERROR', 'DISCONNECTED');

-- CreateEnum
CREATE TYPE "CategoryKind" AS ENUM ('ESSENTIAL', 'DISCRETIONARY', 'SAVINGS', 'TRANSFER', 'INCOME');

-- CreateEnum
CREATE TYPE "TransactionKind" AS ENUM ('EXPENSE', 'INCOME', 'TRANSFER', 'SAVINGS', 'ADJUSTMENT');

-- CreateEnum
CREATE TYPE "TransactionState" AS ENUM ('POSTED', 'PENDING', 'VOIDED', 'REVERSED', 'AMENDED');

-- CreateEnum
CREATE TYPE "PostingDirection" AS ENUM ('DEBIT', 'CREDIT');

-- CreateEnum
CREATE TYPE "PostingStatus" AS ENUM ('PENDING', 'CLEARED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "TransactionSource" AS ENUM ('MANUAL', 'SYSTEM', 'QSTASH', 'IMPORT', 'PAYDAY', 'SCHEDULER');

-- CreateEnum
CREATE TYPE "RecurringPriority" AS ENUM ('ESSENTIAL', 'IMPORTANT', 'OPTIONAL');

-- CreateEnum
CREATE TYPE "RecurringOccurrenceState" AS ENUM ('PLANNED', 'GENERATED', 'DUE', 'OPEN', 'PAID', 'PARTIAL', 'OVERDUE', 'SKIPPED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ImpulseState" AS ENUM ('CREATED', 'PENDING', 'EXTENDED', 'DECISION', 'BOUGHT', 'SKIPPED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "SavingsGoalState" AS ENUM ('ACTIVE', 'PAUSED', 'COMPLETED');

-- CreateEnum
CREATE TYPE "SavingsMilestoneState" AS ENUM ('LOCKED', 'ELIGIBLE', 'REACHED_PENDING_REVIEW', 'UNLOCKED');

-- CreateEnum
CREATE TYPE "NotificationState" AS ENUM ('UNSCHEDULED', 'SCHEDULED', 'ENQUEUED', 'SENT', 'STALE', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "NotificationDeliveryState" AS ENUM ('PENDING', 'SENT', 'STALE', 'FAILED', 'DEAD_LETTER');

-- CreateEnum
CREATE TYPE "OutboxState" AS ENUM ('PENDING', 'PROCESSING', 'DISPATCHED', 'STALE', 'FAILED', 'DEAD_LETTER');

-- CreateEnum
CREATE TYPE "ImportBatchState" AS ENUM ('CREATED', 'PARSED', 'REVIEWING', 'COMMITTED', 'FAILED');

-- CreateEnum
CREATE TYPE "ImportRowState" AS ENUM ('PARSED', 'PENDING_RECONCILIATION', 'CONFLICT', 'USER_LOCKED', 'IMPORTED', 'SKIPPED');

-- CreateEnum
CREATE TYPE "PaydayState" AS ENUM ('OPEN', 'PROPOSED', 'CONFIRMED', 'ALLOCATED', 'ACTIVE', 'CLOSED');

-- CreateEnum
CREATE TYPE "EmergencyMode" AS ENUM ('OFF', 'WARN', 'ON', 'RESOLVED');

-- CreateEnum
CREATE TYPE "MerchantRuleMatch" AS ENUM ('EXACT', 'CONTAINS', 'REGEX');

-- CreateTable
CREATE TABLE "User" (
    "id" UUID NOT NULL,
    "name" TEXT,
    "email" TEXT,
    "emailVerified" TIMESTAMPTZ(3),
    "image" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserSettings" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'LKR',
    "timeZone" TEXT NOT NULL DEFAULT 'Asia/Colombo',
    "monthlyIncome" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "safetyBuffer" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "emergencyThreshold" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "emergencyMode" "EmergencyMode" NOT NULL DEFAULT 'OFF',
    "version" INTEGER NOT NULL DEFAULT 0,
    "protectedSavingsHidden" BOOLEAN NOT NULL DEFAULT true,
    "cooldownRules" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "UserSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Account" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "bank" TEXT,
    "accountType" "AccountType" NOT NULL,
    "currentBalance" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'LKR',
    "isSpendingAccount" BOOLEAN NOT NULL DEFAULT false,
    "isSavingsAccount" BOOLEAN NOT NULL DEFAULT false,
    "isProtectedSavings" BOOLEAN NOT NULL DEFAULT false,
    "syncProvider" "SyncProvider" NOT NULL DEFAULT 'MANUAL',
    "syncStatus" "SyncStatus" NOT NULL DEFAULT 'MANUAL',
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Category" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "CategoryKind" NOT NULL,
    "isArchived" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Category_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Transaction" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "kind" "TransactionKind" NOT NULL,
    "state" "TransactionState" NOT NULL DEFAULT 'POSTED',
    "amount" DECIMAL(14,2) NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'LKR',
    "effectiveDate" DATE NOT NULL,
    "notes" TEXT,
    "source" "TransactionSource" NOT NULL DEFAULT 'MANUAL',
    "version" INTEGER NOT NULL DEFAULT 0,
    "idempotencyKey" TEXT,
    "reversedAt" TIMESTAMPTZ(3),
    "replacesTransactionId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Transaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TransactionPosting" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "transactionId" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "categoryId" UUID,
    "recurringOccurrenceId" UUID,
    "parentPostingId" UUID,
    "amount" DECIMAL(14,2) NOT NULL,
    "direction" "PostingDirection" NOT NULL,
    "merchant" TEXT,
    "effectiveDate" DATE NOT NULL,
    "notes" TEXT,
    "recurring" BOOLEAN NOT NULL DEFAULT false,
    "source" "TransactionSource" NOT NULL DEFAULT 'MANUAL',
    "confidence" DECIMAL(5,4),
    "manuallyReviewed" BOOLEAN NOT NULL DEFAULT false,
    "manuallyReviewedAt" TIMESTAMPTZ(3),
    "status" "PostingStatus" NOT NULL DEFAULT 'CLEARED',
    "version" INTEGER NOT NULL DEFAULT 0,
    "reversed" BOOLEAN NOT NULL DEFAULT false,
    "impulseReversal" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TransactionPosting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Budget" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "categoryId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "limitAmount" DECIMAL(14,2) NOT NULL,
    "isArchived" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Budget_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BudgetPeriod" (
    "id" UUID NOT NULL,
    "budgetId" UUID NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "limitAmount" DECIMAL(14,2) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "BudgetPeriod_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecurringExpense" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "categoryId" UUID,
    "name" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "priority" "RecurringPriority" NOT NULL,
    "dueDay" INTEGER NOT NULL,
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "isOneOff" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "RecurringExpense_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecurringOccurrence" (
    "id" UUID NOT NULL,
    "recurringExpenseId" UUID NOT NULL,
    "dueDate" DATE NOT NULL,
    "state" "RecurringOccurrenceState" NOT NULL DEFAULT 'PLANNED',
    "amountDue" DECIMAL(14,2) NOT NULL,
    "amountPaid" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "RecurringOccurrence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImpulsePurchase" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "categoryId" UUID,
    "name" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "state" "ImpulseState" NOT NULL DEFAULT 'CREATED',
    "dueAt" TIMESTAMPTZ(3) NOT NULL,
    "decidedAt" TIMESTAMPTZ(3),
    "extensionCount" INTEGER NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 0,
    "idempotencyKey" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ImpulsePurchase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SavingsGoal" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "targetAmount" DECIMAL(14,2) NOT NULL,
    "currentAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "state" "SavingsGoalState" NOT NULL DEFAULT 'ACTIVE',
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "SavingsGoal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SavingsMilestone" (
    "id" UUID NOT NULL,
    "savingsGoalId" UUID NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "state" "SavingsMilestoneState" NOT NULL DEFAULT 'LOCKED',
    "version" INTEGER NOT NULL DEFAULT 0,
    "reviewedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SavingsMilestone_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "state" "NotificationState" NOT NULL DEFAULT 'UNSCHEDULED',
    "effectiveLocalDate" DATE NOT NULL,
    "dueAt" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 0,
    "idempotencyKey" TEXT NOT NULL,
    "isRoutine" BOOLEAN NOT NULL DEFAULT false,
    "isCritical" BOOLEAN NOT NULL DEFAULT false,
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotificationDelivery" (
    "id" UUID NOT NULL,
    "notificationId" UUID NOT NULL,
    "state" "NotificationDeliveryState" NOT NULL DEFAULT 'PENDING',
    "attempt" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 3,
    "version" INTEGER NOT NULL DEFAULT 0,
    "idempotencyKey" TEXT NOT NULL,
    "dueAt" TIMESTAMPTZ(3),
    "deliveredAt" TIMESTAMPTZ(3),
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NotificationDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OutboxEvent" (
    "id" UUID NOT NULL,
    "userId" UUID,
    "type" TEXT NOT NULL,
    "aggregateType" TEXT NOT NULL,
    "aggregateId" UUID NOT NULL,
    "state" "OutboxState" NOT NULL DEFAULT 'PENDING',
    "expectedState" TEXT,
    "version" INTEGER NOT NULL DEFAULT 0,
    "idempotencyKey" TEXT NOT NULL,
    "effectiveLocalDate" DATE,
    "dueAt" TIMESTAMPTZ(3),
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMPTZ(3),

    CONSTRAINT "OutboxEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BankConnection" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "provider" "SyncProvider" NOT NULL DEFAULT 'MANUAL',
    "status" "SyncStatus" NOT NULL DEFAULT 'MANUAL',
    "version" INTEGER NOT NULL DEFAULT 0,
    "externalId" TEXT,
    "lastSyncedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "BankConnection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MerchantRule" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "categoryId" UUID,
    "matchType" "MerchantRuleMatch" NOT NULL,
    "pattern" TEXT NOT NULL,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "MerchantRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImportBatch" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "provider" "SyncProvider" NOT NULL DEFAULT 'MANUAL',
    "state" "ImportBatchState" NOT NULL DEFAULT 'CREATED',
    "version" INTEGER NOT NULL DEFAULT 0,
    "effectiveLocalDate" DATE NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ImportBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImportRow" (
    "id" UUID NOT NULL,
    "importBatchId" UUID NOT NULL,
    "accountId" UUID,
    "state" "ImportRowState" NOT NULL DEFAULT 'PARSED',
    "version" INTEGER NOT NULL DEFAULT 0,
    "providerTransactionId" TEXT,
    "fingerprint" TEXT NOT NULL,
    "merchant" TEXT,
    "description" TEXT,
    "amount" DECIMAL(14,2) NOT NULL,
    "effectiveDate" DATE NOT NULL,
    "raw" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ImportRow_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaydayCycle" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "state" "PaydayState" NOT NULL DEFAULT 'OPEN',
    "incomeAmount" DECIMAL(14,2) NOT NULL,
    "paydayDate" DATE NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "PaydayCycle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaydayAllocation" (
    "id" UUID NOT NULL,
    "paydayCycleId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "isReserved" BOOLEAN NOT NULL DEFAULT false,
    "isRepresented" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaydayAllocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinancialCheckin" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "effectiveLocalDate" DATE NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FinancialCheckin_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WeeklyReview" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "weekStartDate" DATE NOT NULL,
    "completedAt" TIMESTAMPTZ(3),
    "notes" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WeeklyReview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PushSubscription" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "endpoint" TEXT NOT NULL,
    "p256dh" TEXT NOT NULL,
    "auth" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "PushSubscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuthAccount" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "providerAccountId" TEXT NOT NULL,
    "refresh_token" TEXT,
    "access_token" TEXT,
    "expires_at" INTEGER,
    "token_type" TEXT,
    "scope" TEXT,
    "id_token" TEXT,
    "session_state" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "AuthAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" UUID NOT NULL,
    "sessionToken" TEXT NOT NULL,
    "userId" UUID NOT NULL,
    "expires" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VerificationToken" (
    "id" UUID NOT NULL,
    "identifier" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "expires" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "VerificationToken_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "UserSettings_userId_key" ON "UserSettings"("userId");

-- CreateIndex
CREATE INDEX "Account_userId_isSpendingAccount_idx" ON "Account"("userId", "isSpendingAccount");

-- CreateIndex
CREATE INDEX "Account_userId_isProtectedSavings_idx" ON "Account"("userId", "isProtectedSavings");

-- CreateIndex
CREATE INDEX "Category_userId_isArchived_idx" ON "Category"("userId", "isArchived");

-- CreateIndex
CREATE UNIQUE INDEX "Category_userId_name_key" ON "Category"("userId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "Transaction_idempotencyKey_key" ON "Transaction"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "Transaction_replacesTransactionId_key" ON "Transaction"("replacesTransactionId");

-- CreateIndex
CREATE INDEX "Transaction_userId_effectiveDate_idx" ON "Transaction"("userId", "effectiveDate");

-- CreateIndex
CREATE INDEX "Transaction_userId_state_effectiveDate_idx" ON "Transaction"("userId", "state", "effectiveDate");

-- CreateIndex
CREATE INDEX "TransactionPosting_userId_effectiveDate_idx" ON "TransactionPosting"("userId", "effectiveDate");

-- CreateIndex
CREATE INDEX "TransactionPosting_accountId_status_effectiveDate_idx" ON "TransactionPosting"("accountId", "status", "effectiveDate");

-- CreateIndex
CREATE INDEX "TransactionPosting_categoryId_effectiveDate_idx" ON "TransactionPosting"("categoryId", "effectiveDate");

-- CreateIndex
CREATE INDEX "TransactionPosting_transactionId_idx" ON "TransactionPosting"("transactionId");

-- CreateIndex
CREATE INDEX "Budget_userId_isArchived_idx" ON "Budget"("userId", "isArchived");

-- CreateIndex
CREATE UNIQUE INDEX "Budget_userId_categoryId_key" ON "Budget"("userId", "categoryId");

-- CreateIndex
CREATE INDEX "BudgetPeriod_startDate_endDate_idx" ON "BudgetPeriod"("startDate", "endDate");

-- CreateIndex
CREATE UNIQUE INDEX "BudgetPeriod_budgetId_startDate_key" ON "BudgetPeriod"("budgetId", "startDate");

-- CreateIndex
CREATE INDEX "RecurringExpense_userId_isEnabled_idx" ON "RecurringExpense"("userId", "isEnabled");

-- CreateIndex
CREATE INDEX "RecurringOccurrence_state_dueDate_idx" ON "RecurringOccurrence"("state", "dueDate");

-- CreateIndex
CREATE UNIQUE INDEX "RecurringOccurrence_recurringExpenseId_dueDate_key" ON "RecurringOccurrence"("recurringExpenseId", "dueDate");

-- CreateIndex
CREATE UNIQUE INDEX "ImpulsePurchase_idempotencyKey_key" ON "ImpulsePurchase"("idempotencyKey");

-- CreateIndex
CREATE INDEX "ImpulsePurchase_userId_state_dueAt_idx" ON "ImpulsePurchase"("userId", "state", "dueAt");

-- CreateIndex
CREATE INDEX "SavingsGoal_userId_state_idx" ON "SavingsGoal"("userId", "state");

-- CreateIndex
CREATE UNIQUE INDEX "SavingsMilestone_savingsGoalId_amount_key" ON "SavingsMilestone"("savingsGoalId", "amount");

-- CreateIndex
CREATE UNIQUE INDEX "Notification_idempotencyKey_key" ON "Notification"("idempotencyKey");

-- CreateIndex
CREATE INDEX "Notification_userId_state_dueAt_idx" ON "Notification"("userId", "state", "dueAt");

-- CreateIndex
CREATE INDEX "Notification_userId_effectiveLocalDate_isRoutine_idx" ON "Notification"("userId", "effectiveLocalDate", "isRoutine");

-- CreateIndex
CREATE UNIQUE INDEX "NotificationDelivery_idempotencyKey_key" ON "NotificationDelivery"("idempotencyKey");

-- CreateIndex
CREATE INDEX "NotificationDelivery_state_dueAt_idx" ON "NotificationDelivery"("state", "dueAt");

-- CreateIndex
CREATE UNIQUE INDEX "OutboxEvent_idempotencyKey_key" ON "OutboxEvent"("idempotencyKey");

-- CreateIndex
CREATE INDEX "OutboxEvent_state_dueAt_idx" ON "OutboxEvent"("state", "dueAt");

-- CreateIndex
CREATE INDEX "OutboxEvent_userId_effectiveLocalDate_idx" ON "OutboxEvent"("userId", "effectiveLocalDate");

-- CreateIndex
CREATE UNIQUE INDEX "BankConnection_userId_provider_key" ON "BankConnection"("userId", "provider");

-- CreateIndex
CREATE INDEX "MerchantRule_userId_matchType_priority_idx" ON "MerchantRule"("userId", "matchType", "priority");

-- CreateIndex
CREATE INDEX "ImportBatch_userId_state_createdAt_idx" ON "ImportBatch"("userId", "state", "createdAt");

-- CreateIndex
CREATE INDEX "ImportRow_providerTransactionId_idx" ON "ImportRow"("providerTransactionId");

-- CreateIndex
CREATE INDEX "ImportRow_state_effectiveDate_idx" ON "ImportRow"("state", "effectiveDate");

-- CreateIndex
CREATE UNIQUE INDEX "ImportRow_importBatchId_fingerprint_key" ON "ImportRow"("importBatchId", "fingerprint");

-- CreateIndex
CREATE INDEX "PaydayCycle_userId_state_paydayDate_idx" ON "PaydayCycle"("userId", "state", "paydayDate");

-- CreateIndex
CREATE INDEX "PaydayAllocation_paydayCycleId_isReserved_isRepresented_idx" ON "PaydayAllocation"("paydayCycleId", "isReserved", "isRepresented");

-- CreateIndex
CREATE UNIQUE INDEX "FinancialCheckin_userId_effectiveLocalDate_key" ON "FinancialCheckin"("userId", "effectiveLocalDate");

-- CreateIndex
CREATE UNIQUE INDEX "WeeklyReview_userId_weekStartDate_key" ON "WeeklyReview"("userId", "weekStartDate");

-- CreateIndex
CREATE INDEX "AuditLog_userId_createdAt_idx" ON "AuditLog"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_entityType_entityId_idx" ON "AuditLog"("entityType", "entityId");

-- CreateIndex
CREATE UNIQUE INDEX "PushSubscription_endpoint_key" ON "PushSubscription"("endpoint");

-- CreateIndex
CREATE INDEX "PushSubscription_userId_idx" ON "PushSubscription"("userId");

-- CreateIndex
CREATE INDEX "AuthAccount_userId_idx" ON "AuthAccount"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "AuthAccount_provider_providerAccountId_key" ON "AuthAccount"("provider", "providerAccountId");

-- CreateIndex
CREATE UNIQUE INDEX "Session_sessionToken_key" ON "Session"("sessionToken");

-- CreateIndex
CREATE INDEX "Session_userId_idx" ON "Session"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "VerificationToken_identifier_token_key" ON "VerificationToken"("identifier", "token");

-- AddForeignKey
ALTER TABLE "UserSettings" ADD CONSTRAINT "UserSettings_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Account" ADD CONSTRAINT "Account_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Category" ADD CONSTRAINT "Category_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_replacesTransactionId_fkey" FOREIGN KEY ("replacesTransactionId") REFERENCES "Transaction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TransactionPosting" ADD CONSTRAINT "TransactionPosting_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TransactionPosting" ADD CONSTRAINT "TransactionPosting_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "Transaction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TransactionPosting" ADD CONSTRAINT "TransactionPosting_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TransactionPosting" ADD CONSTRAINT "TransactionPosting_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TransactionPosting" ADD CONSTRAINT "TransactionPosting_recurringOccurrenceId_fkey" FOREIGN KEY ("recurringOccurrenceId") REFERENCES "RecurringOccurrence"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TransactionPosting" ADD CONSTRAINT "TransactionPosting_parentPostingId_fkey" FOREIGN KEY ("parentPostingId") REFERENCES "TransactionPosting"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Budget" ADD CONSTRAINT "Budget_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Budget" ADD CONSTRAINT "Budget_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BudgetPeriod" ADD CONSTRAINT "BudgetPeriod_budgetId_fkey" FOREIGN KEY ("budgetId") REFERENCES "Budget"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecurringExpense" ADD CONSTRAINT "RecurringExpense_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecurringExpense" ADD CONSTRAINT "RecurringExpense_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecurringOccurrence" ADD CONSTRAINT "RecurringOccurrence_recurringExpenseId_fkey" FOREIGN KEY ("recurringExpenseId") REFERENCES "RecurringExpense"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImpulsePurchase" ADD CONSTRAINT "ImpulsePurchase_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImpulsePurchase" ADD CONSTRAINT "ImpulsePurchase_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SavingsGoal" ADD CONSTRAINT "SavingsGoal_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SavingsMilestone" ADD CONSTRAINT "SavingsMilestone_savingsGoalId_fkey" FOREIGN KEY ("savingsGoalId") REFERENCES "SavingsGoal"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationDelivery" ADD CONSTRAINT "NotificationDelivery_notificationId_fkey" FOREIGN KEY ("notificationId") REFERENCES "Notification"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutboxEvent" ADD CONSTRAINT "OutboxEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BankConnection" ADD CONSTRAINT "BankConnection_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MerchantRule" ADD CONSTRAINT "MerchantRule_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MerchantRule" ADD CONSTRAINT "MerchantRule_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportBatch" ADD CONSTRAINT "ImportBatch_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportRow" ADD CONSTRAINT "ImportRow_importBatchId_fkey" FOREIGN KEY ("importBatchId") REFERENCES "ImportBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportRow" ADD CONSTRAINT "ImportRow_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaydayCycle" ADD CONSTRAINT "PaydayCycle_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaydayAllocation" ADD CONSTRAINT "PaydayAllocation_paydayCycleId_fkey" FOREIGN KEY ("paydayCycleId") REFERENCES "PaydayCycle"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinancialCheckin" ADD CONSTRAINT "FinancialCheckin_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WeeklyReview" ADD CONSTRAINT "WeeklyReview_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PushSubscription" ADD CONSTRAINT "PushSubscription_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuthAccount" ADD CONSTRAINT "AuthAccount_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Prisma schema language cannot express these PostgreSQL financial and workflow invariants.
ALTER TABLE "UserSettings"
  ADD CONSTRAINT "UserSettings_nonnegative_money_and_version" CHECK ("monthlyIncome" >= 0 AND "safetyBuffer" >= 0 AND "emergencyThreshold" >= 0 AND "version" >= 0);
ALTER TABLE "Account"
  ADD CONSTRAINT "Account_savings_flags_consistent" CHECK (NOT "isProtectedSavings" OR "isSavingsAccount"),
  ADD CONSTRAINT "Account_version_nonnegative" CHECK ("version" >= 0);
ALTER TABLE "Transaction"
  ADD CONSTRAINT "Transaction_positive_amount_and_version" CHECK ("amount" > 0 AND "version" >= 0);
ALTER TABLE "TransactionPosting"
  ADD CONSTRAINT "TransactionPosting_nonzero_amount" CHECK ("amount" <> 0),
  ADD CONSTRAINT "TransactionPosting_confidence_bounds" CHECK ("confidence" IS NULL OR ("confidence" >= 0 AND "confidence" <= 1)),
  ADD CONSTRAINT "TransactionPosting_version_nonnegative" CHECK ("version" >= 0);
ALTER TABLE "Budget"
  ADD CONSTRAINT "Budget_positive_limit" CHECK ("limitAmount" > 0);
ALTER TABLE "BudgetPeriod"
  ADD CONSTRAINT "BudgetPeriod_positive_limit_and_dates" CHECK ("limitAmount" > 0 AND "endDate" >= "startDate");
ALTER TABLE "RecurringExpense"
  ADD CONSTRAINT "RecurringExpense_positive_amount_and_day" CHECK ("amount" > 0 AND "dueDay" BETWEEN 1 AND 31);
ALTER TABLE "RecurringOccurrence"
  ADD CONSTRAINT "RecurringOccurrence_nonnegative_amounts" CHECK ("amountDue" >= 0 AND "amountPaid" >= 0 AND "amountPaid" <= "amountDue"),
  ADD CONSTRAINT "RecurringOccurrence_version_nonnegative" CHECK ("version" >= 0);
ALTER TABLE "ImpulsePurchase"
  ADD CONSTRAINT "ImpulsePurchase_positive_amount" CHECK ("amount" > 0),
  ADD CONSTRAINT "ImpulsePurchase_version_and_extensions_nonnegative" CHECK ("version" >= 0 AND "extensionCount" >= 0);
ALTER TABLE "SavingsGoal"
  ADD CONSTRAINT "SavingsGoal_nonnegative_amounts" CHECK ("targetAmount" > 0 AND "currentAmount" >= 0),
  ADD CONSTRAINT "SavingsGoal_version_nonnegative" CHECK ("version" >= 0);
ALTER TABLE "SavingsMilestone"
  ADD CONSTRAINT "SavingsMilestone_positive_amount_and_version" CHECK ("amount" > 0 AND "version" >= 0);
ALTER TABLE "Notification"
  ADD CONSTRAINT "Notification_version_nonnegative" CHECK ("version" >= 0);
ALTER TABLE "NotificationDelivery"
  ADD CONSTRAINT "NotificationDelivery_attempt_bounds" CHECK ("attempt" >= 0 AND "maxAttempts" > 0 AND "attempt" <= "maxAttempts" AND "version" >= 0);
ALTER TABLE "OutboxEvent"
  ADD CONSTRAINT "OutboxEvent_version_nonnegative" CHECK ("version" >= 0);
ALTER TABLE "MerchantRule"
  ADD CONSTRAINT "MerchantRule_priority_and_pattern_bounds" CHECK ("priority" >= 0 AND char_length("pattern") <= 200);
ALTER TABLE "ImportRow"
  ADD CONSTRAINT "ImportRow_nonzero_amount_and_version" CHECK ("amount" <> 0 AND "version" >= 0);
ALTER TABLE "BankConnection"
  ADD CONSTRAINT "BankConnection_version_nonnegative" CHECK ("version" >= 0);
ALTER TABLE "ImportBatch"
  ADD CONSTRAINT "ImportBatch_version_nonnegative" CHECK ("version" >= 0);
ALTER TABLE "PaydayCycle"
  ADD CONSTRAINT "PaydayCycle_nonnegative_income_and_dates" CHECK ("incomeAmount" >= 0 AND "endDate" >= "startDate"),
  ADD CONSTRAINT "PaydayCycle_version_nonnegative" CHECK ("version" >= 0);
ALTER TABLE "PaydayAllocation"
  ADD CONSTRAINT "PaydayAllocation_positive_amount" CHECK ("amount" > 0);

CREATE UNIQUE INDEX "FinancialAccount_one_spending_per_user"
  ON "Account" ("userId") WHERE "isSpendingAccount" = true;
CREATE UNIQUE INDEX "FinancialAccount_one_protected_savings_per_user"
  ON "Account" ("userId") WHERE "isProtectedSavings" = true;
