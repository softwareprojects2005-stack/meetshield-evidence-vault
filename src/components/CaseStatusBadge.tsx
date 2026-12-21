import { Badge } from "@/components/ui/badge";
import type { CaseStatus } from "@/lib/meetshield-data";
import type { SupportedLanguage } from "@/lib/preferences";
import { getLocalizedCaseStatusLabel } from "@/lib/workspace-copy";

const statusStyles: Record<CaseStatus, string> = {
  OPEN: "border-chart-1/25 bg-chart-1/10 text-chart-1",
  ANALYZING: "border-chart-4/25 bg-chart-4/10 text-chart-4",
  PENDING_REVIEW: "border-chart-3/25 bg-chart-3/10 text-chart-3",
  CLOSED: "border-muted-foreground/20 bg-muted text-muted-foreground",
};

export function CaseStatusBadge({
  status,
  language = "en",
}: {
  status: CaseStatus;
  language?: SupportedLanguage;
}) {
  return (
    <Badge variant="outline" className={`gap-1.5 px-2.5 py-1 ${statusStyles[status]}`}>
      <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
      {getLocalizedCaseStatusLabel(status, language)}
    </Badge>
  );
}
