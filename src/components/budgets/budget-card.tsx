import Link from "next/link";

import { budgetDisplay } from "../../lib/domain/budget";
import { formatLkr } from "../../lib/format";

export interface BudgetCardData {
  readonly id: string;
  readonly name: string;
  readonly limitAmount: string;
  readonly spentAmount: string;
  readonly priority: boolean;
  readonly remaining?: string;
  readonly overage?: string;
  readonly percentage?: string;
}

const decisionOptions = [
  { label: "Continue anyway", href: "/budgets" },
  { label: "Reduce another category", href: "/budgets" },
  { label: "Use next month's allowance", href: "/payday" },
  { label: "Review spending", href: "/transactions" },
] as const;

export function BudgetCard({ budget, amountSeparator = "of", headingLevel = "h2" }: {
  readonly budget: BudgetCardData;
  readonly amountSeparator?: "of" | "/";
  readonly headingLevel?: "h2" | "h3";
}) {
  const display = budgetDisplay(budget.spentAmount, budget.limitAmount);
  const remaining = budget.remaining ?? display.remaining;
  const overage = budget.overage ?? display.overage;
  const percentage = budget.percentage ?? display.percentage;
  const Heading = headingLevel;
  const exceeded = overage !== "0.00";
  return (
    <li aria-label={`${budget.name} budget`} className={budget.priority || exceeded ? "budget-row ledger-rule-strong priority-row" : "budget-row"}>
      <div className="budget-card-heading">
        <Heading>{budget.name}</Heading>
        {budget.priority ? <p className="priority-label">PRIORITY</p> : null}
      </div>
      <p className="budget-amount">{formatLkr(budget.spentAmount)} {amountSeparator} {formatLkr(budget.limitAmount)}</p>
      <p className={exceeded ? "attention-copy" : "quiet-copy"}>
        {exceeded ? `Budget exceeded by ${formatLkr(overage)}.` : `${formatLkr(remaining)} remaining.`}
      </p>
      <p className="budget-percent">{percentage}% consumed</p>
      {exceeded ? (
        <ul className="budget-options" aria-label={`Options for ${budget.name} overage`}>
          {decisionOptions.map((option) => <li key={option.label}><Link href={option.href}>{option.label}</Link></li>)}
        </ul>
      ) : null}
    </li>
  );
}
