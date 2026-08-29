import Link from "next/link";

const navigationItems = [
  { href: "/", label: "Home" },
  { href: "/transactions", label: "Transactions" },
  { href: "/add", label: "Add", ariaLabel: "Add transaction", prominent: true },
  { href: "/goals", label: "Goals" },
  { href: "/more", label: "More" },
];

export default function BottomNav() {
  return (
    <nav aria-label="Primary navigation" className="bottom-nav">
      {navigationItems.map(({ ariaLabel, href, label, prominent }) => (
        <Link
          aria-label={ariaLabel}
          className={prominent ? "bottom-nav-add" : "bottom-nav-item"}
          href={href}
          key={href}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
