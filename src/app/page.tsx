const tiles = [
  "SAFE TO SPEND",
  "UPCOMING OBLIGATIONS",
  "DAILY BUFFER",
];

export default function HomePage() {
  return (
    <main className="flex flex-1 flex-col gap-5">
      <header className="space-y-1">
        <p className="text-xs uppercase tracking-[0.2em] text-[var(--muted-foreground)]">
          Governor
        </p>
        <h1 className="text-3xl font-semibold text-[var(--foreground)]">Governor</h1>
        <p className="text-sm text-[var(--muted-foreground)]">
          Mobile-first finance discipline shell.
        </p>
      </header>

      <section className="grid gap-4">
        {tiles.map((tile) => (
          <article
            key={tile}
            className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4 shadow-sm"
          >
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--muted-foreground)]">
              {tile}
            </p>
            <p className="mt-2 text-3xl font-bold text-[var(--foreground)]">Rs. 0.00</p>
          </article>
        ))}
      </section>

      <nav
        aria-label="Primary"
        className="mt-auto grid grid-cols-5 gap-2 rounded-2xl border border-[var(--border)] bg-[var(--muted)] p-2"
      >
        {["Home", "Transactions", "Add", "Goals", "More"].map((item) => (
          <button
            key={item}
            type="button"
            className="rounded-xl bg-white px-2 py-3 text-xs font-medium text-[var(--foreground)]"
          >
            {item}
          </button>
        ))}
      </nav>
    </main>
  );
}
