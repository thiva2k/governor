import { MoneyValue } from "./domain/money";

/** Formats only canonical money strings at the presentation boundary. */
export function formatLkr(value: string): string {
  const amount = MoneyValue.parse(value).raw;
  const negative = amount.startsWith("-");
  const [whole, fraction] = (negative ? amount.slice(1) : amount).split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `LKR ${negative ? "-" : ""}${grouped}.${fraction}`;
}

export function formatColomboDate(value: string): string {
  const date = new Date(`${value}T00:00:00.000Z`);
  return new Intl.DateTimeFormat("en-LK", {
    timeZone: "Asia/Colombo",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}
