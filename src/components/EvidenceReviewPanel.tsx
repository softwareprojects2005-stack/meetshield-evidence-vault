import { useEffect, useMemo, memo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock3,
  Download,
  Eye,
  GitBranch,
  Info,
  Layers,
  Scale,
  Search,
  ScanFace,
  ShieldAlert,
  XCircle,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  EvidenceBundleSchema,
  type EvidenceBundle,
  type EvidenceRecord,
} from "@/lib/forensic/evidence-schema";
import {
  buildChronologicalReviewTimeline,
  deriveEvidenceOverview,
  extractObservationDetails,
  filterEvidenceRecords,
  formatSeconds,
  summarizeTraceReferences,
  type EvidenceBranchFilter,
  type EvidenceStatusFilter,
} from "@/lib/forensic/evidence-review";
import type { FaceSamplingResult } from "@/lib/forensic/face-observation";
import type {
  RppgAcquisitionResult,
  RppgChannelObservation,
} from "@/lib/forensic/rppg-observation";
import type { RppgProcessingResult } from "@/lib/forensic/rppg-processing";
import type { SupportedLanguage } from "@/lib/preferences";
import { workspaceText, type WorkspaceCopyKey } from "@/lib/workspace-copy";

const PAGE_SIZE = 10;
const RPPG_AUDIT_PAGE_SIZE = 25;
const RPPG_CONDITION_LABELS: Record<string, WorkspaceCopyKey> = {
  INTERPOLATION_GAPS: "Interpolation gap integrity",
  ROI_INTEGRITY: "ROI integrity",
  ILLUMINATION_STABILITY: "Illumination stability",
  MOTION_ASSESSMENT: "Motion assessment",
  SPATIAL_STABILITY: "Spatial ROI stability",
  SPATIAL_SAMPLE_COVERAGE: "Spatial sample coverage",
  ROI_GEOMETRY: "Candidate ROI geometry",
  ROI_TEMPORAL_CONTINUITY: "ROI temporal continuity",
};

function conditionLabel(
  id: string,
  text: (key: WorkspaceCopyKey, values?: Record<string, string | number>) => string,
): string {
  const copyKey = RPPG_CONDITION_LABELS[id];
  return copyKey ? text(copyKey) : id.replaceAll("_", " ");
}

function observationLabel(
  category: string,
  fallback: string,
  text: (key: WorkspaceCopyKey, values?: Record<string, string | number>) => string,
): string {
  return category === "rppg_acquisition_observation" ? text("rPPG acquisition frame") : fallback;
}

function statusBadgeStyle(status: EvidenceRecord["status"]): string {
  switch (status) {
    case "AVAILABLE":
      return "border-chart-1/35 bg-chart-1/10 text-chart-1";
    case "INCONCLUSIVE":
      return "border-chart-2/35 bg-chart-2/10 text-chart-2";
    case "INSUFFICIENT_QUALITY":
      return "border-destructive/35 bg-destructive/10 text-destructive";
    case "UNAVAILABLE":
      return "border-muted-foreground/30 bg-muted text-muted-foreground";
  }
}

function traceOutcomeStyle(outcome: string): string {
  switch (outcome) {
    case "SATISFIED":
      return "border-chart-1/35 bg-chart-1/10 text-chart-1";
    case "CONFLICTING":
      return "border-destructive/35 bg-destructive/10 text-destructive";
    case "ABSTAINED":
    case "INCONCLUSIVE":
      return "border-chart-2/35 bg-chart-2/10 text-chart-2";
    default:
      return "border-muted-foreground/30 bg-muted text-muted-foreground";
  }
}

function conditionIcon(status: "PASS" | "FAIL" | "NOT_EVALUATED" | "TRUE" | "FALSE" | "UNKNOWN") {
  if (status === "PASS" || status === "TRUE") {
    return <CheckCircle2 className="size-3.5 shrink-0 text-chart-1" aria-hidden="true" />;
  }
  if (status === "FAIL" || status === "FALSE") {
    return <XCircle className="size-3.5 shrink-0 text-destructive" aria-hidden="true" />;
  }
  return <Info className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />;
}

function summarizeUncertainty(
  uncertainty: EvidenceRecord["uncertainty"],
  language: SupportedLanguage,
): string {
  if (
    uncertainty.kind === "INTERVAL" &&
    uncertainty.lowerBound !== null &&
    uncertainty.upperBound !== null &&
    uncertainty.unit !== null
  ) {
    const coverage =
      uncertainty.intervalCoverage === null
        ? ""
        : ` · ${workspaceText(language, "interval coverage")} ${uncertainty.intervalCoverage}`;
    return `${uncertainty.lowerBound} to ${uncertainty.upperBound} ${uncertainty.unit}${coverage}`;
  }
  if (uncertainty.kind === "QUALITATIVE") {
    return workspaceText(language, "Qualitative; not numerically quantified");
  }
  return workspaceText(language, "Not quantified");
}

