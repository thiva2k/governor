import { WeeklyReviewView } from "../../../components/weekly-review/weekly-review-view";
import { getWeeklyReviewViewModel } from "../../../lib/checkin/weekly-review-service";
import { authorizeSessionOwner } from "../../../lib/policy/server-action-auth";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function WeeklyReviewPage() {
  return <WeeklyReviewView review={await getWeeklyReviewViewModel(await authorizeSessionOwner())} />;
}
