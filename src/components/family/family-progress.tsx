import { getTranslations } from "next-intl/server";
import type { EnrollmentHistory } from "@/lib/queries/progress";
import type { RequestState } from "@/lib/queries/family";
import { ProgressHistoryCard } from "@/components/progress/history-card";
import { RequestUpdateButton } from "./request-button";

/** Course-by-course progress for a student or parent, each with its "request update" button. */
export async function FamilyProgress({ studentId, history, requests, today }: { studentId: string; history: EnrollmentHistory[]; requests: Record<string, RequestState>; today: string }) {
  const t = await getTranslations("family");
  const actions = Object.fromEntries(history.filter((e) => e.status === "active").map((e) => [
    e.enrollment_id,
    <RequestUpdateButton key={e.enrollment_id} studentId={studentId} enrollmentId={e.enrollment_id} state={requests[e.enrollment_id]} today={today} />,
  ]));
  return <ProgressHistoryCard history={history} today={today} title={t("progressTitle")} subtitle={t("progressSubtitle")} actions={actions} />;
}
