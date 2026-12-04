import { useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, HardDrive, Lock, ShieldCheck, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { CaseStatusBadge } from "@/components/CaseStatusBadge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { caseListQueryOptions, formatCaseReference, profileQueryOptions } from "@/lib/meetshield-data";
import { extractExtendedProfile, formatTimestamp } from "@/lib/preferences";
import { hasPermission } from "@/lib/rbac";
import {
  loadWorkspaceVaultInventory,
  purgeRetainedMediaFromVault,
  retentionPolicyLabel,
  type VaultCaseSummary,
} from "@/lib/vault-storage";

const WORKSPACE_QUOTA_BYTES = 500 * 1024 * 1024; // 500 MB workspace vault allocation

export const Route = createFileRoute("/_authenticated/retention")({
  head: () => ({
    meta: [
      { title: "Retention & storage vault | MeetShield" },
      { name: "description", content: "Manage media retention policies, auto-expiry, and private storage usage." },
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
  const queryClient = useQueryClient();
  const { data: casePage } = useSuspenseQuery(
    caseListQueryOptions(currentUser.id, { page: 0, search: "", status: "ALL" }),
  );
  const { data: profile } = useSuspenseQuery(profileQueryOptions(currentUser.id));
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
  const quotaPct = Math.min(100, Math.round((totalBytes / WORKSPACE_QUOTA_BYTES) * 100));

  async function handleQuickPurge(item: VaultCaseSummary) {
    if (!canDelete) {
      toast.error("Only Admin or Lead Investigator roles can purge retained media.");
      return;
    }
    try {
      await purgeRetainedMediaFromVault({
        userId: currentUser.id,
        caseId: item.caseId,
        currentState: item.retention,
        actorName: profile.display_name,
        actorRole: ext.role,
      });
      await queryClient.invalidateQueries({ queryKey: ["meetshield"] });
      toast.success(`Purged retained media from ${formatCaseReference(item.caseId)}.`);
    } catch {
      toast.error("Could not purge retained media.");
    }
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="font-mono text-[10px] uppercase text-primary">Governance / Storage & Retention</p>
          <h1 className="mt-2 text-3xl font-semibold">Media Retention & Vault Console</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
            Monitor case-owner-scoped evidence storage, auto-expiry schedules, Legal Holds, and virus-scan readiness across your workspace.
          </p>
        </div>
        <Button asChild variant="outline">
          <Link to="/cases">
            Open case files <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </Button>
      </div>

      {/* Storage Quota & Summary */}
      <section className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-border bg-card p-5">
          <p className="font-mono text-[10px] uppercase text-muted-foreground">Private Vault Usage</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums">
            {(totalBytes / (1024 * 1024)).toFixed(2)} MB
          </p>
          <Progress value={quotaPct} className="mt-3" aria-label="Vault storage usage" />
          <p className="mt-2 font-mono text-[10px] text-muted-foreground">
            {quotaPct}% of 500 MB workspace allocation
          </p>
        </div>

        <div className="rounded-xl border border-border bg-card p-5">
          <p className="font-mono text-[10px] uppercase text-muted-foreground">Retained Media Artifacts</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums">{retainedCount}</p>
          <p className="mt-3 text-xs text-muted-foreground">
            Zero-egress default: only explicitly retained files enter cloud storage.
          </p>
        </div>

        <div className="rounded-xl border border-border bg-card p-5">
          <p className="font-mono text-[10px] uppercase text-muted-foreground">Active Legal Holds</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums">{legalHoldCount}</p>
          <p className="mt-3 text-xs text-muted-foreground">
            Auto-expiry is suspended on cases marked under Legal Hold.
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
            <Lock className="size-3" aria-hidden="true" /> RLS Isolated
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
                        {(item.retention.retainedMediaBytes / 1024).toFixed(1)} KB · {item.retention.scanStatus}
                      </Badge>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={!canDelete}
                        onClick={() => void handleQuickPurge(item)}
                      >
                        <Trash2 className="size-3.5 text-destructive" aria-hidden="true" />
                        Purge
                      </Button>
                    </>
                  ) : (
                    <Badge variant="outline" className="font-mono text-[10px] text-muted-foreground">
                      On-device only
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