function RppgAcquisitionFrameAudit({
  observations,
  language,
}: {
  observations: readonly RppgChannelObservation[];
  language: SupportedLanguage;
}) {
  const [page, setPage] = useState(0);
  const text = (key: WorkspaceCopyKey, values?: Record<string, string | number>) =>
    workspaceText(language, key, values);
  const rejected = useMemo(
    () => observations.filter((observation) => !observation.valid),
    [observations],
  );
  const totalPages = Math.max(1, Math.ceil(rejected.length / RPPG_AUDIT_PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const pageObservations = rejected.slice(
    safePage * RPPG_AUDIT_PAGE_SIZE,
    (safePage + 1) * RPPG_AUDIT_PAGE_SIZE,
  );
  const firstObservation = safePage * RPPG_AUDIT_PAGE_SIZE + 1;
  const lastObservation = Math.min((safePage + 1) * RPPG_AUDIT_PAGE_SIZE, rejected.length);

  useEffect(() => {
    setPage(0);
  }, [observations]);

  return (
    <details className="rounded-lg border border-border/70 px-3 py-2">
      <summary className="cursor-pointer text-sm font-medium text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
        {text("Acquisition frame audit: {rejected} rejected of {total} frames", {
          rejected: rejected.length,
          total: observations.length,
        })}
      </summary>
      {rejected.length === 0 ? (
        <p role="status" className="pt-3 text-xs text-muted-foreground">
          {text("No rejected frame observations were recorded.")}
        </p>
      ) : (
        <div className="space-y-3 pt-3">
          <div
            role="region"
            aria-label={text("Rejected frame table scroll area")}
            tabIndex={0}
            className="overflow-x-auto rounded-md focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            <table className="w-full min-w-[36rem] border-collapse text-left text-xs">
              <caption className="sr-only">{text("Rejected frame observations")}</caption>
              <thead>
                <tr className="border-b border-border text-muted-foreground">
                  <th scope="col" className="p-2 font-medium">
                    {text("Capture sequence")}
                  </th>
                  <th scope="col" className="p-2 font-medium">
                    {text("Requested timestamp")}
                  </th>
                  <th scope="col" className="p-2 font-medium">
                    {text("Actual timestamp")}
                  </th>
                  <th scope="col" className="p-2 font-medium">
                    {text("Reason")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {pageObservations.map((observation) => (
                  <tr
                    key={observation.captureSequence}
                    className="border-b border-border/60 align-top last:border-0"
                  >
                    <td className="p-2 font-mono">{observation.captureSequence}</td>
                    <td className="p-2 font-mono">
                      {observation.requestedTimestampSec.toFixed(3)} s
                    </td>
                    <td className="p-2 font-mono">
                      {observation.actualTimestampSec === null
                        ? text("Unavailable")
                        : `${observation.actualTimestampSec.toFixed(3)} s`}
                    </td>
                    <td className="max-w-md whitespace-normal break-words p-2 text-muted-foreground">
                      {observation.reason ?? text("No rejection reason was recorded.")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {totalPages > 1 && (
            <nav
              aria-label={text("Rejected frame pages")}
              className="flex items-center justify-between gap-2"
            >
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label={text("Previous page")}
                disabled={safePage === 0}
                onClick={() => setPage((current) => Math.max(0, current - 1))}
              >
                {text("Previous")}
              </Button>
              <span
                className="font-mono text-xs text-muted-foreground"
                role="status"
                aria-live="polite"
                aria-atomic="true"
              >
                {text(
                  "Showing {first}–{last} of {total} rejected frames; page {current} of {pages}",
                  {
                    first: firstObservation,
                    last: lastObservation,
                    total: rejected.length,
                    current: safePage + 1,
                    pages: totalPages,
                  },
                )}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label={text("Next page")}
                disabled={safePage + 1 >= totalPages}
                onClick={() => setPage((current) => Math.min(totalPages - 1, current + 1))}
              >
                {text("Next")}
              </Button>
            </nav>
          )}
        </div>
      )}
    </details>
  );
}

export const EvidenceReviewPanel = memo(function EvidenceReviewPanel({
  bundle,
  faceSampling,
  rppgAcquisition,
  rppgProcessing,
  loading = false,
  error = "",
  language = "en",
}: {
  bundle: EvidenceBundle | null;
  faceSampling?: FaceSamplingResult | null;
  rppgAcquisition?: RppgAcquisitionResult | null;
  rppgProcessing?: RppgProcessingResult | null;
  loading?: boolean;
  error?: string;
  language?: SupportedLanguage;
}) {
  const text = (key: WorkspaceCopyKey, values?: Record<string, string | number>) =>
    workspaceText(language, key, values);
  const [reviewTab, setReviewTab] = useState<"inspector" | "timeline" | "traces">("inspector");
  const [statusFilter, setStatusFilter] = useState<EvidenceStatusFilter>("ALL");
  const [branchFilter, setBranchFilter] = useState<EvidenceBranchFilter>("ALL");
  const [searchInput, setSearchInput] = useState("");
  const [searchFilter, setSearchFilter] = useState("");
  const [page, setPage] = useState(0);
  const [timelinePage, setTimelinePage] = useState(0);
  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(null);
  const [navigationStatus, setNavigationStatus] = useState("");
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const inspectorTabRef = useRef<HTMLButtonElement | null>(null);
  const timelineTabRef = useRef<HTMLButtonElement | null>(null);
  const timelineContentRef = useRef<HTMLDivElement | null>(null);
  const pendingDetailsFocusRef = useRef(false);
  const pendingTimelineFocusRecordIdRef = useRef<string | null>(null);
  const pendingTimelineFocusRef = useRef(false);

  const overview = useMemo(() => (bundle ? deriveEvidenceOverview(bundle) : null), [bundle]);
  const timeline = useMemo(
    () => (bundle ? buildChronologicalReviewTimeline(bundle) : null),
    [bundle],
  );
  const filteredRecords = useMemo(
    () =>
      bundle
        ? filterEvidenceRecords(bundle.evidence, statusFilter, branchFilter, searchFilter)
        : [],
    [bundle, statusFilter, branchFilter, searchFilter],
  );
  const evidenceIndex = useMemo(() => {
    const map = new Map<string, EvidenceRecord>();
    if (bundle) {
      for (const record of bundle.evidence) map.set(record.id, record);
    }
    return map;
  }, [bundle]);

  const totalPages = Math.max(1, Math.ceil(filteredRecords.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const pagedRecords = useMemo(
    () => filteredRecords.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE),
    [filteredRecords, safePage],
  );
  const timelineTotalPages = Math.max(1, Math.ceil((timeline?.placed.length ?? 0) / PAGE_SIZE));
  const safeTimelinePage = Math.min(timelinePage, timelineTotalPages - 1);
  const pagedTimelineItems = useMemo(
    () =>
      timeline?.placed.slice(safeTimelinePage * PAGE_SIZE, (safeTimelinePage + 1) * PAGE_SIZE) ??
      [],
    [timeline, safeTimelinePage],
  );

  useEffect(() => {
    setPage(0);
    setTimelinePage(0);
  }, [bundle]);

  useEffect(() => {
    if (pagedRecords.length === 0) {
      setSelectedRecordId(null);
      return;
    }
    if (!selectedRecordId || !pagedRecords.some((record) => record.id === selectedRecordId)) {
      setSelectedRecordId(pagedRecords[0]?.id ?? null);
    }
  }, [pagedRecords, selectedRecordId]);

  const selectedRecord =
    pagedRecords.find((record) => record.id === selectedRecordId) ?? pagedRecords[0] ?? null;

  const selectedDetails = useMemo(
    () => (selectedRecord ? extractObservationDetails(selectedRecord, faceSampling) : null),
    [selectedRecord, faceSampling],
  );
  const isRppgFrame = selectedDetails?.record.category === "rppg_acquisition_observation";
  const rppgFrameCondition = isRppgFrame
    ? selectedDetails.record.quality.conditions.find(
        (condition) => condition.id === "FRAME_OPTICAL_VALIDITY",
      )
    : undefined;
  const rppgRoiKind =
    isRppgFrame && typeof selectedDetails.record.preprocessing.configuration["roiKind"] === "string"
      ? selectedDetails.record.preprocessing.configuration["roiKind"]
      : null;
  const rppgFrameAssessment = isRppgFrame
    ? rppgFrameCondition?.status === "NOT_EVALUATED"
      ? text("Not assessed")
      : rppgFrameCondition?.status === "PASS" || rppgFrameCondition?.status === "FAIL"
        ? (rppgFrameCondition.observed ??
          (rppgFrameCondition.status === "FAIL"
            ? text("No rejection reason was recorded.")
            : text("Unavailable")))
        : text("Unavailable")
    : null;

  useEffect(() => {
    if (reviewTab !== "inspector" || !pendingDetailsFocusRef.current) return;
    pendingDetailsFocusRef.current = false;
    inspectorTabRef.current?.focus();
  }, [reviewTab, selectedRecord?.id]);

  useEffect(() => {
    if (reviewTab !== "timeline" || !pendingTimelineFocusRef.current) return;
    const recordId = pendingTimelineFocusRecordIdRef.current;
    if (!recordId) {
      pendingTimelineFocusRef.current = false;
      timelineTabRef.current?.focus();
      return;
    }
    const target = recordId
      ? [
          ...(timelineContentRef.current?.querySelectorAll<HTMLButtonElement>(
            "[data-timeline-record-id]",
          ) ?? []),
        ].find((element) => element.dataset["timelineRecordId"] === recordId)
      : undefined;
    if (target) {
      pendingTimelineFocusRef.current = false;
      pendingTimelineFocusRecordIdRef.current = null;
      target.focus();
    }
  }, [reviewTab, safeTimelinePage, timeline]);

  function registerTimelineEntryButton(recordId: string, element: HTMLButtonElement | null) {
    if (
      element &&
      pendingTimelineFocusRef.current &&
      pendingTimelineFocusRecordIdRef.current === recordId
    ) {
      pendingTimelineFocusRef.current = false;
      pendingTimelineFocusRecordIdRef.current = null;
      element.focus();
    }
  }

  function handleJumpToRecord(recordId: string) {
    const targetRecord = bundle?.evidence.find((item) => item.id === recordId);
    if (!bundle || !targetRecord) {
      setNavigationStatus(
        text("Evidence record {id} is not in the current bundle.", { id: recordId }),
      );
      return;
    }

    const resetStatus = statusFilter !== "ALL" && targetRecord.status !== statusFilter;
    const resetBranch = branchFilter !== "ALL" && targetRecord.branch !== branchFilter;
    const searchMatches =
      !searchFilter || filterEvidenceRecords([targetRecord], "ALL", "ALL", searchFilter).length > 0;
    const resetSearch = !searchMatches;
    const nextStatus = resetStatus ? "ALL" : statusFilter;
    const nextBranch = resetBranch ? "ALL" : branchFilter;
    const nextSearch = resetSearch ? "" : searchFilter;
    const nextRecords = filterEvidenceRecords(bundle.evidence, nextStatus, nextBranch, nextSearch);
    const targetIndex = nextRecords.findIndex((item) => item.id === recordId);
    if (targetIndex < 0) {
      setNavigationStatus(
        text("Could not display evidence record {id} in the Inspector.", { id: recordId }),
      );
      return;
    }

    pendingDetailsFocusRef.current = true;
    setStatusFilter(nextStatus);
    setBranchFilter(nextBranch);
    setSearchInput(resetSearch ? "" : searchInput);
    setSearchFilter(nextSearch);
    setSelectedRecordId(recordId);
    setPage(Math.floor(targetIndex / PAGE_SIZE));
    setReviewTab("inspector");

    const clearedFilters = [
      ...(resetStatus ? [text("status filter")] : []),
      ...(resetBranch ? [text("branch filter")] : []),
      ...(resetSearch ? [text("search filter")] : []),
    ];
    setNavigationStatus(
      clearedFilters.length > 0
        ? text("Opened evidence {id} in the Inspector; cleared incompatible filters: {filters}.", {
            id: recordId,
            filters: clearedFilters.join(", "),
          })
        : "",
    );
  }

  function handleLocateRecordInTimeline(recordId: string) {
    const placedIndex = timeline?.placed.findIndex((item) => item.record.id === recordId) ?? -1;
    const unplacedItem = timeline?.unplaced.find((item) => item.record.id === recordId) ?? null;
    const placedItem = placedIndex >= 0 ? timeline?.placed[placedIndex] : undefined;

    pendingTimelineFocusRecordIdRef.current = placedItem || unplacedItem ? recordId : null;
    pendingTimelineFocusRef.current = true;

    if (placedIndex >= 0) {
      setTimelinePage(Math.floor(placedIndex / PAGE_SIZE));
      setNavigationStatus(
        text("Located {id} at {time} on independent source clock {clockId}.", {
          id: recordId,
          time: formatSeconds(placedItem?.actualTimestampSec ?? null),
          clockId: placedItem?.sourceClockId ?? text("Unavailable"),
        }),
      );
    } else if (unplacedItem) {
      setNavigationStatus(
        text(
          "Located {id} among unplaced observations; actual timestamp unavailable, no timeline position inferred.",
          { id: recordId },
        ),
      );
    } else {
      const record = bundle?.evidence.find((item) => item.id === recordId);
      setNavigationStatus(
        record?.sourceInterval === null
          ? text(
              "No timeline entry for {id}: a verified actual source interval is unavailable, so no position can be established.",
              { id: recordId },
            )
          : text(
              "No timeline entry for {id}: this evidence record is not included among chronological observations.",
              { id: recordId },
            ),
      );
    }

    setReviewTab("timeline");
  }

  function updateFilters(nextStatus: EvidenceStatusFilter, nextBranch: EvidenceBranchFilter) {
    const nextRecords = bundle
      ? filterEvidenceRecords(bundle.evidence, nextStatus, nextBranch, searchFilter)
      : [];
    setStatusFilter(nextStatus);
    setBranchFilter(nextBranch);
    setPage(0);
    setTimelinePage(0);
    setSelectedRecordId(nextRecords[0]?.id ?? null);
    setNavigationStatus("");
  }

  function applySearch(query: string) {
    const nextQuery = query.trim();
    const nextRecords = bundle
      ? filterEvidenceRecords(bundle.evidence, statusFilter, branchFilter, nextQuery)
      : [];
    setSearchInput(nextQuery);
    setSearchFilter(nextQuery);
    setPage(0);
    setSelectedRecordId(nextRecords[0]?.id ?? null);
    setNavigationStatus("");
  }

  function handleExportMetadataJson() {
    if (!bundle) return;
    const validated = EvidenceBundleSchema.parse(bundle);
    const jsonBlob = new Blob([JSON.stringify(validated, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(jsonBlob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `meetshield-evidence-bundle-${validated.schemaVersion}.json`;
    try {
      document.body.appendChild(link);
      link.click();
    } finally {
      link.remove();
      URL.revokeObjectURL(url);
    }
  }

  return (
    <section
      className="min-w-0 space-y-5 rounded-xl border border-border bg-card p-5 sm:p-6"
      aria-labelledby="evidence-review-heading"
    >
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 border-b border-border pb-4 lg:flex-row lg:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Scale className="size-4 text-primary" aria-hidden="true" />
            <h3 id="evidence-review-heading" className="text-base font-semibold">
              {text("Evidence Review & Explainability")}
            </h3>
            <Badge variant="outline" className="font-mono text-[10px] uppercase">
              {bundle?.schemaVersion ?? "meetshield-evidence-v1"}
            </Badge>
          </div>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            {text(
              "Inspect discrete browser-local observations, sampling intervals, quality gates, and rule-trace abstentions without altering Phase 1 conclusions.",
            )}
          </p>
        </div>

        {bundle && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleExportMetadataJson}
            className="shrink-0 self-start lg:self-auto"
          >
            <Download className="size-3.5" aria-hidden="true" />
            {text("Export metadata JSON")}
          </Button>
        )}
      </div>

      {/* Mandatory Human-Review Boundary */}
      <div
        role="note"
        aria-label={text("Human review boundary")}
        className="rounded-lg border border-chart-2/35 bg-chart-2/10 p-4 text-xs leading-5 text-foreground"
      >
        <p className="flex items-center gap-2 font-semibold">
          <AlertTriangle className="size-4 shrink-0 text-chart-2" aria-hidden="true" />
          {text("Human-review boundary — reviewer interpretation remains authoritative")}
        </p>
        <ul className="mt-2 grid gap-1.5 text-muted-foreground sm:grid-cols-2">
          <li>• {text("Face observations are technical measurements only.")}</li>
          <li>• {text("NO_FACE does not establish manipulation.")}</li>
          <li>• {text("Multiple faces do not establish impersonation.")}</li>
          <li>• {text("Missing landmarks do not establish suspicious activity.")}</li>
          <li>• {text("Insufficient-quality evidence cannot support stronger conclusions.")}</li>
          <li>
            •{" "}
            {text(
              "MeetShield does not verify identity or prove authenticity, fraud, or manipulation.",
            )}
          </li>
        </ul>
      </div>

      {/* Loading / Error / Empty states */}
      {loading && (
        <div
          className="space-y-3 rounded-lg border border-border bg-muted/20 p-4"
          role="status"
          aria-busy="true"
        >
          <p className="font-mono text-xs text-muted-foreground">
            {text("Building structured evidence bundle from local samples...")}
          </p>
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-32 w-full" />
        </div>
      )}

      {!loading && error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-destructive/35 bg-destructive/10 p-4 text-xs"
        >
          <ShieldAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
          <div>
            <p className="font-medium text-foreground">{text("Evidence review unavailable")}</p>
            <p className="mt-1 text-muted-foreground">{error}</p>
          </div>
        </div>
      )}

      {!loading && !error && (!bundle || !overview || !timeline) && (
        <div className="flex flex-col items-center rounded-lg border border-dashed border-border bg-muted/15 px-6 py-10 text-center">
          <ScanFace className="size-7 text-muted-foreground" aria-hidden="true" />
          <h4 className="mt-3 text-sm font-semibold">{text("No evidence bundle loaded")}</h4>
          <p className="mt-1 max-w-md text-xs leading-5 text-muted-foreground">
            {text(
              "Run local media sampling above to inspect browser-local audio and face observations, source-clock timestamps, quality conditions, and rule traces.",
            )}
          </p>
        </div>
      )}

      {!loading && bundle && overview && timeline && (
        <div className="space-y-6">
          {/* A. Evidence Overview */}
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <div className="rounded-lg border border-border bg-background/60 p-3.5">
                <p className="font-mono text-[10px] uppercase text-muted-foreground">
                  {text("Total evidence records")}
                </p>
                <p className="mt-1 font-mono text-2xl font-semibold tabular-nums">
                  {overview.totalRecords}
                </p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {text("{point} point · {quality} summary", {
                    point: overview.pointObservationCount,
                    quality: overview.qualityMetricCount,
                  })}
                </p>
              </div>

              <div className="rounded-lg border border-border bg-background/60 p-3.5">
                <p className="font-mono text-[10px] uppercase text-muted-foreground">
                  {text("Available")}
                </p>
                <p className="mt-1 font-mono text-2xl font-semibold text-chart-1 tabular-nums">
                  {overview.availableCount}
                </p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {text("Quality checks passed")}
                </p>
              </div>

              <div className="rounded-lg border border-border bg-background/60 p-3.5">
                <p className="font-mono text-[10px] uppercase text-muted-foreground">
                  {text("Unavailable")}
                </p>
                <p className="mt-1 font-mono text-2xl font-semibold tabular-nums">
                  {overview.unavailableCount}
                </p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {text("Null / unmeasured")}
                </p>
              </div>

              <div className="rounded-lg border border-border bg-background/60 p-3.5">
                <p className="font-mono text-[10px] uppercase text-muted-foreground">
                  {text("Insufficient quality")}
                </p>
                <p className="mt-1 font-mono text-2xl font-semibold text-destructive tabular-nums">
                  {overview.insufficientQualityCount}
                </p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {text("Failed technical gate")}
                </p>
              </div>

              <div className="rounded-lg border border-border bg-background/60 p-3.5">
                <p className="font-mono text-[10px] uppercase text-muted-foreground">
                  {text("Abstained / inconclusive")}
                </p>
                <p className="mt-1 font-mono text-2xl font-semibold text-chart-2 tabular-nums">
                  {overview.abstainedOrInconclusiveCount}
                </p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {text("{records} records · {traces} abstained traces", {
                    records: overview.inconclusiveCount,
                    traces: overview.abstainedTraceCount,
                  })}
                </p>
              </div>
            </div>

            {/* Method & Model Provenance */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-muted/20 px-4 py-3 text-xs">
              <div className="min-w-0 space-y-1">
                <p className="font-mono text-[10px] uppercase text-muted-foreground">
                  {text("Method & model provenance")}
                </p>
                <p className="break-words text-foreground">
                  {overview.methods
                    .map(
                      (m) =>
                        `${m.id} (${m.version}) · ${m.evaluationStatus.toLowerCase().replaceAll("_", " ")}`,
                    )
                    .join(" | ") || text("Unavailable")}
                </p>
              </div>
              <div className="min-w-0 space-y-1 text-left sm:text-right">
                <p className="font-mono text-[10px] uppercase text-muted-foreground">
                  {text("Engine & schema")}
                </p>
                <p
                  className="break-words font-mono text-[11px] text-muted-foreground"
                  role="status"
                  aria-live="polite"
                >
                  {overview.engines.map((e) => `${e.id}@${e.version}`).join(", ")} ·{" "}
                  {overview.schemaVersion}
                </p>
              </div>
            </div>
          </div>

          {overview.totalRecords > 0 && overview.unavailableCount === overview.totalRecords && (
            <div
              role="status"
              className="rounded-lg border border-border bg-muted/30 px-4 py-3 text-xs text-muted-foreground"
            >
              {text(
                "All records in this bundle are marked UNAVAILABLE with null values (processor unavailable, failed, or cancelled). No partial observations are treated as valid evidence.",
              )}
            </div>
          )}

          {rppgAcquisition && (
            <section
              className="space-y-3 rounded-xl border border-border bg-card p-4"
              aria-labelledby="rppg-acquisition-heading"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p
                    id="rppg-acquisition-heading"
                    className="text-sm font-semibold text-foreground"
                  >
                    {text("rPPG acquisition")}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {text("Experimental optical acquisition; no physiological estimate")}
                  </p>
                </div>
                <Badge
                  variant="outline"
                  className={statusBadgeStyle(
                    rppgAcquisition.quality.status === "AVAILABLE"
                      ? "AVAILABLE"
                      : rppgAcquisition.quality.status === "AVAILABLE_WITH_LIMITATIONS"
                        ? "INCONCLUSIVE"
                        : rppgAcquisition.quality.status === "INSUFFICIENT_QUALITY"
                          ? "INSUFFICIENT_QUALITY"
                          : "UNAVAILABLE",
                  )}
                >
                  {rppgAcquisition.quality.status.replaceAll("_", " ")}
                </Badge>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-lg border border-border/70 p-3">
                  <p className="font-mono text-[10px] uppercase text-muted-foreground">
                    {text("Valid frames")}
                  </p>
                  <p className="mt-1 text-sm text-foreground">
                    {rppgAcquisition.quality.validFrameFraction === null
                      ? text("Unavailable")
                      : `${(rppgAcquisition.quality.validFrameFraction * 100).toFixed(1)}%`}
                  </p>
                </div>
                <div className="rounded-lg border border-border/70 p-3">
                  <p className="font-mono text-[10px] uppercase text-muted-foreground">
                    {text("Effective sample rate")}
                  </p>
                  <p className="mt-1 text-sm text-foreground">
                    {rppgAcquisition.quality.effectiveSampleRateHz === null
                      ? text("Unavailable")
                      : `${rppgAcquisition.quality.effectiveSampleRateHz.toFixed(2)} Hz`}
                  </p>
                </div>
                <div className="rounded-lg border border-border/70 p-3">
                  <p className="font-mono text-[10px] uppercase text-muted-foreground">
                    {text("Usable duration")}
                  </p>
                  <p className="mt-1 text-sm text-foreground">
                    {rppgAcquisition.quality.usableDurationSec === null
                      ? text("Unavailable")
                      : `${rppgAcquisition.quality.usableDurationSec.toFixed(2)} s`}
                  </p>
                </div>
                <div className="rounded-lg border border-border/70 p-3">
                  <p className="font-mono text-[10px] uppercase text-muted-foreground">
                    {text("ROI pixel coverage")}
                  </p>
                  <p className="mt-1 text-sm text-foreground">
                    {rppgAcquisition.quality.roiPixelCoverageFraction === null
                      ? text("Unavailable")
                      : `${(rppgAcquisition.quality.roiPixelCoverageFraction * 100).toFixed(1)}%`}
                  </p>
                </div>
              </div>

              {(() => {
                const validObservations = rppgAcquisition.observations.filter(
                  (observation) =>
                    observation.valid &&
                    observation.actualTimestampSec !== null &&
                    observation.redMean !== null &&
                    observation.greenMean !== null &&
                    observation.blueMean !== null,
                );
                if (validObservations.length === 0) {
                  return (
                    <div
                      role="status"
                      className="rounded-lg border border-dashed border-border px-4 py-5 text-xs text-muted-foreground"
                    >
                      {text(
                        "No valid optical channel observations are available for visualization.",
                      )}
                    </div>
                  );
                }

                const channels = {
                  red: validObservations.map((observation) => observation.redMean as number),
                  green: validObservations.map((observation) => observation.greenMean as number),
                  blue: validObservations.map((observation) => observation.blueMean as number),
                };
                const allValues = [...channels.red, ...channels.green, ...channels.blue];
                const minimum = Math.min(...allValues);
                const maximum = Math.max(...allValues);
                const range = Math.max(1, maximum - minimum);
                const points = (values: number[]) =>
                  values
                    .map((value, index) => {
                      const x = values.length <= 1 ? 0 : (index / (values.length - 1)) * 640;
                      const y = 150 - ((value - minimum) / range) * 130;
                      return `${x.toFixed(1)},${y.toFixed(1)}`;
                    })
                    .join(" ");

                return (
                  <div className="overflow-x-auto">
                    <svg
                      viewBox="0 0 640 160"
                      role="img"
                      aria-label={text(
                        "Time-series of acquired red, green, and blue facial ROI channel means",
                      )}
                      className="h-40 min-w-[640px] w-full"
                    >
                      <polyline
                        fill="none"
                        stroke="var(--destructive)"
                        strokeWidth="2"
                        points={points(channels.red)}
                      />
                      <polyline
                        fill="none"
                        stroke="var(--chart-1)"
                        strokeWidth="2"
                        points={points(channels.green)}
                      />
                      <polyline
                        fill="none"
                        stroke="var(--chart-4)"
                        strokeWidth="2"
                        points={points(channels.blue)}
                      />
                    </svg>
                  </div>
                );
              })()}

              <RppgAcquisitionFrameAudit
                observations={rppgAcquisition.observations}
                language={language}
              />

              <p className="text-xs leading-5 text-muted-foreground">
                {text("Acquisition notice")}
                {": "}
                {rppgAcquisition.limitations.join(" ")}
              </p>
              <div className="grid gap-2 text-xs sm:grid-cols-2">
                {rppgAcquisition.quality.conditions.map((condition) => (
                  <div
                    key={condition.id}
                    className="flex items-start gap-2 rounded-lg border border-border/70 p-2"
                  >
                    {conditionIcon(condition.status)}
                    <div>
                      <p className="font-medium text-foreground">
                        {conditionLabel(condition.id, text)}
                      </p>
                      <p className="mt-0.5 text-muted-foreground">
                        {condition.observed ?? condition.description}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {rppgAcquisition && (
            <section
              className="space-y-3 rounded-xl border border-border bg-card p-4"
              aria-labelledby="rppg-spatial-heading"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p id="rppg-spatial-heading" className="text-sm font-semibold text-foreground">
                    {text("Spatial ROI stability")}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {text("Normalized face-box geometry; no motion-cause or identity inference")}
                  </p>
                </div>
                <Badge
                  variant="outline"
                  className={statusBadgeStyle(
                    rppgAcquisition.spatialStability.status === "AVAILABLE"
                      ? "AVAILABLE"
                      : rppgAcquisition.spatialStability.status === "AVAILABLE_WITH_LIMITATIONS"
                        ? "INCONCLUSIVE"
                        : rppgAcquisition.spatialStability.status === "INSUFFICIENT_QUALITY"
                          ? "INSUFFICIENT_QUALITY"
                          : "UNAVAILABLE",
                  )}
                >
                  {text(
                    rppgAcquisition.spatialStability.status === "AVAILABLE"
                      ? "Spatial assessment available"
                      : rppgAcquisition.spatialStability.status === "AVAILABLE_WITH_LIMITATIONS"
                        ? "Spatial assessment limited"
                        : rppgAcquisition.spatialStability.status === "INSUFFICIENT_QUALITY"
                          ? "Spatial quality insufficient"
                          : "Spatial assessment unavailable",
                  )}
                </Badge>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-lg border border-border/70 p-3">
                  <p className="font-mono text-[10px] uppercase text-muted-foreground">
                    {text("Spatial sample coverage")}
                  </p>
                  <p className="mt-1 text-sm text-foreground">
                    {rppgAcquisition.spatialStability.validSampleFraction === null
                      ? text("Unavailable")
                      : `${(rppgAcquisition.spatialStability.validSampleFraction * 100).toFixed(1)}% (${rppgAcquisition.spatialStability.validSampleCount}/${rppgAcquisition.spatialStability.sampleCount})`}
                  </p>
                </div>
                {(["FOREHEAD", "CHEEK"] as const).map((region) => {
                  const metrics = rppgAcquisition.spatialStability.regions[region];
                  return (
                    <div key={region} className="rounded-lg border border-border/70 p-3">
                      <p className="font-mono text-[10px] uppercase text-muted-foreground">
                        {text(region === "FOREHEAD" ? "Forehead ROI" : "Cheek ROI")}
                      </p>
                      <p className="mt-1 text-sm text-foreground">
                        {text("Selected frames")}: {metrics.selectedFrameCount}/
                        {metrics.candidateFrameCount}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {text("Mean adjacent-frame displacement")}:{" "}
                        {metrics.meanConsecutiveDisplacementRoiDiagonals === null
                          ? text("Unavailable")
                          : `${metrics.meanConsecutiveDisplacementRoiDiagonals.toFixed(3)} ${text("ROI diagonals")}`}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {text("Maximum adjacent-frame displacement")}:{" "}
                        {metrics.maximumConsecutiveDisplacementRoiDiagonals === null
                          ? text("Unavailable")
                          : `${metrics.maximumConsecutiveDisplacementRoiDiagonals.toFixed(3)} ${text("ROI diagonals")}`}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {text("Maximum cumulative displacement")}:{" "}
                        {metrics.maximumCumulativeDisplacementRoiDiagonals === null
                          ? text("Unavailable")
                          : `${metrics.maximumCumulativeDisplacementRoiDiagonals.toFixed(3)} ${text("ROI diagonals")}`}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {text("Maximum ROI size change")}:{" "}
                        {metrics.maximumRelativeSizeChangeFraction === null
                          ? text("Unavailable")
                          : `${(metrics.maximumRelativeSizeChangeFraction * 100).toFixed(1)}%`}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {text("Non-overlapping transitions")}:{" "}
                        {metrics.nonOverlappingConsecutiveCount}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {text("Non-overlapping from initial ROI")}:{" "}
                        {metrics.nonOverlappingFromInitialCount}
                      </p>
                    </div>
                  );
                })}
                <div className="rounded-lg border border-border/70 p-3">
                  <p className="font-mono text-[10px] uppercase text-muted-foreground">
                    {text("Frame observations")}
                  </p>
                  <p className="mt-1 text-xs text-foreground">
                    {text("Region switches")}: {rppgAcquisition.spatialStability.regionSwitchCount}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {text("No-face frames")}: {rppgAcquisition.spatialStability.noFaceCount}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {text("Multiple-face frames")}:{" "}
                    {rppgAcquisition.spatialStability.multipleFaceCount}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {text("Invalid geometry frames")}:{" "}
                    {rppgAcquisition.spatialStability.invalidGeometryCount}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {text("Invalid sequence frames")}:{" "}
                    {rppgAcquisition.spatialStability.invalidSequenceCount}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {text("Invalid timestamp frames")}:{" "}
                    {rppgAcquisition.spatialStability.invalidTimestampCount}
                  </p>
                </div>
              </div>
              <p className="text-xs leading-5 text-muted-foreground">
                {text(
                  "Normalized ROI displacement is descriptive; it cannot tell whether changes came from the subject, camera, framing, or another cause.",
                )}{" "}
                {text(
                  "Face landmarks remain in the browser; only aggregate measurements are included.",
                )}
              </p>
              <div className="grid gap-2 text-xs sm:grid-cols-2">
                {rppgAcquisition.spatialStability.conditions.map((condition) => (
                  <div
                    key={condition.id}
                    className="flex items-start gap-2 rounded-lg border border-border/70 p-2"
                  >
                    {conditionIcon(condition.status)}
                    <div>
                      <p className="font-medium text-foreground">
                        {conditionLabel(condition.id, text)}
                      </p>
                      <p className="mt-0.5 text-muted-foreground">
                        {condition.observed ?? condition.description}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
              <p className="text-xs leading-5 text-muted-foreground">
                {rppgAcquisition.spatialStability.limitations.join(" ")}
              </p>
            </section>
          )}

          {rppgProcessing && (
            <section
              className="space-y-3 rounded-xl border border-border bg-card p-4"
              aria-labelledby="rppg-processing-heading"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p id="rppg-processing-heading" className="text-sm font-semibold text-foreground">
                    {text("rPPG signal processing")}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {text("Experimental spectrum; no BPM or physiological estimate")}
                  </p>
                </div>
                <Badge
                  variant="outline"
                  className={statusBadgeStyle(
                    rppgProcessing.status === "AVAILABLE"
                      ? "AVAILABLE"
                      : rppgProcessing.status === "AVAILABLE_WITH_LIMITATIONS"
                        ? "INCONCLUSIVE"
                        : rppgProcessing.status === "INSUFFICIENT_QUALITY"
                          ? "INSUFFICIENT_QUALITY"
                          : "UNAVAILABLE",
                  )}
                >
                  {rppgProcessing.status.replaceAll("_", " ")}
                </Badge>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-lg border border-border/70 p-3">
                  <p className="font-mono text-[10px] uppercase text-muted-foreground">
                    {text("Effective input rate")}
                  </p>
                  <p className="mt-1 text-sm text-foreground">
                    {rppgProcessing.effectiveInputRateHz === null
                      ? text("Unavailable")
                      : `${rppgProcessing.effectiveInputRateHz.toFixed(2)} Hz`}
                  </p>
                </div>
                <div className="rounded-lg border border-border/70 p-3">
                  <p className="font-mono text-[10px] uppercase text-muted-foreground">
                    {text("Analysis duration")}
                  </p>
                  <p className="mt-1 text-sm text-foreground">
                    {rppgProcessing.analysisDurationSec === null
                      ? text("Unavailable")
                      : `${rppgProcessing.analysisDurationSec.toFixed(2)} s`}
                  </p>
                </div>
                <div className="rounded-lg border border-border/70 p-3">
                  <p className="font-mono text-[10px] uppercase text-muted-foreground">
                    {text("Frequency resolution")}
                  </p>
                  <p className="mt-1 text-sm text-foreground">
                    {rppgProcessing.frequencyResolutionHz === null
                      ? text("Unavailable")
                      : `${rppgProcessing.frequencyResolutionHz.toFixed(3)} Hz`}
                  </p>
                </div>
                <div className="rounded-lg border border-border/70 p-3">
                  <p className="font-mono text-[10px] uppercase text-muted-foreground">
                    {text("Dominant component")}
                  </p>
                  <p className="mt-1 text-sm text-foreground">
                    {rppgProcessing.dominantFrequencyHz === null
                      ? text("Unavailable")
                      : `${rppgProcessing.dominantFrequencyHz.toFixed(3)} Hz`}
                  </p>
                </div>
              </div>

              {rppgProcessing.processedSignal.length > 1 && rppgProcessing.spectrum.length > 0 ? (
                <div className="grid gap-3 lg:grid-cols-2">
                  <div className="overflow-x-auto rounded-lg border border-border/70 p-2">
                    <p className="px-1 text-xs font-medium text-foreground">
                      {text("Processed optical signal")}
                    </p>
                    <svg
                      viewBox="0 0 640 160"
                      role="img"
                      aria-label={text("Processed rPPG optical signal trace")}
                      className="h-40 min-w-[640px] w-full"
                    >
                      {(() => {
                        const values = rppgProcessing.processedSignal;
                        const minimum = Math.min(...values);
                        const maximum = Math.max(...values);
                        const range = Math.max(1e-6, maximum - minimum);
                        const points = values
                          .map((value, index) => {
                            const x = (index / Math.max(1, values.length - 1)) * 640;
                            const y = 150 - ((value - minimum) / range) * 130;
                            return `${x.toFixed(1)},${y.toFixed(1)}`;
                          })
                          .join(" ");
                        return (
                          <polyline
                            fill="none"
                            stroke="var(--chart-1)"
                            strokeWidth="2"
                            points={points}
                          />
                        );
                      })()}
                    </svg>
                  </div>
                  <div className="overflow-x-auto rounded-lg border border-border/70 p-2">
                    <p className="px-1 text-xs font-medium text-foreground">
                      {text("Experimental spectrum")}
                    </p>
                    <svg
                      viewBox="0 0 640 160"
                      role="img"
                      aria-label={text("Experimental rPPG frequency-domain spectrum")}
                      className="h-40 min-w-[640px] w-full"
                    >
                      {(() => {
                        const spectrum = rppgProcessing.spectrum;
                        const maximum = Math.max(1e-12, ...spectrum.map((bin) => bin.power));
                        const points = spectrum
                          .map((bin, index) => {
                            const x = (index / Math.max(1, spectrum.length - 1)) * 640;
                            const y = 150 - (bin.power / maximum) * 130;
                            return `${x.toFixed(1)},${y.toFixed(1)}`;
                          })
                          .join(" ");
                        return (
                          <polyline
                            fill="none"
                            stroke="var(--chart-5)"
                            strokeWidth="2"
                            points={points}
                          />
                        );
                      })()}
                    </svg>
                  </div>
                </div>
              ) : (
                <div
                  role="status"
                  className="rounded-lg border border-dashed border-border px-4 py-5 text-xs text-muted-foreground"
                >
                  {text("No processed signal or supported spectrum is available.")}
                </div>
              )}

              <p className="text-xs leading-5 text-muted-foreground">
                {rppgProcessing.limitations.join(" ")}
              </p>
              <div className="grid gap-2 text-xs sm:grid-cols-2">
                {rppgProcessing.qualityConditions.map((condition) => (
                  <div
                    key={condition.id}
                    className="flex items-start gap-2 rounded-lg border border-border/70 p-2"
                  >
                    {conditionIcon(condition.status)}
                    <div>
                      <p className="font-medium text-foreground">
                        {conditionLabel(condition.id, text)}
                      </p>
                      <p className="mt-0.5 text-muted-foreground">
                        {condition.observed ?? condition.description}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {overview.totalRecords === 0 && (
            <div
              role="status"
              className="rounded-lg border border-dashed border-border bg-muted/20 px-4 py-5 text-center text-xs text-muted-foreground"
            >
              {text("This valid evidence bundle contains no records or rule traces to review.")}
            </div>
          )}

          {/* Review Views */}
          {overview.totalRecords > 0 && (
            <Tabs
              value={reviewTab}
              onValueChange={(value) => {
                setReviewTab(value as "inspector" | "timeline" | "traces");
                setNavigationStatus("");
              }}
              className="space-y-4"
            >
              <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1 bg-muted/50 p-1">
                <TabsTrigger
                  ref={inspectorTabRef}
                  value="inspector"
                  className="max-w-full gap-2 whitespace-normal text-left"
                >
                  <Eye className="size-3.5 shrink-0" aria-hidden="true" />
                  {text("Observation Inspector ({count})", { count: bundle.evidence.length })}
                </TabsTrigger>
                <TabsTrigger
                  ref={timelineTabRef}
                  value="timeline"
                  className="max-w-full gap-2 whitespace-normal text-left"
                >
                  <Clock3 className="size-3.5 shrink-0" aria-hidden="true" />
                  {text("Chronological Timeline ({count})", { count: timeline.placed.length })}
                </TabsTrigger>
                <TabsTrigger
                  value="traces"
                  className="max-w-full gap-2 whitespace-normal text-left"
                >
                  <GitBranch className="size-3.5 shrink-0" aria-hidden="true" />
                  {text("Rule Traces & Explainability ({count})", {
                    count: bundle.ruleTraces.length,
                  })}
                </TabsTrigger>
              </TabsList>

              {navigationStatus && (
                <p
                  className="rounded-md border border-border bg-muted/30 px-3 py-2 text-xs text-foreground"
                  role="status"
                  aria-live="polite"
                  aria-atomic="true"
                >
                  {navigationStatus}
                </p>
              )}

              {/* B. Observation-Level Inspection */}
              <TabsContent value="inspector" className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex w-full flex-wrap items-center gap-2">
                    <div className="w-48">
                      <Select
                        value={statusFilter}
                        onValueChange={(value) =>
                          updateFilters(value as EvidenceStatusFilter, branchFilter)
                        }
                      >
                        <SelectTrigger aria-label={text("Filter evidence by status")}>
                          <SelectValue placeholder={text("Filter status")} />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="ALL">
                            {text("All statuses ({count})", { count: bundle.evidence.length })}
                          </SelectItem>
                          <SelectItem value="AVAILABLE">{text("Available")}</SelectItem>
                          <SelectItem value="INCONCLUSIVE">{text("Inconclusive")}</SelectItem>
                          <SelectItem value="INSUFFICIENT_QUALITY">
                            {text("Insufficient quality")}
                          </SelectItem>
                          <SelectItem value="UNAVAILABLE">{text("Unavailable")}</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="w-48">
                      <Select
                        value={branchFilter}
                        onValueChange={(value) =>
                          updateFilters(statusFilter, value as EvidenceBranchFilter)
                        }
                      >
                        <SelectTrigger aria-label={text("Filter evidence by branch")}>
                          <SelectValue placeholder={text("Filter branch")} />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="ALL">{text("All branches")}</SelectItem>
                          <SelectItem value="FACE_MOTION">
                            {text("Face observations (FACE_MOTION)")}
                          </SelectItem>
                          <SelectItem value="AUDIO_SIGNAL">
                            {text("Audio frames (AUDIO_SIGNAL)")}
                          </SelectItem>
                          <SelectItem value="RPPG">{text("rPPG evidence (RPPG)")}</SelectItem>
                          <SelectItem value="AUDIO_VIDEO_SYNCHRONIZATION">
                            {text("AV synchronization (AUDIO_VIDEO_SYNCHRONIZATION)")}
                          </SelectItem>
                          <SelectItem value="MEDIA_QUALITY">
                            {text("Aggregate quality (MEDIA_QUALITY)")}
                          </SelectItem>
                          <SelectItem value="EVIDENCE_FUSION">
                            {text("Conservative fusion result (EVIDENCE_FUSION)")}
                          </SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <form
                      role="search"
                      aria-label={text("Search evidence records")}
                      onSubmit={(event) => {
                        event.preventDefault();
                        applySearch(searchInput);
                      }}
                      className="flex min-w-0 flex-1 flex-wrap items-center gap-2"
                    >
                      <Input
                        ref={searchInputRef}
                        type="search"
                        value={searchInput}
                        onChange={(event) => setSearchInput(event.target.value)}
                        placeholder={text("Search evidence by ID, metric, or quality reason")}
                        aria-label={text("Search evidence records")}
                        className="min-w-0 flex-1 basis-40"
                      />
                      <Button type="submit" size="sm">
                        <Search className="size-3.5" aria-hidden="true" />
                        {text("Search evidence")}
                      </Button>
                      {(searchInput || searchFilter) && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            applySearch("");
                            searchInputRef.current?.focus();
                          }}
                        >
                          {text("Clear search")}
                        </Button>
                      )}
                    </form>
                  </div>
                  <p
                    className="font-mono text-[11px] text-muted-foreground"
                    role="status"
                    aria-live="polite"
                  >
                    {filteredRecords.length === 0
                      ? text("0 matching records")
                      : text("Showing {first}–{last} of {total}; page {current} of {pages}", {
                          first: safePage * PAGE_SIZE + 1,
                          last: Math.min((safePage + 1) * PAGE_SIZE, filteredRecords.length),
                          total: filteredRecords.length,
                          current: safePage + 1,
                          pages: totalPages,
                        })}
                  </p>
                </div>

                {filteredRecords.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-border p-8 text-center text-xs text-muted-foreground">
                    {searchFilter
                      ? text("No evidence records match your search and filters.")
                      : text("No evidence records match the selected filters.")}
                  </div>
                ) : (
                  <div className="grid gap-5 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)]">
                    {/* List */}
                    <div className="min-w-0 space-y-3">
                      <ul
                        className="divide-y divide-border rounded-lg border border-border"
                        aria-label={text("Evidence records list")}
                      >
                        {pagedRecords.map((record) => {
                          const details = extractObservationDetails(record, faceSampling);
                          const active = selectedRecord?.id === record.id;
                          return (
                            <li key={record.id}>
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedRecordId(record.id);
                                  setNavigationStatus("");
                                }}
                                aria-pressed={active}
                                className={`flex w-full flex-col gap-1.5 px-3.5 py-3 text-left transition-colors ${
                                  active ? "bg-accent/50" : "hover:bg-muted/40"
                                }`}
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="break-all font-mono text-xs font-medium text-foreground">
                                    {record.id}
                                  </span>
                                  <Badge
                                    variant="outline"
                                    className={statusBadgeStyle(record.status)}
                                  >
                                    {record.status}
                                  </Badge>
                                </div>
                                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                                  <span>
                                    {observationLabel(
                                      record.category,
                                      details.observationStatusLabel,
                                      text,
                                    )}{" "}
                                    · {record.measurement.metric}:{" "}
                                    <strong className="font-mono text-foreground">
                                      {record.measurement.value === null
                                        ? text("null (unavailable)")
                                        : `${record.measurement.value} ${record.measurement.unit}`}
                                    </strong>
                                  </span>
                                  <span className="font-mono">
                                    {details.actualTimestampSec !== null
                                      ? `actual ${formatSeconds(details.actualTimestampSec)}`
                                      : details.requestedTimestampSec !== null
                                        ? `${text("req")} ${formatSeconds(details.requestedTimestampSec)} (${text("unplaced")})`
                                        : text("no timestamp")}
                                  </span>
                                </div>
                              </button>
                            </li>
                          );
                        })}
                      </ul>

                      {totalPages > 1 && (
                        <nav
                          aria-label={text("Evidence record pages")}
                          className="flex items-center justify-between pt-1"
                        >
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            aria-label={text("Previous page")}
                            disabled={safePage === 0}
                            onClick={() => setPage((p) => Math.max(0, p - 1))}
                          >
                            {text("Previous")}
                          </Button>
                          <span
                            className="font-mono text-xs text-muted-foreground"
                            aria-hidden="true"
                          >
                            {text("Page {current} / {total}", {
                              current: safePage + 1,
                              total: totalPages,
                            })}
                          </span>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            aria-label={text("Next page")}
                            disabled={safePage + 1 >= totalPages}
                            onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                          >
                            {text("Next")}
                          </Button>
                        </nav>
                      )}
                    </div>

                    {/* Detail Panel */}
                    {selectedDetails && (
                      <article
                        aria-label={text("Details for {id}", { id: selectedDetails.record.id })}
                        className="min-w-0 space-y-4 rounded-lg border border-border bg-background/60 p-4 sm:p-5"
                      >
                        <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">
                          {text("Selected evidence {id}; status {status}", {
                            id: selectedDetails.record.id,
                            status: selectedDetails.record.status,
                          })}
                        </p>
                        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border pb-3">
                          <div className="min-w-0">
                            <p className="font-mono text-[10px] uppercase text-primary">
                              {selectedDetails.record.branch} ·{" "}
                              {observationLabel(
                                selectedDetails.record.category,
                                selectedDetails.observationStatusLabel,
                                text,
                              )}
                            </p>
                            <h4 className="mt-1 break-all font-mono text-sm font-semibold">
                              {selectedDetails.record.id}
                            </h4>
                          </div>
                          <Badge
                            variant="outline"
                            className={statusBadgeStyle(selectedDetails.record.status)}
                          >
                            {selectedDetails.record.status}
                          </Badge>
                        </div>

                        <div>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            aria-label={text("Locate record {id} in timeline", {
                              id: selectedDetails.record.id,
                            })}
                            onClick={() => handleLocateRecordInTimeline(selectedDetails.record.id)}
                          >
                            <Clock3 className="size-3.5" aria-hidden="true" />
                            {text("Locate in timeline")}
                          </Button>
                        </div>

                        <dl className="grid gap-3 text-xs sm:grid-cols-2">
                          <div>
                            <dt className="font-mono text-[10px] uppercase text-muted-foreground">
                              {text("Requested timestamp")}
                            </dt>
                            <dd className="mt-0.5 font-mono">
                              {formatSeconds(selectedDetails.requestedTimestampSec)}
                            </dd>
                          </div>
                          <div>
                            <dt className="font-mono text-[10px] uppercase text-muted-foreground">
                              {selectedDetails.record.sourceInterval?.timeBase.origin ===
                              "UNSPECIFIED"
                                ? text("Decoded-buffer-relative time (source offset unknown)")
                                : text("Actual source timestamp")}
                            </dt>
                            <dd className="mt-0.5 font-mono">
                              {selectedDetails.actualTimestampSec === null
                                ? text("Unavailable (null)")
                                : formatSeconds(selectedDetails.actualTimestampSec)}
                            </dd>
                          </div>
                          {isRppgFrame && (
                            <>
                              <div>
                                <dt className="font-mono text-[10px] uppercase text-muted-foreground">
                                  {text("ROI kind")}
                                </dt>
                                <dd className="mt-0.5 font-mono">
                                  {rppgRoiKind ?? text("Unavailable")}
                                </dd>
                              </div>
                              <div>
                                <dt className="font-mono text-[10px] uppercase text-muted-foreground">
                                  {text("Per-frame assessment / rejection reason")}
                                </dt>
                                <dd className="mt-0.5 break-words">{rppgFrameAssessment}</dd>
                              </div>
                            </>
                          )}
                          <div>
                            <dt className="font-mono text-[10px] uppercase text-muted-foreground">
                              {text("Source stream & clock")}
                            </dt>
                            <dd className="mt-0.5 font-mono">
                              {selectedDetails.sourceStream && selectedDetails.clockId
                                ? `${selectedDetails.sourceStream} · ${selectedDetails.clockId}`
                                : text("Unavailable")}
                              {selectedDetails.clockOrigin && (
                                <span className="block text-muted-foreground">
                                  {text("Origin: {origin}", {
                                    origin: selectedDetails.clockOrigin,
                                  })}
                                </span>
                              )}
                            </dd>
                          </div>
                          <div>
                            <dt className="font-mono text-[10px] uppercase text-muted-foreground">
                              {text("Measured value")}
                            </dt>
                            <dd className="mt-0.5 font-mono">
                              {selectedDetails.record.measurement.value === null
                                ? text("Unavailable (null)")
                                : `${selectedDetails.record.measurement.value} ${selectedDetails.record.measurement.unit}`}
                            </dd>
                          </div>
                          {selectedDetails.record.branch === "FACE_MOTION" && (
                            <>
                              <div>
                                <dt className="font-mono text-[10px] uppercase text-muted-foreground">
                                  {text("Landmark coverage")}
                                </dt>
                                <dd className="mt-0.5 font-mono">
                                  {selectedDetails.landmarkCoverage === null
                                    ? text("Unavailable")
                                    : `${(selectedDetails.landmarkCoverage * 100).toFixed(1)}%`}
                                </dd>
                              </div>
                              <div>
                                <dt className="font-mono text-[10px] uppercase text-muted-foreground">
                                  {text("Face-size ratio")}
                                </dt>
                                <dd className="mt-0.5 font-mono">
                                  {selectedDetails.faceSizeRatio === null
                                    ? text("Unavailable")
                                    : `${(selectedDetails.faceSizeRatio * 100).toFixed(1)}%`}
                                </dd>
                              </div>
                            </>
                          )}
                        </dl>

                        {selectedDetails.record.branch === "FACE_MOTION" && (
                          <div className="space-y-1.5 border-t border-border pt-3 text-xs">
                            <p className="font-mono text-[10px] uppercase text-muted-foreground">
                              {text("Bounding boxes & landmark geometry")}
                            </p>
                            {selectedDetails.boundingBoxes.length > 0 ? (
                              <ul className="space-y-1.5">
                                {selectedDetails.boundingBoxes.map((box) => (
                                  <li
                                    key={box.faceIndex}
                                    className="rounded border border-border bg-muted/20 px-3 py-2 font-mono text-[11px]"
                                  >
                                    {text("Face #{number}: box", { number: box.faceIndex + 1 })} [
                                    {box.xmin.toFixed(3)}, {box.ymin.toFixed(3)}] → [
                                    {box.xmax.toFixed(3)}, {box.ymax.toFixed(3)}] ·{" "}
                                    {box.landmarkCount} landmarks (
                                    {(box.landmarkCoverage * 100).toFixed(1)}%,{" "}
                                    {box.geometricPlausibility}) · size{" "}
                                    {(box.faceSizeRatio * 100).toFixed(1)}%
                                  </li>
                                ))}
                              </ul>
                            ) : (
                              <p className="text-muted-foreground">
                                {selectedDetails.observationStatusLabel === "NO_FACE"
                                  ? text("No face detected in frame.")
                                  : text("Unavailable")}
                              </p>
                            )}
                          </div>
                        )}

                        {/* Sampling & Processing Quality */}
                        <div className="space-y-2 border-t border-border pt-3 text-xs">
                          <div className="flex items-center justify-between">
                            <span className="font-mono text-[10px] uppercase text-muted-foreground">
                              {text("Sampling & processing quality")}
                            </span>
                            <Badge variant="outline" className="font-mono text-[10px]">
                              {selectedDetails.record.quality.status}
                            </Badge>
                          </div>
                          <p className="text-muted-foreground">
                            {selectedDetails.record.quality.summary}
                          </p>
                          <ul className="space-y-1">
                            {selectedDetails.record.quality.conditions.map((cond) => (
                              <li key={cond.id} className="flex items-start gap-2">
                                {conditionIcon(cond.status)}
                                <span>
                                  <strong className="font-mono text-[11px]">{cond.id}</strong> (
                                  {cond.status}): {cond.description}
                                  {cond.observed ? ` — ${cond.observed}` : ""}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </div>

                        <div className="space-y-2 border-t border-border pt-3 text-xs">
                          <p className="font-mono text-[10px] uppercase text-muted-foreground">
                            {text("Processing configuration")}
                          </p>
                          <dl className="grid gap-2 sm:grid-cols-2">
                            {Object.entries(selectedDetails.record.preprocessing.configuration)
                              .filter(([key]) => key !== "failureReason")
                              .map(([key, value]) => (
                                <div key={key} className="min-w-0">
                                  <dt className="font-mono text-[10px] text-muted-foreground">
                                    {key}
                                  </dt>
                                  <dd className="break-words font-mono text-[11px]">
                                    {value === null ? text("null") : String(value)}
                                  </dd>
                                </div>
                              ))}
                          </dl>
                        </div>

                        {/* Explanations, Failure & Provenance */}
                        <div className="space-y-2 border-t border-border pt-3 text-xs">
                          <p className="font-mono text-[10px] uppercase text-muted-foreground">
                            {text("Explanation & limitations")}
                          </p>
                          <p className="text-foreground">
                            {selectedDetails.record.explanation.summary}
                          </p>
                          <div className="rounded border border-border bg-muted/20 px-2.5 py-2">
                            <p>
                              <strong>{text("Uncertainty:")}</strong>{" "}
                              {summarizeUncertainty(selectedDetails.record.uncertainty, language)}
                            </p>
                            <p className="mt-1 text-muted-foreground">
                              {selectedDetails.record.uncertainty.explanation}
                            </p>
                          </div>
                          {selectedDetails.failureReason && (
                            <p className="rounded border border-destructive/30 bg-destructive/10 px-2.5 py-1.5 text-destructive">
                              {text("Failure detail: {reason}", {
                                reason: selectedDetails.failureReason,
                              })}
                            </p>
                          )}
                          <ul className="space-y-1 text-muted-foreground">
                            {selectedDetails.record.explanation.limitations.map((limitation) => (
                              <li key={limitation}>• {limitation}</li>
                            ))}
                          </ul>
                          <p className="pt-1 font-mono text-[10px] text-muted-foreground">
                            Method: {selectedDetails.record.method.id}@
                            {selectedDetails.record.method.version} (
                            {selectedDetails.record.method.evaluationStatus}) · Engine:{" "}
                            {selectedDetails.record.engine.id}@
                            {selectedDetails.record.engine.version} · Preprocessing:{" "}
                            {selectedDetails.record.preprocessing.id}@
                            {selectedDetails.record.preprocessing.version}
                          </p>
                        </div>
                      </article>
                    )}
                  </div>
                )}
              </TabsContent>

              {/* C. Chronological Timeline */}
              <TabsContent ref={timelineContentRef} value="timeline" className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/25 px-4 py-2.5 text-xs text-muted-foreground">
                  <span>
                    {text(
                      "Observations are grouped by their independent source clock. Gaps are not interpolated and do not imply continuous monitoring or cross-stream alignment.",
                    )}
                  </span>
                  <span className="font-mono text-[10px] uppercase text-foreground">
                    {text("{gaps} interval gaps · {insufficient} insufficient/inconclusive", {
                      gaps: timeline.gaps.length,
                      insufficient: timeline.insufficientIntervals.length,
                    })}
                  </span>
                </div>

                {timeline.placed.length > 0 ? (
                  <>
                    <ol
                      className="space-y-2"
                      aria-label={text("Chronological observations by source clock")}
                    >
                      {pagedTimelineItems.map((item) => {
                        const selected = selectedRecordId === item.record.id;
                        const clock = item.record.sourceInterval?.timeBase;
                        return (
                          <li key={item.record.id} className="space-y-2">
                            {item.gapFromPreviousSec !== null &&
                              item.gapFromPreviousSec > 0.001 && (
                                <div className="flex items-center gap-2 rounded border border-dashed border-border bg-muted/20 px-3 py-1.5 font-mono text-[11px] text-muted-foreground">
                                  <Layers className="size-3.5 shrink-0" aria-hidden="true" />
                                  <span>
                                    {text("Unsampled interval gap: +{gap}s (not interpolated)", {
                                      gap: item.gapFromPreviousSec.toFixed(3),
                                    })}
                                  </span>
                                </div>
                              )}
                            <div
                              className={`flex flex-col justify-between gap-2 rounded-lg border p-3.5 sm:flex-row sm:items-center ${
                                selected
                                  ? "border-primary bg-primary/5 ring-1 ring-primary"
                                  : "border-border bg-background/60"
                              }`}
                            >
                              <div className="space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-mono text-xs font-semibold text-primary">
                                    {item.record.sourceInterval?.timeBase.origin === "UNSPECIFIED"
                                      ? text("Buffer-relative")
                                      : `${text("Actual")} (${item.record.sourceInterval?.timeBase.stream ?? text("source")})`}
                                    : {formatSeconds(item.actualTimestampSec)}
                                  </span>
                                  <span className="font-mono text-[11px] text-muted-foreground">
                                    {text("Requested: {time}", {
                                      time: formatSeconds(item.requestedTimestampSec),
                                    })}
                                    {item.timestampDriftSec !== null && item.timestampDriftSec !== 0
                                      ? ` (Δ ${item.timestampDriftSec > 0 ? "+" : ""}${item.timestampDriftSec.toFixed(3)}s)`
                                      : ""}
                                  </span>
                                  <Badge
                                    variant="outline"
                                    className={statusBadgeStyle(item.record.status)}
                                  >
                                    {item.record.status}
                                  </Badge>
                                  {selected && (
                                    <Badge variant="secondary">
                                      {text("Selected in Inspector")}
                                    </Badge>
                                  )}
                                </div>
                                <p className="text-xs text-muted-foreground">
                                  <span className="sr-only">{item.record.id}</span>
                                  {observationLabel(
                                    item.record.category,
                                    item.observationStatusLabel,
                                    text,
                                  )}{" "}
                                  · {item.record.explanation.summary}
                                </p>
                                <p className="font-mono text-[10px] text-muted-foreground">
                                  {text("Source clock: {clockId}; origin: {origin}", {
                                    clockId: item.sourceClockId ?? text("Unavailable"),
                                    origin: clock?.origin ?? text("Unavailable"),
                                  })}
                                </p>
                              </div>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                ref={(element) =>
                                  registerTimelineEntryButton(item.record.id, element)
                                }
                                data-timeline-record-id={item.record.id}
                                aria-label={text("Inspect evidence {id} at {time}", {
                                  id: item.record.id,
                                  time: formatSeconds(item.actualTimestampSec),
                                })}
                                aria-current={selected ? "true" : undefined}
                                onClick={() => handleJumpToRecord(item.record.id)}
                                className="self-start sm:self-center"
                              >
                                {text("Inspect")}
                              </Button>
                            </div>
                          </li>
                        );
                      })}
                    </ol>
                    {timelineTotalPages > 1 && (
                      <nav
                        aria-label={text("Timeline pages")}
                        className="flex items-center justify-between"
                      >
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          aria-label={text("Previous page")}
                          disabled={safeTimelinePage === 0}
                          onClick={() => setTimelinePage((current) => Math.max(0, current - 1))}
                        >
                          {text("Previous")}
                        </Button>
                        <span
                          className="font-mono text-xs text-muted-foreground"
                          role="status"
                          aria-live="polite"
                          aria-atomic="true"
                        >
                          {text(
                            "Showing {first}–{last} of {total} timeline observations; page {current} of {pages}",
                            {
                              first: safeTimelinePage * PAGE_SIZE + 1,
                              last: Math.min(
                                (safeTimelinePage + 1) * PAGE_SIZE,
                                timeline.placed.length,
                              ),
                              total: timeline.placed.length,
                              current: safeTimelinePage + 1,
                              pages: timelineTotalPages,
                            },
                          )}
                        </span>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          aria-label={text("Next page")}
                          disabled={safeTimelinePage + 1 >= timelineTotalPages}
                          onClick={() =>
                            setTimelinePage((current) =>
                              Math.min(timelineTotalPages - 1, current + 1),
                            )
                          }
                        >
                          {text("Next")}
                        </Button>
                      </nav>
                    )}
                  </>
                ) : (
                  <div className="rounded-lg border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
                    {text("No observations produced a valid actual source-clock timestamp.")}
                  </div>
                )}

                {timeline.unplaced.length > 0 && (
                  <div className="space-y-2 border-t border-border pt-4">
                    <p className="font-mono text-[10px] uppercase text-destructive">
                      {text("Unplaced / unavailable source-timestamp observations ({count})", {
                        count: timeline.unplaced.length,
                      })}
                    </p>
                    <ul
                      className="space-y-2"
                      aria-label={text("Unplaced observations without actual timestamp")}
                    >
                      {timeline.unplaced.map((item) => {
                        const selected = selectedRecordId === item.record.id;
                        return (
                          <li
                            key={item.record.id}
                            className={`flex flex-col justify-between gap-2 rounded-lg border p-3 text-xs sm:flex-row sm:items-center ${
                              selected
                                ? "border-primary bg-primary/5 ring-1 ring-primary"
                                : "border-destructive/30 bg-destructive/5"
                            }`}
                          >
                            <div>
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono font-medium">{item.record.id}</span>
                                <Badge
                                  variant="outline"
                                  className={statusBadgeStyle(item.record.status)}
                                >
                                  {item.record.status}
                                </Badge>
                                {selected && (
                                  <Badge variant="secondary">{text("Selected in Inspector")}</Badge>
                                )}
                                <span className="font-mono text-[11px] text-muted-foreground">
                                  {item.actualTimestampSec === null
                                    ? text("Requested: {time} · Actual: Unavailable (null)", {
                                        time: formatSeconds(item.requestedTimestampSec),
                                      })
                                    : text(
                                        "Requested: {requested}; reported actual time: {actual}; source interval unavailable, so no timeline position is assigned.",
                                        {
                                          requested: formatSeconds(item.requestedTimestampSec),
                                          actual: formatSeconds(item.actualTimestampSec),
                                        },
                                      )}
                                </span>
                              </div>
                              <p className="mt-1 font-mono text-[10px] text-muted-foreground">
                                {text("Source clock unavailable; no timeline position assigned.")}
                              </p>
                              <p className="mt-1 text-muted-foreground">
                                {item.record.explanation.summary}
                              </p>
                            </div>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              ref={(element) =>
                                registerTimelineEntryButton(item.record.id, element)
                              }
                              data-timeline-record-id={item.record.id}
                              aria-label={text(
                                "Inspect unplaced evidence {id}; requested {time}; actual timestamp unavailable",
                                {
                                  id: item.record.id,
                                  time: formatSeconds(item.requestedTimestampSec),
                                },
                              )}
                              aria-current={selected ? "true" : undefined}
                              onClick={() => handleJumpToRecord(item.record.id)}
                              className="self-start sm:self-center"
                            >
                              {text("Inspect")}
                            </Button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
              </TabsContent>

              {/* D. Explainability & Rule Traces */}
              <TabsContent value="traces" className="space-y-4">
                {bundle.ruleTraces.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-border p-8 text-center text-xs text-muted-foreground">
                    {text("No rule traces were emitted for this evidence bundle.")}
                  </div>
                ) : (
                  <ol className="space-y-4" aria-label={text("Evidence rule traces")}>
                    {bundle.ruleTraces.map((trace) => {
                      const refs = summarizeTraceReferences(trace, evidenceIndex);
                      return (
                        <li
                          key={trace.id}
                          className="min-w-0 space-y-3 rounded-lg border border-border bg-background/60 p-4 sm:p-5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                            <div className="min-w-0">
                              <p className="font-mono text-[10px] uppercase text-muted-foreground">
                                {text("Rule {rule} · v{version}", {
                                  rule: trace.ruleId,
                                  version: trace.ruleVersion,
                                })}
                              </p>
                              <h4 className="mt-0.5 break-all font-mono text-sm font-semibold">
                                {trace.id}
                              </h4>
                            </div>
                            <Badge variant="outline" className={traceOutcomeStyle(trace.outcome)}>
                              {trace.outcome}
                            </Badge>
                          </div>

                          <p className="text-xs leading-5 text-foreground">{trace.explanation}</p>

                          {trace.abstentionReasons.length > 0 && (
                            <div className="rounded-md border border-chart-2/35 bg-chart-2/10 p-3 text-xs">
                              <p className="font-semibold text-foreground">
                                {text("Abstention rationale")}
                              </p>
                              <ul className="mt-1 space-y-1 text-muted-foreground">
                                {trace.abstentionReasons.map((reason) => (
                                  <li key={reason}>• {reason}</li>
                                ))}
                              </ul>
                            </div>
                          )}

                          <div className="space-y-1.5 text-xs">
                            <p className="font-mono text-[10px] uppercase text-muted-foreground">
                              {text("Evaluated rule conditions")}
                            </p>
                            <ul className="space-y-1">
                              {trace.conditions.map((cond) => (
                                <li key={cond.id} className="flex items-start gap-2">
                                  {conditionIcon(cond.evaluation)}
                                  <span>
                                    <strong className="font-mono text-[11px]">{cond.id}</strong> (
                                    {cond.evaluation}): {cond.description}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          </div>

                          <div className="space-y-2 border-t border-border pt-3 text-xs">
                            <p className="font-mono text-[10px] uppercase text-muted-foreground">
                              {text("Supporting evidence references ({count})", {
                                count: refs.inputs.length,
                              })}
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {refs.inputs.map(({ id }) => (
                                <Button
                                  key={id}
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  className="h-auto max-w-full whitespace-normal break-all px-2 py-1 text-left font-mono text-[10px]"
                                  onClick={() => handleJumpToRecord(id)}
                                >
                                  {id}
                                </Button>
                              ))}
                            </div>
                          </div>

                          {refs.conflicts.length > 0 && (
                            <div className="space-y-2 border-t border-border pt-3 text-xs">
                              <p className="font-mono text-[10px] uppercase text-destructive">
                                {text("Conflicting evidence references ({count})", {
                                  count: refs.conflicts.length,
                                })}
                              </p>
                              <div className="flex flex-wrap gap-1.5">
                                {refs.conflicts.map(({ id }) => (
                                  <Button
                                    key={id}
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="h-auto max-w-full whitespace-normal break-all border-destructive/40 px-2 py-1 text-left font-mono text-[10px] text-destructive"
                                    onClick={() => handleJumpToRecord(id)}
                                  >
                                    {id}
                                  </Button>
                                ))}
                              </div>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                )}
              </TabsContent>
            </Tabs>
          )}
        </div>
      )}
    </section>
  );
});
