"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const navigationItems = [
  { href: "/", label: "Home" },
  { href: "/transactions", label: "Transactions" },
  { href: "/add", label: "Add", ariaLabel: "Add transaction", prominent: true },
  { href: "/goals", label: "Goals" },
  { href: "/more", label: "More" },
];

export default function BottomNav() {
  const pathname = usePathname();

  return (
    <nav aria-label="Primary navigation" className="bottom-nav">
      {navigationItems.map(({ ariaLabel, href, label, prominent }) => (
        <Link
          aria-current={href === pathname || (href === "/" && pathname === "/dashboard") ? "page" : undefined}
          aria-label={ariaLabel}
          className={`${prominent ? "bottom-nav-add" : "bottom-nav-item"}${href === pathname || (href === "/" && pathname === "/dashboard") ? " is-active" : ""}`}
          href={href}
          key={href}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
