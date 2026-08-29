import { FinancialSettingsForm } from "../../../components/settings/financial-settings-form";
import { saveFinancialSettingsAction, setProtectedSavingsVisibilityAction } from "./actions";
import { formatLkr } from "../../../lib/format";
import { authorizeSessionOwner } from "../../../lib/policy/server-action-auth";
import { createSettingsService } from "../../../lib/settings/settings-service";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function SettingsPage() {
  const service = createSettingsService();
  const ownerId = await authorizeSessionOwner();
  const [settings, budgets] = await Promise.all([service.findForOwner(ownerId), service.listBudgetDefaults(ownerId)]);
  if (settings === null) return <section className="empty-state" role="status"><h1>Settings unavailable</h1><p>Financial defaults have not been configured.</p></section>;
  return <div className="screen-stack"><header className="page-heading"><p className="eyebrow">Financial defaults</p><h1>Settings</h1></header><section className="section-panel"><h2>Protected savings visibility</h2><p>{settings.protectedSavingsHidden ? "Protected balance is hidden on the dashboard." : "Protected balance is visible on the dashboard."}</p><form action={setProtectedSavingsVisibilityAction}><input name="expectedVersion" type="hidden" value={settings.version} /><input name="idempotencyKey" type="hidden" value={`settings-visibility-${settings.version}`} /><button name="visibility" type="submit" value={settings.protectedSavingsHidden ? "VISIBLE" : "HIDDEN"}>{settings.protectedSavingsHidden ? "Show protected balance" : "Hide protected balance"}</button></form></section><section className="section-panel"><h2>Current financial defaults</h2><dl className="category-totals"><div><dt>Monthly income</dt><dd>{formatLkr(settings.monthlyIncome)}</dd></div><div><dt>Monthly savings target</dt><dd>{formatLkr(settings.monthlySavingsTarget)}</dd></div><div><dt>Safety buffer</dt><dd>{formatLkr(settings.safetyBuffer)}</dd></div><div><dt>Emergency reserve threshold</dt><dd>{formatLkr(settings.emergencyThreshold)}</dd></div><div><dt>Emergency mode</dt><dd>{settings.emergencyMode}</dd></div></dl></section><section className="section-panel"><h2>Financial preferences</h2><FinancialSettingsForm action={saveFinancialSettingsAction} budgets={budgets} settings={settings} /><p className="quiet-copy">Changes are version-checked and saved from your persisted defaults, categories, cooldown policy, and notification preferences.</p></section></div>;
}
