import BottomNav from "../../components/navigation/bottom-nav";
import InstallBanner from "../../components/pwa/install-banner";

export default function FinancialAppLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className="app-shell">
      <div className="app-shell-content">
        <main className="screen-reveal mx-auto flex min-h-full w-full max-w-6xl flex-col px-4 py-6 sm:px-6 lg:px-8">
          {children}
        </main>
        <InstallBanner />
        <BottomNav />
      </div>
    </div>
  );
}
