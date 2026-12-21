import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from "react";
import { useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import {
  Activity,
  ArrowLeft,
  CalendarDays,
  Clock3,
  Cpu,
  FileText,
  Gavel,
  HardDrive,
  History,
  LoaderCircle,
  Pencil,
  ShieldCheck,
  Video,
} from "lucide-react";
import { toast } from "sonner";

import { CaseStatusBadge } from "@/components/CaseStatusBadge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import type { ForensicAnalysisReport } from "@/lib/forensic-engine";
import type { EvidenceBundle } from "@/lib/forensic/evidence-schema";
import type { RppgAcquisitionResult } from "@/lib/forensic/rppg-observation";
import type { RppgProcessingResult } from "@/lib/forensic/rppg-processing";
import type { FaceSamplingResult } from "@/lib/forensic/face-observation";
import {
  CASE_STATUSES,
  caseDetailQueryOptions,
  formatCaseReference,
  profileQueryOptions,
  updateCase,
  type CaseActivityRecord,
  type CaseStatus,
} from "@/lib/meetshield-data";
import { extractExtendedProfile, formatTimestamp, type SupportedLanguage } from "@/lib/preferences";
import { parseUserRole } from "@/lib/rbac";
import { authorizeCasePermissionServerFn } from "@/lib/case-permissions";
import type { RetentionPolicy } from "@/lib/security";
import { caseVaultQueryOptions, type ReviewDecisionType } from "@/lib/vault-storage";
import {
  getLocalizedRetentionPolicyLabel,
  getLocalizedRoleMeta,
  getLocalizedCaseStatusLabel,
  workspaceText,
  type WorkspaceCopyKey,
} from "@/lib/workspace-copy";

const ForensicAnalyzerPanel = lazy(() =>
  import("@/components/ForensicAnalyzerPanel").then((m) => ({ default: m.ForensicAnalyzerPanel })),
);
const RetentionControlsPanel = lazy(() =>
  import("@/components/RetentionControlsPanel").then((m) => ({
    default: m.RetentionControlsPanel,
  })),
);
const ReviewDecisionPanel = lazy(() =>
  import("@/components/ReviewDecisionPanel").then((m) => ({ default: m.ReviewDecisionPanel })),
);
const loadPdfReportDialog = () =>
  import("@/components/PdfReportDialog").then((m) => ({ default: m.PdfReportDialog }));
const PdfReportDialog = lazy(loadPdfReportDialog);
const ChallengeCapturePanel = lazy(() =>
  import("@/components/ChallengeCapturePanel").then((m) => ({
    default: m.ChallengeCapturePanel,
  })),
);

export const Route = createFileRoute("/_authenticated/cases_/$caseId")({
  head: () => ({
    meta: [
      { title: "Case Record | MeetShield" },
      {
        name: "description",
        content: "Review and update a private MeetShield investigation case record.",
      },
      { property: "og:title", content: "Case record | MeetShield" },
      {
        property: "og:description",
        content: "Review and update a private MeetShield investigation case record.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  loader: async ({ context, params }) => {
    const result = await context.queryClient.ensureQueryData(
      caseDetailQueryOptions(context.currentUser.id, params.caseId),
    );
    if (!result) throw notFound();
    return result;
  },
  component: CaseDetailPage,
});

function TabSkeleton() {
  return (
    <div className="space-y-4 rounded-xl border border-border bg-card p-6">
      <Skeleton className="h-6 w-56" />
      <Skeleton className="h-24 w-full" />
      <Skeleton className="h-40 w-full" />
    </div>
  );
}

function CaseDetailPage() {
  const { currentUser } = Route.useRouteContext();
  const { caseId } = Route.useParams();
  const { data } = useSuspenseQuery(caseDetailQueryOptions(currentUser.id, caseId));
  const { data: profile } = useSuspenseQuery(profileQueryOptions(currentUser.id));
  if (!data) throw notFound();

  const ext = extractExtendedProfile(currentUser);
  const language = ext.preferences.language;
  const text = (key: WorkspaceCopyKey, values?: Record<string, string | number>) =>
    workspaceText(language, key, values);
  const queryClient = useQueryClient();

  useEffect(() => {
    document.title = `${workspaceText(language, "Case Record")} | MeetShield`;
  }, [language]);

  const vaultQuery = useQuery(caseVaultQueryOptions(currentUser.id, caseId));

  const [editOpen, setEditOpen] = useState(false);
  const [pdfOpen, setPdfOpen] = useState(false);
  const [pdfMounted, setPdfMounted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [lastLocalFile, setLastLocalFile] = useState<File | null>(null);
  const [sessionAnalysis, setSessionAnalysis] = useState<{
    report: ForensicAnalysisReport | null;
    evidenceBundle: EvidenceBundle | null;
    faceSampling: FaceSamplingResult | null;
    rppgAcquisition: RppgAcquisitionResult | null;
    rppgProcessing: RppgProcessingResult | null;
  }>({
    report: null,
    evidenceBundle: null,
    faceSampling: null,
    rppgAcquisition: null,
    rppgProcessing: null,
  });
  const editTriggerRef = useRef<HTMLButtonElement | null>(null);
  const pdfTriggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    setEditOpen(false);
    setPdfOpen(false);
    setPdfMounted(false);
    setSaving(false);
    setError("");
    setLastLocalFile(null);
    setSessionAnalysis({
      report: null,
      evidenceBundle: null,
      faceSampling: null,
      rppgAcquisition: null,
      rppgProcessing: null,
    });
  }, [caseId]);

  const vault = vaultQuery.data ?? {
    forensicReport: null,
    legacyForensicReport: false,
    retention: {
      policy: "ZERO_RETENTION" as RetentionPolicy,
      legalHoldReason: "",
      expiresAt: null,
      retainedMediaPath: null,
      retainedMediaName: null,
      retainedMediaBytes: 0,
      retainedMediaSha256: null,
      scanStatus: "NOT_RETAINED" as const,
      updatedAt: data.record.updated_at,
      autoPurgedAt: null,
    },
    decisions: [],
    auditTrail: [],
  };

  async function refreshCaseAndVault() {
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: ["meetshield", "case-detail", currentUser.id, caseId],
      }),
      queryClient.invalidateQueries({
        queryKey: ["meetshield", "case-vault", currentUser.id, caseId],
      }),
      queryClient.invalidateQueries({ queryKey: ["meetshield", "dashboard"] }),
      queryClient.invalidateQueries({ queryKey: ["meetshield", "cases"] }),
    ]);
  }

  async function handleUpdate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const formData = new FormData(event.currentTarget);
    const title = String(formData.get("title") ?? "").trim();
    const sourceContext = String(formData.get("source_context") ?? "").trim();
    if (!title) {
      setError(text("Enter a case title to continue."));
      return;
    }
    setSaving(true);
    try {
      await updateCase(caseId, { title, source_context: sourceContext });
      await refreshCaseAndVault();
      setEditOpen(false);
      toast.success(text("Case file updated."));
    } catch {
      setError(text("The case could not be updated. Please try again."));
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveForensicReport(report: ForensicAnalysisReport) {
    void report;
    await authorizeCasePermissionServerFn({
      data: { caseId, permission: "analysis:run", purpose: "mutate" },
    });
  }

  async function handleUpdateRetention(policy: RetentionPolicy, legalHoldReason?: string) {
    void policy;
    void legalHoldReason;
    await authorizeCasePermissionServerFn({
      data: { caseId, permission: "retention:manage", purpose: "mutate" },
    });
  }

  async function handleRetainFile(file: File) {
    void file;
    await authorizeCasePermissionServerFn({
      data: { caseId, permission: "media:retain", purpose: "mutate" },
    });
  }

  async function handlePurgeMedia() {
    await authorizeCasePermissionServerFn({
      data: { caseId, permission: "media:delete", purpose: "mutate" },
    });
  }

  async function handleSubmitReview(input: {
    decision: ReviewDecisionType;
    comment: string;
    reasonCode: string;
  }) {
    if (!data) return;
    await authorizeCasePermissionServerFn({
      data: {
        caseId,
        permission: input.decision === "FLAG" ? "review:flag" : "review:decide",
        purpose: "mutate",
      },
    });
  }

  const caseReference = formatCaseReference(data.record.id);
  const fmt = (iso: string) =>
    formatTimestamp(iso, {
      language: ext.preferences.language,
      timezone: ext.preferences.timezone,
    });

  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/cases"
          className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden="true" /> {text("Case files")}
        </Link>
        <div className="flex items-center gap-2">
          <Badge variant="outline" className={getLocalizedRoleMeta(ext.role, language).badgeClass}>
            {getLocalizedRoleMeta(ext.role, language).label}
          </Badge>
          <span className="font-mono text-xs text-muted-foreground">{caseReference}</span>
        </div>
      </div>

      {/* Case Header */}
      <section className="border-b border-border pb-6">
        <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-start">
          <div className="min-w-0">
            <div className="mb-3 flex flex-wrap items-center gap-3">
              <p className="font-mono text-[10px] uppercase text-primary">{text("Case record")}</p>
              <CaseStatusBadge status={data.record.status} language={language} />
              {vault.decisions[0] && (
                <Badge variant="outline" className="font-mono text-[10px]">
                  {text("Disposition: {decision}", {
                    decision: vault.decisions[0].decision,
                  })}
                </Badge>
              )}
            </div>
            <h1 className="break-words text-3xl font-semibold">{data.record.title}</h1>
            <p className="mt-3 max-w-3xl whitespace-pre-wrap text-sm leading-6 text-muted-foreground">
              {data.record.source_context || text("No incident summary has been added.")}
            </p>
          </div>
          <div className="flex w-full shrink-0 flex-wrap gap-2 sm:w-auto">
            <Button
              ref={editTriggerRef}
              type="button"
              variant="outline"
              className="w-full sm:w-auto"
              onClick={(event) => {
                editTriggerRef.current = event.currentTarget;
                setError("");
                setEditOpen(true);
              }}
            >
              <Pencil aria-hidden="true" /> {text("Edit details")}
            </Button>
            <Button
              ref={pdfTriggerRef}
              type="button"
              className="w-full sm:w-auto"
              onMouseEnter={() => void loadPdfReportDialog()}
              onFocus={() => void loadPdfReportDialog()}
              onClick={(event) => {
                pdfTriggerRef.current = event.currentTarget;
                setPdfMounted(true);
                setPdfOpen(true);
              }}
            >
              <FileText aria-hidden="true" /> {text("Export Case Summary")}
            </Button>
          </div>
        </div>
      </section>

      {/* Investigation Tabs */}
      <Tabs defaultValue="forensics" className="space-y-6">
        <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1 bg-muted/50 p-1">
          <TabsTrigger value="forensics" className="max-w-full gap-2 whitespace-normal text-left">
            <Cpu className="size-3.5 shrink-0" aria-hidden="true" /> {text("Forensic Analysis")}
          </TabsTrigger>
          <TabsTrigger value="retention" className="max-w-full gap-2 whitespace-normal text-left">
            <HardDrive className="size-3.5 shrink-0" aria-hidden="true" />{" "}
            {text("Retention & Custody")}
          </TabsTrigger>
          <TabsTrigger value="review" className="max-w-full gap-2 whitespace-normal text-left">
            <Gavel className="size-3.5 shrink-0" aria-hidden="true" />{" "}
            {text("Review Decisions ({count})", { count: vault.decisions.length })}
          </TabsTrigger>
          <TabsTrigger value="audit" className="max-w-full gap-2 whitespace-normal text-left">
            <History className="size-3.5 shrink-0" aria-hidden="true" /> {text("Activity & Audit")}
          </TabsTrigger>
          <TabsTrigger value="challenge" className="max-w-full gap-2 whitespace-normal text-left">
            <Video className="size-3.5 shrink-0" aria-hidden="true" /> {text("Challenge capture")}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="forensics">
          <Suspense fallback={<TabSkeleton />}>
            <ForensicAnalyzerPanel
              key={caseId}
              savedReport={vault.forensicReport}
              legacyReportNeedsReview={vault.legacyForensicReport}
              role={ext.role}
              language={ext.preferences.language}
              timezone={ext.preferences.timezone}
              onSaveReport={handleSaveForensicReport}
              onSelectedLocalFile={setLastLocalFile}
              onSessionAnalysisChange={setSessionAnalysis}
            />
          </Suspense>
        </TabsContent>

        <TabsContent value="retention">
          <Suspense fallback={<TabSkeleton />}>
            <RetentionControlsPanel
              key={caseId}
              retention={vault.retention}
              role={ext.role}
              language={ext.preferences.language}
              timezone={ext.preferences.timezone}
              lastAnalyzedFile={lastLocalFile}
              onUpdatePolicy={handleUpdateRetention}
              onRetainFile={handleRetainFile}
              onPurgeMedia={handlePurgeMedia}
            />
          </Suspense>
        </TabsContent>

        <TabsContent value="review">
          <Suspense fallback={<TabSkeleton />}>
            <ReviewDecisionPanel
              key={caseId}
              decisions={vault.decisions}
              role={ext.role}
              language={ext.preferences.language}
              timezone={ext.preferences.timezone}
              onSubmitDecision={handleSubmitReview}
            />
          </Suspense>
        </TabsContent>

        <TabsContent value="audit">
          <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_340px]">
            <div className="space-y-6">
              <section aria-labelledby="activity-heading">
                <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
                  <div>
                    <p className="font-mono text-[10px] uppercase text-muted-foreground">
                      {text("Case & Vault Activity")}
                    </p>
                    <h2 id="activity-heading" className="mt-1 text-lg font-semibold">
                      {text("Case & Vault Activity")}
                    </h2>
                  </div>
                  <div className="w-fit">
                    <p className="sr-only">{text("Case status")}</p>
                    <CaseStatusBadge status={data.record.status} language={language} />
                  </div>
                </div>

                {/* Vault audit entries */}
                {vault.auditTrail.length > 0 && (
                  <div className="mt-4">
                    <p className="font-mono text-[10px] uppercase text-chart-2">
                      {text("Legacy Storage Activity Snapshot · Unverified")}
                    </p>
                    <p className="mt-2 text-xs text-muted-foreground">
                      {text(
                        "These owner-editable JSON entries are not an authoritative or append-only audit history.",
                      )}
                    </p>
                    <ol className="mt-2 divide-y divide-border rounded-lg border border-border bg-card px-4">
                      {vault.auditTrail.map((entry) => {
                        const actorRole = parseUserRole(entry.actorRole);
                        const actorRoleLabel =
                          entry.actorRole === "SYSTEM"
                            ? text("System")
                            : actorRole
                              ? getLocalizedRoleMeta(actorRole, language).label
                              : text("Unknown role (unverified)");
                        return (
                          <li key={entry.id} className="flex gap-3.5 py-3.5">
                            <Activity
                              className="mt-0.5 size-4 shrink-0 text-primary"
                              aria-hidden="true"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <p className="text-sm font-medium">{entry.summary}</p>
                                <time
                                  className="font-mono text-[10px] uppercase text-muted-foreground"
                                  dateTime={entry.createdAt}
                                >
                                  {fmt(entry.createdAt)}
                                </time>
                              </div>
                              <p className="mt-1 font-mono text-[10px] uppercase text-muted-foreground">
                                {entry.action} · {entry.actorName} ({actorRoleLabel})
                              </p>
                            </div>
                          </li>
                        );
                      })}
                    </ol>
                  </div>
                )}

                {/* Postgres trigger audit entries */}
                <div className="mt-6">
                  <p className="font-mono text-[10px] uppercase text-muted-foreground">
                    {text("Database Record Triggers")}
                  </p>
                  {data.activity.length > 0 ? (
                    <ol className="divide-y divide-border">
                      {data.activity.map((event) => (
                        <ActivityItem
                          key={event.id}
                          event={event}
                          formatDateFn={fmt}
                          language={language}
                        />
                      ))}
                    </ol>
                  ) : (
                    <p className="py-10 text-sm text-muted-foreground">
                      {text("No database activity has been recorded.")}
                    </p>
                  )}
                </div>
              </section>
            </div>

            <aside className="space-y-6">
              <div className="rounded-md border border-border bg-card p-5">
                <div className="flex items-center gap-2 text-primary">
                  <FileText className="size-4" aria-hidden="true" />
                  <h2 className="text-sm font-semibold text-foreground">
                    {text("Record details")}
                  </h2>
                </div>
                <dl className="mt-5 space-y-4">
                  <div className="flex items-start gap-3">
                    <CalendarDays
                      className="mt-0.5 size-4 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <div>
                      <dt className="font-mono text-[10px] uppercase text-muted-foreground">
                        {text("Created")}
                      </dt>
                      <dd className="mt-1 text-sm">{fmt(data.record.created_at)}</dd>
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <Clock3 className="mt-0.5 size-4 text-muted-foreground" aria-hidden="true" />
                    <div>
                      <dt className="font-mono text-[10px] uppercase text-muted-foreground">
                        {text("Last updated")}
                      </dt>
                      <dd className="mt-1 text-sm">{fmt(data.record.updated_at)}</dd>
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <HardDrive className="mt-0.5 size-4 text-muted-foreground" aria-hidden="true" />
                    <div>
                      <dt className="font-mono text-[10px] uppercase text-muted-foreground">
                        {text("Retention policy")}
                      </dt>
                      <dd className="mt-1 text-sm">
                        {getLocalizedRetentionPolicyLabel(vault.retention.policy, language)}
                      </dd>
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <History className="mt-0.5 size-4 text-muted-foreground" aria-hidden="true" />
                    <div>
                      <dt className="font-mono text-[10px] uppercase text-muted-foreground">
                        {text("Loaded event entries (includes unverified JSON)")}
                      </dt>
                      <dd className="mt-1 text-sm tabular-nums">
                        {data.activity.length + vault.auditTrail.length}
                      </dd>
                    </div>
                  </div>
                </dl>
              </div>
              <div className="flex items-start gap-3 border-l-2 border-primary/70 pl-4">
                <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                <p className="text-xs leading-5 text-muted-foreground">
                  {text(
                    "The checked-in schema scopes case access by owner, but deployed Cloud policies have not been verified. Storage activity is owner-editable and not tamper-proof.",
                  )}
                </p>
              </div>
            </aside>
          </div>
        </TabsContent>
        <TabsContent value="challenge">
          <Suspense fallback={<TabSkeleton />}>
            <ChallengeCapturePanel language={language} />
          </Suspense>
        </TabsContent>
      </Tabs>

      {/* Edit Case Modal */}
      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent
          className="sm:max-w-[560px]"
          onCloseAutoFocus={(event) => {
            if (editTriggerRef.current?.isConnected) {
              event.preventDefault();
              editTriggerRef.current.focus();
            }
          }}
        >
          <DialogHeader>
            <p className="font-mono text-[10px] uppercase text-primary">{text("Case details")}</p>
            <DialogTitle>{text("Edit case file")}</DialogTitle>
            <DialogDescription>
              {text("Changes are added to the case activity history.")}
            </DialogDescription>
          </DialogHeader>
          <form
            key={String(editOpen)}
            className="space-y-4"
            onSubmit={(event) => void handleUpdate(event)}
          >
            <div className="space-y-2">
              <Label htmlFor="edit-case-title">{text("Case title")}</Label>
              <Input
                id="edit-case-title"
                name="title"
                maxLength={160}
                required
                defaultValue={data.record.title}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-case-summary">{text("Incident summary")}</Label>
              <Textarea
                id="edit-case-summary"
                name="source_context"
                maxLength={4000}
                rows={4}
                defaultValue={data.record.source_context}
              />
            </div>
            {error && (
              <p
                className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm"
                role="alert"
              >
                {error}
              </p>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditOpen(false)}>
                {text("Cancel")}
              </Button>
              <Button type="submit" disabled={saving}>
                {saving && <LoaderCircle className="animate-spin" aria-hidden="true" />}
                {text("Save changes")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {pdfMounted && (
        <Suspense fallback={null}>
          <PdfReportDialog
            open={pdfOpen}
            onOpenChange={setPdfOpen}
            triggerRef={pdfTriggerRef}
            caseRecord={data.record}
            caseReference={caseReference}
            vault={vault}
            sessionReport={sessionAnalysis.report}
            sessionEvidenceBundle={sessionAnalysis.evidenceBundle}
            investigator={{
              name: profile.display_name,
              email: currentUser.email ?? "",
              role: ext.role,
              badgeId: ext.badgeId,
              organization: ext.organization,
              language: ext.preferences.language,
              timezone: ext.preferences.timezone,
            }}
            onBeforeExport={() =>
              authorizeCasePermissionServerFn({
                data: { caseId, permission: "report:export" },
              }).then(() => undefined)
            }
          />
        </Suspense>
      )}
    </div>
  );
}

