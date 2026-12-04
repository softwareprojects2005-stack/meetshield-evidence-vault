import { lazy, Suspense, useState, type FormEvent } from "react";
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
} from "lucide-react";
import { toast } from "sonner";

import { CaseStatusBadge } from "@/components/CaseStatusBadge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import type { ForensicAnalysisReport } from "@/lib/forensic-engine";
import {
  CASE_STATUSES,
  caseDetailQueryOptions,
  caseStatusLabel,
  formatCaseReference,
  profileQueryOptions,
  updateCase,
  type CaseActivityRecord,
  type CaseStatus,
} from "@/lib/meetshield-data";
import { extractExtendedProfile, formatTimestamp } from "@/lib/preferences";
import { getRoleMeta } from "@/lib/rbac";
import type { RetentionPolicy } from "@/lib/security";
import {
  appendVaultAuditEntry,
  caseVaultQueryOptions,
  purgeRetainedMediaFromVault,
  recordReviewDecisionInVault,
  retainMediaInPrivateVault,
  retentionPolicyLabel,
  saveForensicReportToVault,
  updateRetentionPolicyInVault,
  type ReviewDecisionType,
} from "@/lib/vault-storage";

const ForensicAnalyzerPanel = lazy(() =>
  import("@/components/ForensicAnalyzerPanel").then((m) => ({ default: m.ForensicAnalyzerPanel })),
);
const RetentionControlsPanel = lazy(() =>
  import("@/components/RetentionControlsPanel").then((m) => ({ default: m.RetentionControlsPanel })),
);
const ReviewDecisionPanel = lazy(() =>
  import("@/components/ReviewDecisionPanel").then((m) => ({ default: m.ReviewDecisionPanel })),
);
const PdfReportDialog = lazy(() =>
  import("@/components/PdfReportDialog").then((m) => ({ default: m.PdfReportDialog })),
);

