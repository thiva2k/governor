import { DashboardView } from "../../../components/dashboard/dashboard-view";
import { getDashboardViewModel } from "../../../lib/dashboard/dashboard-service";
import { authorizeSessionOwner } from "../../../lib/policy/server-action-auth";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function DashboardPage() {
  const ownerId = await authorizeSessionOwner();
  const result = await getDashboardViewModel(ownerId);
  if (result.kind === "empty") return <section className="empty-state" role="status"><h1>Dashboard setup required</h1><p>{result.message}</p></section>;
  return <DashboardView model={result.model} />;
}
