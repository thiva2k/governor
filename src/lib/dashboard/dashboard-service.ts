import "server-only";

import { calculateSafeToSpend } from "../domain/safe-to-spend";
import { budgetDisplay } from "../domain/budget";
import { MoneyValue } from "../domain/money";
import type { DashboardViewModel } from "../../components/dashboard/dashboard-view";
import { getPrisma } from "../prisma";

export type DashboardQueryResult =
  | { readonly kind: "empty"; readonly message: string }
  | { readonly kind: "ready"; readonly model: DashboardViewModel };

function localDate(value: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Colombo", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(value);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function addDays(value: Date, days: number): string {
  const next = new Date(value.getTime() + days * 86_400_000);
  return localDate(next);
}

function sum(values: readonly string[]): string {
  return values.reduce((total, value) => total.add(MoneyValue.parse(value)), MoneyValue.parse("0.00")).raw;
}

function compareMoney(left: MoneyValue, right: MoneyValue): number {
  const difference = left.subtract(right).raw;
  if (difference === "0.00") return 0;
  return difference.startsWith("-") ? -1 : 1;
}

function paydayAllocationState(cycleState: string, isReserved: boolean): "PROPOSED" | "CONFIRMED" | "RESERVED" {
  if (!isReserved) return "PROPOSED";
  if (cycleState === "CONFIRMED") return "CONFIRMED";
  return cycleState === "ALLOCATED" || cycleState === "ACTIVE" ? "RESERVED" : "PROPOSED";
}

function budgetIntervention(budgets: DashboardViewModel["budgets"]): string | null {
  const exceeded = budgets
    .map((budget) => ({ ...budget, overage: MoneyValue.parse(budget.spentAmount).subtract(MoneyValue.parse(budget.limitAmount)) }))
    .filter((budget) => !budget.overage.raw.startsWith("-") && budget.overage.raw !== "0.00")
    .sort((left, right) => compareMoney(right.overage, left.overage) || (left.name < right.name ? -1 : left.name > right.name ? 1 : 0))[0];
  return exceeded === undefined ? null : `${exceeded.name} is over its budget by LKR ${exceeded.overage.raw}.`;
}

