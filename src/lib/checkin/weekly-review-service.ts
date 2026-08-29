import "server-only";

import { MoneyValue } from "../domain/money";
import { getPrisma } from "../prisma";
import { buildWeeklyReview, type WeeklyReviewModel } from "./weekly-review";

function localDate(value: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Colombo", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(value);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function mondayOf(date: string): string {
  const instant = new Date(`${date}T00:00:00.000Z`);
  const offset = (instant.getUTCDay() + 6) % 7;
  instant.setUTCDate(instant.getUTCDate() - offset);
  return instant.toISOString().slice(0, 10);
}

function endOfWeek(weekStart: string): Date {
  const value = new Date(`${weekStart}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + 7);
  return value;
}

function sum(values: readonly { amount: { toFixed: (digits: number) => string } }[]): string {
  return values.reduce((total, value) => total.add(MoneyValue.parse(value.amount.toFixed(2))), MoneyValue.parse("0.00")).raw;
}

/** Builds a weekly-review projection only from owner-scoped persisted facts. */
export async function getWeeklyReviewViewModel(userId: string, now = new Date()): Promise<WeeklyReviewModel> {
  const prisma = getPrisma();
  const weekStart = mondayOf(localDate(now));
  const start = new Date(`${weekStart}T00:00:00.000Z`);
  const end = endOfWeek(weekStart);
  const [transactions, postings, impulses, checkins, budgets] = await Promise.all([
    prisma.transaction.findMany({ where: { userId, state: "POSTED", effectiveDate: { gte: start, lt: end }, kind: { in: ["INCOME", "EXPENSE"] } }, select: { kind: true, amount: true } }),
    prisma.transactionPosting.findMany({ where: { userId, status: "CLEARED", effectiveDate: { gte: start, lt: end }, direction: "DEBIT", account: { isSpendingAccount: true }, transaction: { state: "POSTED", kind: "EXPENSE" }, category: { isNot: null } }, include: { category: { select: { name: true } } } }),
    prisma.impulsePurchase.findMany({ where: { userId, state: { in: ["SKIPPED", "EXPIRED"] }, decidedAt: { gte: start, lt: end } }, select: { amount: true } }),
    prisma.financialCheckin.count({ where: { userId, effectiveLocalDate: { gte: start, lt: end } } }),
    prisma.budget.findMany({ where: { userId, isArchived: false }, include: { category: { select: { name: true } } } }),
  ]);
  const categoryTotals = new Map<string, string>();
  for (const posting of postings) {
    if (posting.category === null) continue;
    const current = categoryTotals.get(posting.category.name) ?? "0.00";
    categoryTotals.set(posting.category.name, MoneyValue.parse(current).add(MoneyValue.parse(posting.amount.toFixed(2))).raw);
  }
  const budgetLimits = new Map(budgets.map((budget) => [budget.category.name, budget.limitAmount.toFixed(2)]));
  return buildWeeklyReview({
    weekStart,
    income: sum(transactions.filter((transaction) => transaction.kind === "INCOME")),
    spent: sum(transactions.filter((transaction) => transaction.kind === "EXPENSE")),
    categoryTotals: [...categoryTotals.entries()].map(([name, amount]) => ({ name, amount, budgetLimit: budgetLimits.get(name) })),
    impulseAvoided: sum(impulses),
    checkins: { completed: checkins, planned: 7 },
  });
}
