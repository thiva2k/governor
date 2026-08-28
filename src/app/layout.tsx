import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Governor",
  description: "Private, mobile-first finance discipline shell.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[var(--background)] text-[var(--foreground)]">
        <div className="mx-auto flex min-h-screen w-full max-w-md flex-col border-x border-[var(--border)] px-4 py-6 sm:px-6">
          {children}
        </div>
      </body>
    </html>
  );
}
