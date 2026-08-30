"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

type SymbolName = "home" | "transactions" | "add" | "goals" | "more";

interface NavigationItem {
  readonly href: string;
  readonly label: string;
  readonly symbol: SymbolName;
  readonly ariaLabel?: string;
  readonly prominent?: boolean;
}

const navigationItems: readonly NavigationItem[] = [
  { href: "/", label: "Home", symbol: "home" },
  { href: "/transactions", label: "Transactions", symbol: "transactions" },
  { href: "/add", label: "Add", ariaLabel: "Add transaction", prominent: true, symbol: "add" },
  { href: "/goals", label: "Goals", symbol: "goals" },
  { href: "/more", label: "More", symbol: "more" },
] as const;

const symbols: Record<SymbolName, ReactNode> = {
  home: <><path d="M4 10.5 12 4l8 6.5" /><path d="M6.5 9.5V20h11V9.5" /></>,
  transactions: <><path d="M4 7h14" /><path d="m15 4 3 3-3 3" /><path d="M20 17H6" /><path d="m9 14-3 3 3 3" /></>,
  add: <><path d="M12 5v14" /><path d="M5 12h14" /></>,
  goals: <><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="3" /><path d="M12 4v2M20 12h-2" /></>,
  more: <><circle cx="5" cy="12" fill="currentColor" r="1" stroke="none" /><circle cx="12" cy="12" fill="currentColor" r="1" stroke="none" /><circle cx="19" cy="12" fill="currentColor" r="1" stroke="none" /></>,
};

export default function BottomNav() {
  const pathname = usePathname();

  return (
    <nav aria-label="Primary navigation" className="bottom-nav">
      {navigationItems.map(({ ariaLabel, href, label, prominent, symbol }) => (
        <Link
          aria-current={href === pathname || (href === "/" && pathname === "/dashboard") ? "page" : undefined}
          aria-label={ariaLabel}
          className={`${prominent ? "bottom-nav-add" : "bottom-nav-item"}${href === pathname || (href === "/" && pathname === "/dashboard") ? " is-active" : ""}`}
          href={href}
          key={href}
        >
          <svg aria-hidden="true" className="bottom-nav-symbol" data-testid="nav-symbol" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.7} viewBox="0 0 24 24">
            {symbols[symbol]}
          </svg>
          <span className="bottom-nav-label">{label}</span>
        </Link>
      ))}
    </nav>
  );
}
