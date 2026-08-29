import "server-only";

import { MoneyValue } from "../domain/money";
import { budgetDisplay } from "../domain/budget";
import { parseImpulseCooldownPolicy, resolveCooldownForAmount } from "../domain/impulse";
import { LocalDate } from "../domain/time";
import { getPrisma } from "../prisma";

function dateOnly(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function sum(values: readonly string[]): string {
  return values.reduce((total, value) => total.add(MoneyValue.parse(value)), MoneyValue.parse("0.00")).raw;
}

export async function getTransactionPageData(userId: string) {
  const prisma = getPrisma();
  const [transactions, accounts, categories, imports] = await Promise.all([
    prisma.transaction.findMany({ where: { userId }, orderBy: [{ effectiveDate: "desc" }, { createdAt: "desc" }], take: 50, select: { id: true, kind: true, state: true, amount: true, currency: true, effectiveDate: true, notes: true, version: true, postings: { where: { merchant: { not: null } }, orderBy: { createdAt: "asc" }, take: 1, select: { merchant: true } } } }),
    prisma.financialAccount.findMany({ where: { userId }, select: { id: true, name: true, isSpendingAccount: true } }),
    prisma.category.findMany({ where: { userId, isArchived: false }, select: { id: true, name: true } }),
    prisma.importBatch.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 1, select: { id: true, state: true, version: true, createdAt: true, rows: { select: { id: true, state: true, version: true, amount: true, effectiveDate: true, merchant: true, description: true, userLocked: true } } } }),
  ]);
  return Object.freeze({
    transactions: Object.freeze(transactions.map(({ postings, ...transaction }) => Object.freeze({ ...transaction, merchant: postings[0]?.merchant ?? null, amount: transaction.amount.toFixed(2), effectiveDate: dateOnly(transaction.effectiveDate) }))),
    accounts: Object.freeze(accounts), categories: Object.freeze(categories),
    latestImport: imports[0] === undefined ? null : Object.freeze({ id: imports[0].id, state: imports[0].state, version: imports[0].version, createdAt: imports[0].createdAt.toISOString(), rows: Object.freeze(imports[0].rows.map((row) => Object.freeze({ ...row, amount: row.amount.toFixed(2), effectiveDate: dateOnly(row.effectiveDate) }))) }),
  });
}

export async function getBudgetPageData(userId: string, now = new Date()) {
  const prisma = getPrisma();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const [budgets, postings] = await Promise.all([
    prisma.budget.findMany({ where: { userId, isArchived: false }, include: { category: { select: { name: true } } }, orderBy: { name: "asc" } }),
    prisma.transactionPosting.findMany({ where: { userId, status: "CLEARED", direction: "CREDIT", reversed: false, effectiveDate: { gte: monthStart }, account: { isSpendingAccount: true }, transaction: { state: "POSTED", kind: "EXPENSE" }, category: { isNot: null } }, include: { category: { select: { name: true } } } }),
  ]);
  const totals = new Map<string, string[]>();
  for (const posting of postings) {
    if (posting.category === null) continue;
    const rows = totals.get(posting.category.name) ?? [];
    rows.push(posting.amount.toFixed(2));
    totals.set(posting.category.name, rows);
  }
  return Object.freeze(budgets.map((budget) => {
    const version = (budget as { readonly version?: unknown }).version;
    const spentAmount = sum(totals.get(budget.category.name) ?? []);
    return Object.freeze({ id: budget.id, name: budget.category.name, limitAmount: budget.limitAmount.toFixed(2), version: typeof version === "number" ? version : 0, spentAmount, priority: budget.category.name === "Food Delivery", ...budgetDisplay(spentAmount, budget.limitAmount.toFixed(2)) });
  }));
}

export async function getGoalPageData(userId: string) {
  const goals = await getPrisma().savingsGoal.findMany({ where: { userId }, include: { milestones: { orderBy: { amount: "asc" } } }, orderBy: { createdAt: "asc" } });
  return Object.freeze(goals.map((goal) => Object.freeze({ id: goal.id, name: goal.name, targetAmount: goal.targetAmount.toFixed(2), currentAmount: goal.currentAmount.toFixed(2), state: goal.state, version: goal.version, milestones: Object.freeze(goal.milestones.map((milestone) => Object.freeze({ id: milestone.id, amount: milestone.amount.toFixed(2), state: milestone.state, version: milestone.version }))) })));
}