function ActivityItem({
  event,
  formatDateFn,
  language,
}: {
  event: CaseActivityRecord;
  formatDateFn: (iso: string) => string;
  language: SupportedLanguage;
}) {
  const text = (key: WorkspaceCopyKey, values?: Record<string, string | number>) =>
    workspaceText(language, key, values);
  const details = event.details;
  let description = text("Case record updated.");
  if (event.event_type === "case.created") {
    description = text("Case record created.");
  } else {
    const changes: string[] = [];
    if (details["title_changed"] === true) changes.push(text("Title changed"));
    if (details["source_context_changed"] === true) {
      changes.push(text("Incident summary changed"));
    }
    if (details["status_from"] !== details["status_to"]) {
      const status = CASE_STATUSES.find((candidate) => candidate === details["status_to"]);
      if (status) {
        changes.push(
          text("Status set to {status}", {
            status: getLocalizedCaseStatusLabel(status, language),
          }),
        );
      }
    }
    if (changes.length > 0) description = changes.join(" · ");
  }

  return (
    <li className="flex gap-4 py-4">
      <span className="mt-1.5 size-2 shrink-0 rounded-full bg-chart-1" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <p className="text-sm font-medium">{description}</p>
          <time
            className="font-mono text-[10px] uppercase text-muted-foreground"
            dateTime={event.created_at}
          >
            {formatDateFn(event.created_at)}
          </time>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          {event.actor_id ? text("You") : text("System")}
        </p>
      </div>
    </li>
  );
}
