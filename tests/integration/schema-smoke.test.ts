import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const root = process.cwd();
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8");

const coreModels = [
  "User",
  "UserSettings",
  "FinancialAccount",
  "Category",
  "Transaction",
  "TransactionPosting",
  "Budget",
  "BudgetPeriod",
  "RecurringExpense",
  "RecurringOccurrence",
  "ImpulsePurchase",
  "SavingsGoal",
  "Notification",
  "NotificationDelivery",
  "OutboxEvent",
  "BankConnection",
  "MerchantRule",
  "ImportBatch",
  "ImportRow",
  "PaydayCycle",
  "PaydayAllocation",
  "FinancialCheckin",
  "WeeklyReview",
  "AuditLog",
  "PushSubscription",
] as const;

describe("Governor PostgreSQL schema contract", () => {
  const schema = read("prisma/schema.prisma");
  const migration = read("prisma/migrations/20260828_init_governor_mvp/migration.sql");
  const seed = read("prisma/seed.ts");

  it("models every core table and Auth.js adapter persistence with UUID ids", () => {
    for (const model of coreModels) {
      expect(schema, `${model} model missing`).toMatch(
        new RegExp(`model\\s+${model}\\s+\\{`),
      );
    }

    for (const model of ["AuthAccount", "Session", "VerificationToken"]) {
      expect(schema, `${model} model missing`).toMatch(
        new RegExp(`model\\s+${model}\\s+\\{`),
      );
    }

    expect(schema.match(/@id[\s\S]{0,80}@db\.Uuid/g)?.length).toBeGreaterThanOrEqual(
      coreModels.length + 3,
    );
    expect(schema).toContain('@@map("Account")');
    expect(schema).toContain('@@map("AuthAccount")');
  });

  it("keeps decimal money and local dates distinct from UTC event timestamps", () => {
    expect(schema).toMatch(/Decimal\s+@(?:default\([^)]*\)\s+)?@db\.Decimal\(14, 2\)/);
    expect(schema).toMatch(/effectiveDate\s+DateTime\s+@db\.Date/);
    expect(schema).toMatch(/dueDate\s+DateTime\s+@db\.Date/);
    expect(schema).toMatch(/dueAt\s+DateTime\??\s+@db\.Timestamptz\(3\)/);
    expect(schema).toMatch(/createdAt\s+DateTime\s+@default\(now\(\)\)\s+@db\.Timestamptz\(3\)/);
  });

  it("persists explicit workflow enums and owner-scoped indexes", () => {
    for (const enumName of [
      "TransactionKind",
      "TransactionState",
      "PostingStatus",
      "RecurringOccurrenceState",
      "ImpulseState",
      "NotificationState",
      "OutboxState",
      "PaydayState",
      "ImpulseIntent",
    ]) {
      expect(schema).toMatch(new RegExp(`enum\\s+${enumName}\\s+\\{`));
    }

    expect(schema).toContain("@@index([userId, effectiveDate])");
    expect(schema).toContain("@@index([userId, state, dueAt])");
    expect(schema).toContain("@@index([state, dueDate])");
    expect(schema).toContain("@@unique([provider, providerAccountId])");
  });

  it("adds the audit intent field with a forward-only backfill default", () => {
    const auditMigration = read("prisma/migrations/20260830_audit_behavior_forms/migration.sql");
    expect(schema).toMatch(/intent\s+ImpulseIntent\s+@default\(NOT_SURE\)/);
    expect(auditMigration).toContain('CREATE TYPE "ImpulseIntent" AS ENUM');
    expect(auditMigration).toContain('ADD COLUMN "intent" "ImpulseIntent" NOT NULL DEFAULT \'NOT_SURE\'');
    expect(auditMigration).toContain('ALTER COLUMN "intent" DROP DEFAULT');
  });

  it("uses authoritative SQL checks and partial uniques for high-value invariants", () => {
    expect(migration).toContain('CHECK (NOT "isProtectedSavings" OR "isSavingsAccount")');
    expect(migration).toContain('CHECK ("amount" > 0)');
    expect(migration).toContain('"confidence" >= 0 AND "confidence" <= 1');
    expect(migration).toContain('CHECK ("version" >= 0)');
    expect(migration).toContain('"attempt" >= 0');
    expect(migration).toContain('CREATE UNIQUE INDEX "FinancialAccount_one_spending_per_user"');
    expect(migration).toContain('WHERE "isSpendingAccount" = true');
    expect(migration).toContain('CREATE UNIQUE INDEX "FinancialAccount_one_protected_savings_per_user"');
    expect(migration).toContain('WHERE "isProtectedSavings" = true');
  });

  it("gives every transition-bearing record an optimistic-concurrency version", () => {
    for (const model of [
      "UserSettings",
      "Transaction",
      "TransactionPosting",
      "RecurringOccurrence",
      "ImpulsePurchase",
      "SavingsGoal",
      "SavingsMilestone",
      "Notification",
      "NotificationDelivery",
      "OutboxEvent",
      "BankConnection",
      "ImportBatch",
      "ImportRow",
      "PaydayCycle",
    ]) {
      const body = schema.match(new RegExp(`model\\s+${model}\\s+\\{([\\s\\S]*?)\\n\\}`))?.[1];
      expect(body, `${model} body missing`).toMatch(/version\s+Int\s+@default\(0\)/);
    }
    for (const model of ["UserSettings", "Transaction", "TransactionPosting", "SavingsMilestone", "NotificationDelivery"]) {
      expect(migration, `${model} version check missing`).toContain(`"${model}_`);
    }
  });

  it("configures idempotent TypeScript seed data for editable defaults and samples", () => {
    expect(seed).toContain('user: "00000000-0000-4000-8000-000000000001"');
    for (const value of [
      "80000.00",
      "18000.00",
      "10000.00",
      "2500.00",
      "7000.00",
      "599.00",
      "20000.00",
      "2700.00",
      "5000.00",
      "16811.02",
      "29248.10",
    ]) {
      expect(seed).toContain(value);
    }
    expect(seed).toContain("Uber Eats");
    expect(seed).toContain("upsert");
    expect(seed).toContain("PrismaPg");
  });

  it("records the salary ledger seed and keeps the savings target distinct from the Exit Fund goal", () => {
    expect(schema).toContain("monthlySavingsTarget");
    expect(seed).toContain('monthlySavingsTarget: "20000.00"');
    expect(seed).toContain('kind: "INCOME"');
    expect(seed).toContain('merchant: "Employer salary"');
    expect(seed).toContain('Uber: "100"');
    expect(seed).toContain('"Uber Eats": "101"');
    expect(seed).toContain('Internet: "102"');
    expect(seed).toContain('Phone: "103"');
    expect(seed).toContain('"Uber One": "107"');
    expect(seed).toContain('Koko: "107"');
    expect(seed).toContain('targetAmount: "100000.00"');
    expect(seed).toContain('currentAmount: "20000.00"');
  });

  it("adds the savings target with a safe non-null forward migration", () => {
    const migration = read("prisma/migrations/20260830_audit_seed_settings/migration.sql");
    expect(migration).toContain('ADD COLUMN "monthlySavingsTarget" DECIMAL(14,2) NOT NULL DEFAULT 20000');
    expect(migration).toContain('CHECK ("monthlySavingsTarget" >= 0)');
  });

  it("drops the temporary historical check-in answer default after backfill", () => {
    const task12Migration = read("prisma/migrations/20260829_task12_impulse_checkin/migration.sql");
    expect(task12Migration).toContain('ALTER COLUMN "followedPlan" DROP DEFAULT');
  });
});
