import type { Metadata, Viewport } from "next";
import BottomNav from "../components/navigation/bottom-nav";
import InstallBanner from "../components/pwa/install-banner";
import ServiceWorkerRegistrar from "../components/pwa/service-worker-registrar";
import "./globals.css";

export const metadata: Metadata = {
  title: "Governor",
  description: "Private finance discipline for deliberate spending.",
  manifest: "/manifest.webmanifest",
  icons: {
    apple: "/icons/apple-touch-icon.png",
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Governor",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  colorScheme: "light dark",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f8fafc" },
    { media: "(prefers-color-scheme: dark)", color: "#0b1f3a" },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="app-shell">
        <ServiceWorkerRegistrar />
        <div className="app-shell-content">
          <main className="mx-auto flex min-h-full w-full max-w-6xl flex-col px-4 py-6 sm:px-6 lg:px-8">
            {children}
          </main>
          <InstallBanner />
          <BottomNav />
        </div>
      </body>
    </html>
  );
}
