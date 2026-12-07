import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, HardDrive, Lock, ShieldCheck, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { CaseStatusBadge } from "@/components/CaseStatusBadge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { caseListQueryOptions, formatCaseReference } from "@/lib/meetshield-data";
import { extractExtendedProfile, formatTimestamp } from "@/lib/preferences";
import { hasPermission } from "@/lib/rbac";
import { authorizeCasePermissionServerFn } from "@/lib/case-permissions";
import {
  RELATIONAL_WORKFLOW_WRITES_AVAILABLE,
  WORKFLOW_PERSISTENCE_BLOCKED_MESSAGE,
} from "@/lib/workflow-persistence";
import {
  loadWorkspaceVaultInventory,
  retentionPolicyLabel,
  type VaultCaseSummary,
} from "@/lib/vault-storage";

export const Route = createFileRoute("/_authenticated/retention")({
  head: () => ({
    meta: [
      { title: "Retention & storage vault | MeetShield" },
      { name: "description", content: "Review legacy retention metadata and private storage usage." },
    ],
  }),
  loader: ({ context }) =>
    context.queryClient.ensureQueryData(
      caseListQueryOptions(context.currentUser.id, { page: 0, search: "", status: "ALL" }),
    ),
  component: RetentionConsolePage,
});

function RetentionConsolePage() {
  const { currentUser } = Route.useRouteContext();
  const { data: casePage } = useSuspenseQuery(
    caseListQueryOptions(currentUser.id, { page: 0, search: "", status: "ALL" }),
  );
  const ext = extractExtendedProfile(currentUser);
  const canDelete = hasPermission(ext.role, "media:delete");

  const inventoryQuery = useQuery({
    queryKey: ["meetshield", "vault-inventory", currentUser.id, casePage.rows.map((r) => r.id).join(",")],
    queryFn: () => loadWorkspaceVaultInventory(currentUser.id, casePage.rows),
  });

  const rows = inventoryQuery.data ?? [];
  const totalBytes = rows.reduce((sum, item) => sum + item.retention.retainedMediaBytes, 0);
  const retainedCount = rows.filter((item) => Boolean(item.retention.retainedMediaPath)).length;
  const legalHoldCount = rows.filter((item) => item.retention.policy === "LEGAL_HOLD").length;

  async function handleQuickPurge(item: VaultCaseSummary) {
    if (!RELATIONAL_WORKFLOW_WRITES_AVAILABLE) {
      toast.error(WORKFLOW_PERSISTENCE_BLOCKED_MESSAGE);
      return;
    }
    if (!canDelete) {
      toast.error("Only Admin or Lead Investigator roles can purge retained media.");
      return;
    }
    try {
      await authorizeCasePermissionServerFn({
        data: { caseId: item.caseId, permission: "media:delete", purpose: "mutate" },
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not purge retained media.");
    }
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="font-mono text-[10px] uppercase text-primary">Governance / Storage & Retention</p>
          <h1 className="mt-2 text-3xl font-semibold">Media Retention Snapshot</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
            Review legacy retention metadata. Storage writes are disabled until relational, role-enforcing Cloud persistence is available; expiry is not scheduled.
          </p>
        </div>
        <Button asChild variant="outline">
          <Link to="/cases">
            Open case files <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </Button>
      </div>

      <p className="rounded-md border border-chart-2/35 bg-chart-2/10 p-4 text-sm leading-6" role="status">
        {WORKFLOW_PERSISTENCE_BLOCKED_MESSAGE}
      </p>

      {/* Storage Quota & Summary */}
      <section className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-border bg-card p-5">
          <p className="font-mono text-[10px] uppercase text-muted-foreground">Referenced Media Size (unverified)</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums">
            {(totalBytes / (1024 * 1024)).toFixed(2)} MB
          </p>
          <p className="mt-3 text-xs text-muted-foreground">
            Sum of legacy manifest sizes; not a measurement of actual bucket usage.
          </p>
        </div>

        <div className="rounded-xl border border-border bg-card p-5">
          <p className="font-mono text-[10px] uppercase text-muted-foreground">Legacy Media References</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums">{retainedCount}</p>
          <p className="mt-3 text-xs text-muted-foreground">
            Counts come from owner-editable Storage metadata and are not independently verified.
          </p>
        </div>

        <div className="rounded-xl border border-border bg-card p-5">
          <p className="font-mono text-[10px] uppercase text-muted-foreground">Legacy Legal Hold Labels</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums">{legalHoldCount}</p>
          <p className="mt-3 text-xs text-muted-foreground">
            Legacy expiry deadlines are informational only; no scheduled deletion is active.
          </p>
        </div>
      </section>

      {/* Inventory Table */}
      <section className="rounded-xl border border-border bg-card">
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
          <div className="flex items-center gap-2">
            <HardDrive className="size-4 text-primary" aria-hidden="true" />
            <h2 className="text-base font-semibold">Case Retention Inventory</h2>
          </div>
          <span className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase text-chart-1">
            <Lock className="size-3" aria-hidden="true" /> Owner scope configured; Cloud unverified
          </span>
        </div>

        {inventoryQuery.isLoading ? (
          <div className="space-y-3 p-6">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : rows.length > 0 ? (
          <div className="divide-y divide-border">
            {rows.map((item) => (
              <div
                key={item.caseId}
                className="flex flex-col justify-between gap-4 px-6 py-4 sm:flex-row sm:items-center"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[10px] text-muted-foreground">
                      {formatCaseReference(item.caseId)}
                    </span>
                    <Link
                      to="/cases/$caseId"
                      params={{ caseId: item.caseId }}
                      className="truncate text-sm font-medium hover:text-primary hover:underline"
                    >
                      {item.caseTitle}
                    </Link>
                    <CaseStatusBadge status={item.caseStatus} />
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Policy: <span className="text-foreground">{retentionPolicyLabel(item.retention.policy)}</span>
                    {item.retention.expiresAt &&
                      ` · Expires ${formatTimestamp(item.retention.expiresAt, {
                        language: ext.preferences.language,
                        timezone: ext.preferences.timezone,
                        includeTime: false,
                      })}`}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  {item.retention.retainedMediaPath ? (
                    <>
                      <Badge variant="outline" className="border-chart-1/35 bg-chart-1/10 font-mono text-[10px] text-chart-1">
                        {(item.retention.retainedMediaBytes / 1024).toFixed(1)} KB · legacy status
                      </Badge>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={!canDelete || !RELATIONAL_WORKFLOW_WRITES_AVAILABLE}
                        onClick={() => void handleQuickPurge(item)}
                      >
                        <Trash2 className="size-3.5 text-destructive" aria-hidden="true" />
                        Purge
                      </Button>
                    </>
                  ) : (
                    <Badge variant="outline" className="font-mono text-[10px] text-muted-foreground">
                      No reference in snapshot
                    </Badge>
                  )}
                  <Button asChild variant="outline" size="sm">
                    <Link to="/cases/$caseId" params={{ caseId: item.caseId }}>
                      Manage
                    </Link>
                  </Button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="flex flex-col items-center px-6 py-14 text-center">
            <ShieldCheck className="size-8 text-primary" aria-hidden="true" />
            <h3 className="mt-3 text-base font-semibold">No case records in vault</h3>
            <p className="mt-1 max-w-sm text-xs text-muted-foreground">
              Create a case file to configure retention policies and manage evidence storage.
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