export async function getRecurringPageData(userId: string, now = new Date()) {
  const today = localDateInZone(now, "Asia/Colombo");
  const todayDate = localDateAsDate(today);
  const sevenDays = addLocalDays(todayDate, 7);
  const thirtyDays = addLocalDays(todayDate, 30);
  const terminalStates = new Set(["PAID", "SKIPPED", "CANCELLED"]);
  const olderActionableStates: ("GENERATED" | "DUE" | "OPEN" | "PARTIAL" | "OVERDUE")[] = ["GENERATED", "DUE", "OPEN", "PARTIAL", "OVERDUE"];
  const rows = await getPrisma().recurringExpense.findMany({
    where: { userId },
    include: {
      occurrences: {
        where: { OR: [{ dueDate: { gte: todayDate } }, { state: { in: olderActionableStates } }] },
        orderBy: { dueDate: "asc" },
      },
    },
    orderBy: { dueDay: "asc" },
  });
  const visible = rows.map((row) => ({
    ...row,
    occurrences: row.occurrences.filter((occurrence) => !terminalStates.has(occurrence.state) && (occurrence.dueDate >= todayDate || olderActionableStates.includes(occurrence.state as (typeof olderActionableStates)[number]))).sort((left, right) => left.dueDate.getTime() - right.dueDate.getTime()),
  }));
  const relevant = visible.flatMap((row) => row.occurrences.map((occurrence) => ({ amount: occurrence.amountDue.minus(occurrence.amountPaid).toFixed(2), dueDate: occurrence.dueDate })));
  return Object.freeze({
    recurring: Object.freeze(visible.map((row) => Object.freeze({ id: row.id, categoryId: row.categoryId, name: row.name, amount: row.amount.toFixed(2), priority: row.priority, dueDay: row.dueDay, isEnabled: row.isEnabled, isOneOff: row.isOneOff, occurrences: Object.freeze(row.occurrences.map((occurrence) => Object.freeze({ id: occurrence.id, dueDate: dateOnly(occurrence.dueDate), amountDue: occurrence.amountDue.toFixed(2), amountPaid: occurrence.amountPaid.toFixed(2), state: occurrence.state, version: occurrence.version }))) }))),
    next7Days: sum(relevant.filter((item) => item.dueDate >= todayDate && item.dueDate <= sevenDays).map((item) => item.amount)),
    next30Days: sum(relevant.filter((item) => item.dueDate >= todayDate && item.dueDate <= thirtyDays).map((item) => item.amount)),
  });
}

export async function getImpulsePageData(userId: string) {
  const prisma = getPrisma();
  const [impulses, settings] = await Promise.all([
    prisma.impulsePurchase.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 30, select: { id: true, name: true, reason: true, intent: true, amount: true, state: true, dueAt: true, decisionExpiresAt: true, extensionCount: true, version: true } }),
    prisma.userSettings.findUnique({ where: { userId }, select: { cooldownRules: true, version: true } }),
  ]);
  if (settings === null) throw new RangeError("Impulse cooldown policy is unavailable");
  const policy = parseImpulseCooldownPolicy({ ownerId: userId, version: settings.version, cooldownRules: settings.cooldownRules });
  return Object.freeze(impulses.map((impulse) => {
    const maxExtensions = resolveCooldownForAmount(policy, impulse.amount.toFixed(2)).maxExtensions;
    return Object.freeze({ ...impulse, amount: impulse.amount.toFixed(2), dueAt: impulse.dueAt.toISOString(), decisionExpiresAt: impulse.decisionExpiresAt?.toISOString() ?? null, canExtendWait: impulse.extensionCount < maxExtensions });
  }));
}

export async function getPaydayPageData(userId: string) {
  const cycles = await getPrisma().paydayCycle.findMany({ where: { userId }, include: { allocations: true }, orderBy: { paydayDate: "desc" }, take: 3 });
  return Object.freeze(cycles.map((cycle) => Object.freeze({ id: cycle.id, state: cycle.state, incomeAmount: cycle.incomeAmount.toFixed(2), paydayDate: dateOnly(cycle.paydayDate), version: cycle.version, allocations: Object.freeze(cycle.allocations.map((allocation) => Object.freeze({ id: allocation.id, name: allocation.name, amount: allocation.amount.toFixed(2), isReserved: allocation.isReserved, isRepresented: allocation.isRepresented }))) })));
}

export async function getCheckinPageData(userId: string, now = new Date()) {
  const prisma = getPrisma();
  const settings = await prisma.userSettings.findUnique({ where: { userId }, select: { timeZone: true } });
  const today = localDateInZone(now, settings?.timeZone ?? "Asia/Colombo");
  const record = await prisma.financialCheckin.findFirst({ where: { userId, effectiveLocalDate: new Date(`${today}T00:00:00.000Z`) }, select: { followedPlan: true, reason: true, notes: true, submittedAt: true } });
  return record === null ? null : Object.freeze({ followedPlan: record.followedPlan, reason: record.reason, notes: record.notes, submittedAt: record.submittedAt.toISOString() });
}

export async function getAccountsPageData(userId: string) {
  const rows = await getPrisma().financialAccount.findMany({ where: { userId }, orderBy: [{ isSpendingAccount: "desc" }, { name: "asc" }], select: { id: true, name: true, bank: true, accountType: true, currentBalance: true, isSpendingAccount: true, isSavingsAccount: true, isProtectedSavings: true, syncProvider: true, syncStatus: true, version: true } });
  return Object.freeze(rows.map((row) => Object.freeze({ ...row, currentBalance: row.currentBalance.toFixed(2) })));
}

export async function getActiveCategories(userId: string) {
  const rows = await getPrisma().category.findMany({ where: { userId, isArchived: false }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  return Object.freeze(rows.map((row) => Object.freeze(row)));
}

function localDateInZone(value: Date, zone: string): string {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(value).filter((part) => part.type !== "literal").map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function localDateAsDate(value: string): Date {
  return new Date(`${LocalDate.parse(value).toString()}T00:00:00.000Z`);
}

function addLocalDays(value: Date, days: number): Date {
  const result = new Date(value);
  result.setUTCDate(result.getUTCDate() + days);
  return result;
}
