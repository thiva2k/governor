import "dotenv/config";
import { fileURLToPath } from "node:url";

import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { configuredGithubProviderAccountId } from "../src/lib/auth/identity";
import { DEFAULT_IMPULSE_COOLDOWN_RULES } from "../src/lib/domain/impulse";

const ids = {
  user: "00000000-0000-4000-8000-000000000001",
  settings: "00000000-0000-4000-8000-000000000002",
  spending: "00000000-0000-4000-8000-000000000003",
  savings: "00000000-0000-4000-8000-000000000004",
  goal: "00000000-0000-4000-8000-000000000005",
  clearing: "00000000-0000-4000-8000-000000000006",
  salary: "00000000-0000-4000-8000-000000000007",
  salaryPosting: "00000000-0000-4000-8000-000000000008",
  salaryClearing: "00000000-0000-4000-8000-000000000009",
} as const;

const categories = [
  ["transport", "Transport", "ESSENTIAL", "18000.00"],
  ["food-delivery", "Food Delivery", "DISCRETIONARY", "10000.00"],
  ["internet", "Internet", "ESSENTIAL", "2500.00"],
  ["phone", "Phone", "ESSENTIAL", "2500.00"],
  ["chatgpt", "ChatGPT", "DISCRETIONARY", "7000.00"],
  ["uber-one", "Uber One", "DISCRETIONARY", "599.00"],
  ["food-aunt", "Food/aunt", "ESSENTIAL", "10000.00"],
  ["subscriptions", "Subscriptions", "DISCRETIONARY", "10000.00"],
] as const;

export const defaultMerchantRules = [
  { id: "300", categoryId: "101", pattern: "Uber Eats", priority: 0 },
  { id: "302", categoryId: "107", pattern: "Uber One", priority: 1 },
  { id: "303", categoryId: "107", pattern: "Apple", priority: 2 },
  { id: "304", categoryId: "107", pattern: "iCloud", priority: 3 },
  { id: "305", categoryId: "107", pattern: "OpenAI", priority: 4 },
  { id: "306", categoryId: "107", pattern: "ChatGPT", priority: 5 },
  { id: "307", categoryId: "107", pattern: "Truecaller", priority: 6 },
  { id: "301", categoryId: "100", pattern: "Uber", priority: 7 },
] as const;

export const seedUuid = (suffix: string) => `00000000-0000-4000-8000-${suffix.padStart(12, "0")}`;

export async function upsertSeedGithubAuthAccount(
  prisma: Pick<PrismaClient, "authAccount">,
  environment: { ALLOWED_GITHUB_PROVIDER_ACCOUNT_ID?: string } = {
    ALLOWED_GITHUB_PROVIDER_ACCOUNT_ID: process.env.ALLOWED_GITHUB_PROVIDER_ACCOUNT_ID,
  },
): Promise<boolean> {
  const providerAccountId = configuredGithubProviderAccountId(environment);
  if (!providerAccountId) return false;

  await prisma.authAccount.upsert({
    where: { provider_providerAccountId: { provider: "github", providerAccountId } },
    update: { userId: ids.user, type: "oauth" },
    create: {
      id: seedUuid("900"),
      userId: ids.user,
      type: "oauth",
      provider: "github",
      providerAccountId,
    },
  });
  return true;
}

