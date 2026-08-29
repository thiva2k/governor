"use client";

export default function AppError({ reset }: { readonly reset: () => void }) {
  return <section className="error-state" role="alert"><h1>Financial data is unavailable</h1><p>No financial details were displayed. Check your connection and try again.</p><button onClick={reset} type="button">Try again</button></section>;
}
