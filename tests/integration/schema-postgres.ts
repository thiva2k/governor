import "dotenv/config";

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { PrismaPg } from "@prisma/adapter-pg";

import { PrismaClient } from "../../src/generated/prisma/client";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is required for the PostgreSQL integration gate");

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
const userId = "00000000-0000-4000-8000-000000000001";

try {
  const settings = await prisma.userSettings.findUniqueOrThrow({ where: { userId } });
  assert.equal(settings.monthlyIncome.toString(), "80000");
  assert.equal(settings.currency, "LKR");

  const accounts = await prisma.financialAccount.findMany({ where: { userId } });
  assert.equal(accounts.filter((account) => account.isSpendingAccount).length, 1);
  assert.equal(accounts.filter((account) => account.isProtectedSavings).length, 1);
  assert.equal(accounts.find((account) => account.isSpendingAccount)?.currentBalance.toString(), "25345.88");

  const foodDelivery = await prisma.category.findUniqueOrThrow({ where: { userId_name: { userId, name: "Food Delivery" } } });
  const budget = await prisma.budget.findUniqueOrThrow({ where: { userId_categoryId: { userId, categoryId: foodDelivery.id } } });
  assert.equal(budget.limitAmount.toString(), "10000");
  assert.equal(await prisma.transactionPosting.count({ where: { merchant: "Uber Eats" } }), 2);

  const balances = await prisma.$queryRaw<Array<{ transactionId: string; balance: string }>>`
    SELECT "transactionId", SUM(CASE WHEN "direction" = 'DEBIT' THEN "amount" ELSE -"amount" END)::text AS balance
    FROM "TransactionPosting"
    GROUP BY "transactionId"
  `;
  assert.ok(balances.length >= 6);
  assert.ok(balances.every((row) => row.balance === "0.00"));

  const indexes = await prisma.$queryRaw<Array<{ indexname: string }>>`
    SELECT indexname FROM pg_indexes
    WHERE schemaname = 'public'
      AND indexname IN ('FinancialAccount_one_spending_per_user', 'FinancialAccount_one_protected_savings_per_user')
  `;
  assert.deepEqual(indexes.map((row) => row.indexname).sort(), [
    "FinancialAccount_one_protected_savings_per_user",
    "FinancialAccount_one_spending_per_user",
  ]);

  await assert.rejects(
    prisma.$executeRawUnsafe(
      `INSERT INTO "Account" ("id", "userId", "name", "accountType", "currentBalance", "currency", "isSpendingAccount", "isSavingsAccount", "isProtectedSavings", "syncProvider", "syncStatus", "version", "createdAt", "updatedAt") VALUES ('00000000-0000-4000-8000-000000009001', '${userId}', 'second spending', 'SPENDING', 0, 'LKR', true, false, false, 'MANUAL', 'MANUAL', 0, NOW(), NOW())`,
    ),
  );
  await assert.rejects(prisma.$executeRawUnsafe('UPDATE "Transaction" SET "version" = -1 WHERE "id" = \'00000000-0000-4000-8000-000000000600\''));
  await assert.rejects(prisma.$executeRawUnsafe(
    `INSERT INTO "FinancialCheckin" ("id", "userId", "effectiveLocalDate", "submittedAt") VALUES ('00000000-0000-4000-8000-000000009002', '${userId}', '2026-08-29', NOW())`,
  ));

  await prisma.category.update({
    where: { id: foodDelivery.id },
    data: { name: "My delivery category", kind: "ESSENTIAL" },
  });
  execFileSync("pnpm", ["exec", "prisma", "db", "seed"], { stdio: "inherit" });
  const editedCategory = await prisma.category.findUniqueOrThrow({ where: { id: foodDelivery.id } });
  const budgetAfterRerun = await prisma.budget.findUniqueOrThrow({ where: { id: budget.id } });
  assert.equal(editedCategory.name, "My delivery category");
  assert.equal(editedCategory.kind, "ESSENTIAL");
  assert.equal(budgetAfterRerun.categoryId, editedCategory.id);
} finally {
  await prisma.$disconnect();
}