async function main() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is required to seed");
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });

  try {
    await prisma.user.upsert({
      where: { id: ids.user },
      update: {},
      create: { id: ids.user, name: "Governor local sample" },
    });
    await upsertSeedGithubAuthAccount(prisma);
    await prisma.userSettings.upsert({
      where: { userId: ids.user },
      update: {},
      create: {
        id: ids.settings, userId: ids.user, monthlyIncome: "80000.00", monthlySavingsTarget: "20000.00",
        cooldownRules: DEFAULT_IMPULSE_COOLDOWN_RULES,
        notificationPreferences: { dailySummary: true, weeklyReview: true, budgetInterventions: true },
      },
    });
    for (const account of [
      { id: ids.spending, name: "Commercial Bank spending account", bank: "Commercial Bank", accountType: "SPENDING" as const, currentBalance: "25345.88", isSpendingAccount: true },
      { id: ids.savings, name: "HNB protected savings/Exit Fund", bank: "HNB", accountType: "SAVINGS" as const, currentBalance: "20000.00", isSavingsAccount: true, isProtectedSavings: true },
      { id: ids.clearing, name: "Expense clearing ledger", accountType: "OTHER" as const, currentBalance: "0.00" },
    ]) {
      await prisma.financialAccount.upsert({ where: { id: account.id }, update: {}, create: { userId: ids.user, ...account } });
    }
    for (let index = 0; index < categories.length; index += 1) {
      const [key, name, kind, limitAmount] = categories[index]!;
      const categoryId = seedUuid(String(100 + index));
      await prisma.category.upsert({ where: { id: categoryId }, update: {}, create: { id: categoryId, userId: ids.user, name, kind } });
      await prisma.budget.upsert({ where: { userId_categoryId: { userId: ids.user, categoryId } }, update: {}, create: { id: seedUuid(String(200 + index)), userId: ids.user, categoryId, name: `${name} default`, limitAmount } });
    }
    for (const rule of defaultMerchantRules) {
      await prisma.merchantRule.upsert({
        where: { id: seedUuid(rule.id) },
        update: {},
        create: { id: seedUuid(rule.id), userId: ids.user, categoryId: seedUuid(rule.categoryId), matchType: "CONTAINS", pattern: rule.pattern, priority: rule.priority },
      });
    }
    await prisma.recurringExpense.upsert({ where: { id: seedUuid("400") }, update: {}, create: { id: seedUuid("400"), userId: ids.user, name: "Koko final", amount: "2700.00", priority: "IMPORTANT", dueDay: 28, isEnabled: false, isOneOff: true } });
    await prisma.recurringExpense.upsert({ where: { id: seedUuid("401") }, update: {}, create: { id: seedUuid("401"), userId: ids.user, name: "Aunt obligation", amount: "5000.00", priority: "IMPORTANT", dueDay: 15 } });
    await prisma.savingsGoal.upsert({ where: { id: ids.goal }, update: { targetAmount: "100000.00", currentAmount: "20000.00" }, create: { id: ids.goal, userId: ids.user, name: "Exit Fund", targetAmount: "100000.00", currentAmount: "20000.00" } });
    for (const [index, amount] of ["100000.00", "250000.00", "500000.00"].entries()) {
      await prisma.savingsMilestone.upsert({ where: { savingsGoalId_amount: { savingsGoalId: ids.goal, amount } }, update: {}, create: { id: seedUuid(String(500 + index)), savingsGoalId: ids.goal, amount } });
    }
    await prisma.transaction.upsert({ where: { id: ids.salary }, update: {}, create: { id: ids.salary, userId: ids.user, kind: "INCOME", amount: "80000.00", effectiveDate: new Date("2026-08-28T00:00:00.000Z"), notes: "Seed salary income", source: "PAYDAY", idempotencyKey: "seed-salary-2026-08-28" } });
    await prisma.transactionPosting.upsert({ where: { id: ids.salaryPosting }, update: { accountId: ids.spending, amount: "80000.00", direction: "DEBIT", merchant: "Employer salary", effectiveDate: new Date("2026-08-28T00:00:00.000Z"), notes: "Seed salary income", source: "PAYDAY" }, create: { id: ids.salaryPosting, userId: ids.user, transactionId: ids.salary, accountId: ids.spending, amount: "80000.00", direction: "DEBIT", merchant: "Employer salary", effectiveDate: new Date("2026-08-28T00:00:00.000Z"), notes: "Seed salary income", source: "PAYDAY" } });
    await prisma.transactionPosting.upsert({ where: { id: ids.salaryClearing }, update: { accountId: ids.clearing, amount: "80000.00", direction: "CREDIT", merchant: "Employer salary", effectiveDate: new Date("2026-08-28T00:00:00.000Z"), notes: "Seed balancing posting", source: "PAYDAY" }, create: { id: ids.salaryClearing, userId: ids.user, transactionId: ids.salary, accountId: ids.clearing, amount: "80000.00", direction: "CREDIT", merchant: "Employer salary", effectiveDate: new Date("2026-08-28T00:00:00.000Z"), notes: "Seed balancing posting", source: "PAYDAY" } });
    const sampleCategoryIds: Record<string, string> = { Uber: "100", "Uber Eats": "101", Internet: "102", Phone: "103", "Uber One": "107", Koko: "107" };
    for (const [index, sample] of [["Uber", "16811.02"], ["Uber Eats", "29248.10"], ["Internet", "2796.00"], ["Phone", "2500.00"], ["Uber One", "599.00"], ["Koko", "2700.00"]].entries()) {
      const [merchant, amount] = sample;
      const transactionId = seedUuid(String(600 + index));
      const categoryId = seedUuid(sampleCategoryIds[merchant]!);
      await prisma.transaction.upsert({ where: { id: transactionId }, update: {}, create: { id: transactionId, userId: ids.user, kind: "EXPENSE", amount, effectiveDate: new Date("2026-08-28T00:00:00.000Z"), source: "MANUAL" } });
      await prisma.transactionPosting.upsert({ where: { id: seedUuid(String(700 + index)) }, update: { accountId: ids.spending, categoryId, amount, direction: "CREDIT", merchant, effectiveDate: new Date("2026-08-28T00:00:00.000Z") }, create: { id: seedUuid(String(700 + index)), userId: ids.user, transactionId, accountId: ids.spending, categoryId, amount, direction: "CREDIT", merchant, effectiveDate: new Date("2026-08-28T00:00:00.000Z") } });
      await prisma.transactionPosting.upsert({ where: { id: seedUuid(String(800 + index)) }, update: { accountId: ids.clearing, amount, direction: "DEBIT", merchant, effectiveDate: new Date("2026-08-28T00:00:00.000Z"), notes: "Seed balancing posting" }, create: { id: seedUuid(String(800 + index)), userId: ids.user, transactionId, accountId: ids.clearing, amount, direction: "DEBIT", merchant, effectiveDate: new Date("2026-08-28T00:00:00.000Z"), notes: "Seed balancing posting" } });
    }
  } finally { await prisma.$disconnect(); }
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) void main();