export const Route = createFileRoute("/_authenticated/cases/$caseId_")({
  head: () => ({
    meta: [
      { title: "Case record | MeetShield" },
      { name: "description", content: "Review and update a private MeetShield investigation case record." },
      { property: "og:title", content: "Case record | MeetShield" },
      { property: "og:description", content: "Review and update a private MeetShield investigation case record." },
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
  const queryClient = useQueryClient();

  const vaultQuery = useQuery(caseVaultQueryOptions(currentUser.id, caseId));

  const [editOpen, setEditOpen] = useState(false);
  const [pdfOpen, setPdfOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [lastLocalFile, setLastLocalFile] = useState<File | null>(null);

  const vault = vaultQuery.data ?? {
    forensicReport: null,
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
      queryClient.invalidateQueries({ queryKey: ["meetshield", "case-detail", currentUser.id, caseId] }),
      queryClient.invalidateQueries({ queryKey: ["meetshield", "case-vault", currentUser.id, caseId] }),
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
      setError("Enter a case title to continue.");
      return;
    }
    setSaving(true);
    try {
      await updateCase(caseId, { title, source_context: sourceContext });
      await refreshCaseAndVault();
      setEditOpen(false);
      toast.success("Case file updated.");
    } catch {
      setError("The case could not be updated. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  async function handleStatusChange(value: string) {
    if (!CASE_STATUSES.includes(value as CaseStatus) || value === data?.record.status) return;
    try {
      await updateCase(caseId, { status: value as CaseStatus });
      await refreshCaseAndVault();
      toast.success("Case status updated.");
    } catch {
      toast.error("The status could not be updated.");
    }
  }

  async function handleSaveForensicReport(report: ForensicAnalysisReport) {
    await saveForensicReportToVault({
      userId: currentUser.id,
      caseId,
      report,
      actorName: profile.display_name,
      actorRole: ext.role,
    });
    if (data && (data.record.status === "OPEN" || data.record.status === "ANALYZING")) {
      await updateCase(caseId, { status: "PENDING_REVIEW" });
    }
    await refreshCaseAndVault();
  }

  async function handleUpdateRetention(policy: RetentionPolicy, legalHoldReason?: string) {
    await updateRetentionPolicyInVault({
      userId: currentUser.id,
      caseId,
      policy,
      legalHoldReason,
      currentState: vault.retention,
      actorName: profile.display_name,
      actorRole: ext.role,
    });
    await refreshCaseAndVault();
  }

  async function handleRetainFile(file: File) {
    await retainMediaInPrivateVault({
      userId: currentUser.id,
      caseId,
      file,
      currentState: vault.retention,
      actorName: profile.display_name,
      actorRole: ext.role,
    });
    await refreshCaseAndVault();
  }

  async function handlePurgeMedia() {
    await purgeRetainedMediaFromVault({
      userId: currentUser.id,
      caseId,
      currentState: vault.retention,
      actorName: profile.display_name,
      actorRole: ext.role,
    });
    await refreshCaseAndVault();
  }

  async function handleSubmitReview(input: {
    decision: ReviewDecisionType;
    comment: string;
    reasonCode: string;
  }) {
    if (!data) return;
    await recordReviewDecisionInVault({
      userId: currentUser.id,
      caseId,
      decision: input.decision,
      comment: input.comment,
      reasonCode: input.reasonCode,
      previousStatus: data.record.status,
      reviewerName: profile.display_name,
      reviewerRole: ext.role,
      reportSha256: vault.forensicReport?.sha256 ?? null,
    });
    await refreshCaseAndVault();
  }

  async function handlePdfExported() {
    await appendVaultAuditEntry(currentUser.id, caseId, {
      action: "report.exported",
      actorId: currentUser.id,
      actorName: profile.display_name,
      actorRole: ext.role,
      summary: "Generated and downloaded branded PDF forensic report.",
      metadata: {
        confidence: vault.forensicReport?.overallConfidence ?? null,
        decisionsCount: vault.decisions.length,
      },
    });
    await refreshCaseAndVault();
  }

  const caseReference = formatCaseReference(data.record.id);
  const fmt = (iso: string) =>
    formatTimestamp(iso, { language: ext.preferences.language, timezone: ext.preferences.timezone });

  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link to="/cases" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" aria-hidden="true" /> Case files
        </Link>
        <div className="flex items-center gap-2">
          <Badge variant="outline" className={getRoleMeta(ext.role).badgeClass}>
            {getRoleMeta(ext.role).label}
          </Badge>
          <span className="font-mono text-xs text-muted-foreground">{caseReference}</span>
        </div>
      </div>

      {/* Case Header */}
      <section className="border-b border-border pb-6">
        <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-start">
          <div className="min-w-0">
            <div className="mb-3 flex flex-wrap items-center gap-3">
              <p className="font-mono text-[10px] uppercase text-primary">Case record</p>
              <CaseStatusBadge status={data.record.status} />
              {vault.forensicReport && (
                <Badge variant="outline" className="border-primary/30 bg-primary/10 font-mono text-[10px] text-primary">
                  Confidence: {vault.forensicReport.overallConfidence}%
                </Badge>
              )}
              {vault.decisions[0] && (
                <Badge variant="outline" className="font-mono text-[10px]">
                  Disposition: {vault.decisions[0].decision}
                </Badge>
              )}
            </div>
            <h1 className="break-words text-3xl font-semibold">{data.record.title}</h1>
            <p className="mt-3 max-w-3xl whitespace-pre-wrap text-sm leading-6 text-muted-foreground">
              {data.record.source_context || "No incident summary has been added."}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => { setError(""); setEditOpen(true); }}>
              <Pencil aria-hidden="true" /> Edit details
            </Button>
            <Button type="button" onClick={() => setPdfOpen(true)}>
              <FileText aria-hidden="true" /> Export PDF Report
            </Button>
          </div>
        </div>
      </section>

      {/* Investigation Tabs */}
      <Tabs defaultValue="forensics" className="space-y-6">
        <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1 bg-muted/50 p-1">
          <TabsTrigger value="forensics" className="gap-2">
            <Cpu className="size-3.5" aria-hidden="true" /> Forensic Analysis
          </TabsTrigger>
          <TabsTrigger value="retention" className="gap-2">
            <HardDrive className="size-3.5" aria-hidden="true" /> Retention & Custody
          </TabsTrigger>
          <TabsTrigger value="review" className="gap-2">
            <Gavel className="size-3.5" aria-hidden="true" /> Review Decisions ({vault.decisions.length})
          </TabsTrigger>
          <TabsTrigger value="audit" className="gap-2">
            <History className="size-3.5" aria-hidden="true" /> Activity & Audit
          </TabsTrigger>
        </TabsList>

        <TabsContent value="forensics">
          <Suspense fallback={<TabSkeleton />}>
            <ForensicAnalyzerPanel
              savedReport={vault.forensicReport}
              role={ext.role}
              language={ext.preferences.language}
              timezone={ext.preferences.timezone}
              onSaveReport={handleSaveForensicReport}
              onSelectedLocalFile={setLastLocalFile}
            />
          </Suspense>
        </TabsContent>

        <TabsContent value="retention">
          <Suspense fallback={<TabSkeleton />}>
            <RetentionControlsPanel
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
                    <p className="font-mono text-[10px] uppercase text-muted-foreground">Append-only audit trail</p>
                    <h2 id="activity-heading" className="mt-1 text-lg font-semibold">
                      Case & Vault Activity
                    </h2>
                  </div>
                  <div className="w-full sm:w-56">
                    <Label className="sr-only" htmlFor="case-status">
                      Case status
                    </Label>
                    <Select value={data.record.status} onValueChange={(value) => void handleStatusChange(value)}>
                      <SelectTrigger id="case-status" aria-label="Case status">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {CASE_STATUSES.map((status) => (
                          <SelectItem key={status} value={status}>
                            {caseStatusLabel(status)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {/* Vault audit entries */}
                {vault.auditTrail.length > 0 && (
                  <div className="mt-4">
                    <p className="font-mono text-[10px] uppercase text-primary">Forensic, Retention & Review Events</p>
                    <ol className="mt-2 divide-y divide-border rounded-lg border border-border bg-card px-4">
                      {vault.auditTrail.map((entry) => (
                        <li key={entry.id} className="flex gap-3.5 py-3.5">
                          <Activity className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <p className="text-sm font-medium">{entry.summary}</p>
                              <time className="font-mono text-[10px] uppercase text-muted-foreground" dateTime={entry.createdAt}>
                                {fmt(entry.createdAt)}
                              </time>
                            </div>
                            <p className="mt-1 font-mono text-[10px] uppercase text-muted-foreground">
                              {entry.action} · {entry.actorName} ({getRoleMeta(entry.actorRole).label})
                            </p>
                          </div>
                        </li>
                      ))}
                    </ol>
                  </div>
                )}

                {/* Postgres trigger audit entries */}
                <div className="mt-6">
                  <p className="font-mono text-[10px] uppercase text-muted-foreground">Database Record Triggers</p>
                  {data.activity.length > 0 ? (
                    <ol className="divide-y divide-border">
                      {data.activity.map((event) => (
                        <ActivityItem key={event.id} event={event} formatDateFn={fmt} />
                      ))}
                    </ol>
                  ) : (
                    <p className="py-10 text-sm text-muted-foreground">No database activity has been recorded.</p>
                  )}
                </div>
              </section>
            </div>

            <aside className="space-y-6">
              <div className="rounded-md border border-border bg-card p-5">
                <div className="flex items-center gap-2 text-primary">
                  <FileText className="size-4" aria-hidden="true" />
                  <h2 className="text-sm font-semibold text-foreground">Record details</h2>
                </div>
                <dl className="mt-5 space-y-4">
                  <div className="flex items-start gap-3">
                    <CalendarDays className="mt-0.5 size-4 text-muted-foreground" aria-hidden="true" />
                    <div>
                      <dt className="font-mono text-[10px] uppercase text-muted-foreground">Created</dt>
                      <dd className="mt-1 text-sm">{fmt(data.record.created_at)}</dd>
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <Clock3 className="mt-0.5 size-4 text-muted-foreground" aria-hidden="true" />
                    <div>
                      <dt className="font-mono text-[10px] uppercase text-muted-foreground">Last updated</dt>
                      <dd className="mt-1 text-sm">{fmt(data.record.updated_at)}</dd>
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <HardDrive className="mt-0.5 size-4 text-muted-foreground" aria-hidden="true" />
                    <div>
                      <dt className="font-mono text-[10px] uppercase text-muted-foreground">Retention policy</dt>
                      <dd className="mt-1 text-sm">{retentionPolicyLabel(vault.retention.policy)}</dd>
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <History className="mt-0.5 size-4 text-muted-foreground" aria-hidden="true" />
                    <div>
                      <dt className="font-mono text-[10px] uppercase text-muted-foreground">Total audit entries</dt>
                      <dd className="mt-1 text-sm tabular-nums">{data.activity.length + vault.auditTrail.length}</dd>
                    </div>
                  </div>
                </dl>
              </div>
              <div className="flex items-start gap-3 border-l-2 border-primary/70 pl-4">
                <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                <p className="text-xs leading-5 text-muted-foreground">
                  This record, its forensic manifest, and its activity history are isolated to the account that created it via Postgres RLS and private storage policies.
                </p>
              </div>
            </aside>
          </div>
        </TabsContent>
      </Tabs>

      {/* Edit Case Modal */}
      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="sm:max-w-[560px]">
          <DialogHeader>
            <p className="font-mono text-[10px] uppercase text-primary">Case details</p>
            <DialogTitle>Edit case file</DialogTitle>
            <DialogDescription>Changes are added to the case activity history.</DialogDescription>
          </DialogHeader>
          <form key={String(editOpen)} className="space-y-4" onSubmit={(event) => void handleUpdate(event)}>
            <div className="space-y-2">
              <Label htmlFor="edit-case-title">Case title</Label>
              <Input id="edit-case-title" name="title" maxLength={160} required defaultValue={data.record.title} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-case-summary">Incident summary</Label>
              <Textarea
                id="edit-case-summary"
                name="source_context"
                maxLength={4000}
                rows={4}
                defaultValue={data.record.source_context}
              />
            </div>
            {error && (
              <p className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm" role="alert">
                {error}
              </p>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving && <LoaderCircle className="animate-spin" aria-hidden="true" />}
                Save changes
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {pdfOpen && (
        <Suspense fallback={null}>
          <PdfReportDialog
            open={pdfOpen}
            onOpenChange={setPdfOpen}
            caseRecord={data.record}
            caseReference={caseReference}
            vault={vault}
            investigator={{
              name: profile.display_name,
              email: currentUser.email ?? "",
              role: ext.role,
              badgeId: ext.badgeId,
              organization: ext.organization,
              language: ext.preferences.language,
              timezone: ext.preferences.timezone,
            }}
            onReportExported={handlePdfExported}
          />
        </Suspense>
      )}
    </div>
  );
}

function ActivityItem({
  event,
  formatDateFn,
}: {
  event: CaseActivityRecord;
  formatDateFn: (iso: string) => string;
}) {
  const details = event.details;
  let description = "Case record updated.";
  if (event.event_type === "case.created") {
    description = "Case record created.";
  } else {
    const changes: string[] = [];
    if (details["title_changed"] === true) changes.push("Title changed");
    if (details["source_context_changed"] === true) changes.push("Incident summary changed");
    if (details["status_from"] !== details["status_to"]) {
      const status = CASE_STATUSES.find((candidate) => candidate === details["status_to"]);
      if (status) changes.push(`Status set to ${caseStatusLabel(status)}`);
    }
    if (changes.length > 0) description = changes.join(" · ");
  }

  return (
    <li className="flex gap-4 py-4">
      <span className="mt-1.5 size-2 shrink-0 rounded-full bg-chart-1" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <p className="text-sm font-medium">{description}</p>
          <time className="font-mono text-[10px] uppercase text-muted-foreground" dateTime={event.created_at}>
            {formatDateFn(event.created_at)}
          </time>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">{event.actor_id ? "You" : "System"}</p>
      </div>
    </li>
  );
}
