import BottomNav from "../../components/navigation/bottom-nav";
import InstallBanner from "../../components/pwa/install-banner";

export default function FinancialAppLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className="app-shell">
      <div className="app-shell-content">
        <main className="screen-reveal app-main">
          {children}
        </main>
        <InstallBanner />
        <BottomNav />
      </div>
    </div>
  );
}