/** Owner-scoped, fully serialized dashboard projection. Protected balances are omitted when hidden. */
export async function getDashboardViewModel(userId: string, now = new Date()): Promise<DashboardQueryResult> {
  const prisma = getPrisma();
  const today = localDate(now);
  const monthStart = `${today.slice(0, 7)}-01`;
  const [settings, budgets, postings, occurrences, impulses, goal, payday] = await Promise.all([
    prisma.userSettings.findUnique({ where: { userId } }),
    prisma.budget.findMany({ where: { userId, isArchived: false }, include: { category: { select: { name: true } } }, orderBy: { name: "asc" } }),
    prisma.transactionPosting.findMany({
      where: { userId },
      include: { account: { select: { isSpendingAccount: true } }, transaction: { select: { state: true, kind: true } }, category: { select: { name: true } } },
    }),
    prisma.recurringOccurrence.findMany({ where: { recurringExpense: { userId } }, include: { recurringExpense: { select: { priority: true } } } }),
    prisma.impulsePurchase.findMany({ where: { userId, state: { in: ["SKIPPED", "EXPIRED"] } }, select: { amount: true } }),
    prisma.savingsGoal.findFirst({ where: { userId, state: "ACTIVE" }, include: { milestones: { where: { state: { not: "UNLOCKED" } }, orderBy: { amount: "asc" }, take: 1 } }, orderBy: { createdAt: "asc" } }),
    prisma.paydayCycle.findFirst({
      where: { userId, state: { in: ["OPEN", "PROPOSED", "CONFIRMED", "ALLOCATED", "ACTIVE"] } },
      include: { allocations: { select: { id: true, amount: true, isReserved: true, isRepresented: true } } },
      orderBy: { endDate: "asc" },
    }),
  ]);
  if (settings === null) return { kind: "empty", message: "Financial settings are not configured yet." };

  const spendingThisMonth = new Map<string, string[]>();
  const spendingToday: string[] = [];
  for (const posting of postings) {
    const effectiveDate = localDate(posting.effectiveDate);
    if (effectiveDate < monthStart || effectiveDate > today || posting.status !== "CLEARED" || posting.transaction.state !== "POSTED" || posting.transaction.kind !== "EXPENSE" || posting.reversed || !posting.account.isSpendingAccount || posting.direction !== "CREDIT") continue;
    if (effectiveDate === today) spendingToday.push(posting.amount.toFixed(2));
    if (posting.category === null) continue;
    const values = spendingThisMonth.get(posting.category.name) ?? [];
    values.push(posting.amount.toFixed(2));
    spendingThisMonth.set(posting.category.name, values);
  }
  const budgetItems = budgets.map((budget) => Object.freeze({
    id: budget.id,
    name: budget.category.name,
    limitAmount: budget.limitAmount.toFixed(2),
    spentAmount: sum(spendingThisMonth.get(budget.category.name) ?? []),
    priority: budget.category.name === "Food Delivery",
    ...budgetDisplay(sum(spendingThisMonth.get(budget.category.name) ?? []), budget.limitAmount.toFixed(2)),
  }));
  const safe = calculateSafeToSpend({
    nextSalaryLocalDate: payday === null ? today : localDate(payday.endDate),
    postings: postings.map((posting) => ({ id: posting.id, accountId: posting.accountId, isSpendingAccount: posting.account.isSpendingAccount, amount: MoneyValue.parse(posting.amount.toFixed(2)), direction: posting.direction, status: posting.status, transactionState: posting.transaction.state, transactionKind: posting.transaction.kind })),
    recurringOccurrences: occurrences.map((occurrence) => ({ id: occurrence.id, priority: occurrence.recurringExpense.priority, state: occurrence.state, dueLocalDate: localDate(occurrence.dueDate), remainingAmount: MoneyValue.parse(occurrence.amountDue.minus(occurrence.amountPaid).toFixed(2)) })),
    paydayAllocations: payday?.allocations.map((allocation) => ({
      id: allocation.id,
      state: paydayAllocationState(payday.state, allocation.isReserved),
      remainingAmount: MoneyValue.parse(allocation.amount.toFixed(2)),
      representedByClearedPosting: allocation.isRepresented,
    })) ?? [],
    safetyBuffer: MoneyValue.parse(settings.safetyBuffer.toFixed(2)),
  });
  const dueWithin = (days: number) => sum(occurrences
    .filter((occurrence) => {
      const due = localDate(occurrence.dueDate);
      return due >= today && due <= addDays(now, days) && !["PAID", "SKIPPED", "CANCELLED"].includes(occurrence.state);
    })
    .map((occurrence) => occurrence.amountDue.minus(occurrence.amountPaid).toFixed(2)));
  const exitFund = goal === null ? null : settings.protectedSavingsHidden
    ? { hidden: true as const, name: goal.name, nextMilestone: goal.milestones[0]?.amount.toFixed(2) ?? null }
    : { hidden: false as const, name: goal.name, currentAmount: goal.currentAmount.toFixed(2), targetAmount: goal.targetAmount.toFixed(2), progress: MoneyValue.parse(goal.currentAmount.toFixed(2)).percentOf(MoneyValue.parse(goal.targetAmount.toFixed(2))), nextMilestone: goal.milestones[0]?.amount.toFixed(2) ?? null };
  const model: DashboardViewModel = Object.freeze({
    todaySpent: sum(spendingToday),
    safeToSpend: safe.safeToSpend.raw,
    moneyAvoided: sum(impulses.map((impulse) => impulse.amount.toFixed(2))),
    upcoming: Object.freeze({ next7Days: dueWithin(7), next30Days: dueWithin(30) }),
    budgets: Object.freeze(budgetItems),
    exitFund: exitFund === null ? null : Object.freeze(exitFund),
    intervention: safe.safeToSpend.raw.startsWith("-") ? `Safe-to-spend is below zero by LKR ${safe.safeToSpend.raw.slice(1)}.` : budgetIntervention(budgetItems),
  });
  return Object.freeze({ kind: "ready", model });
}
