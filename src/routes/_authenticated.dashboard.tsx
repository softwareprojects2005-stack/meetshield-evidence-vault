import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowRight,
  BriefcaseBusiness,
  CheckCircle2,
  Clock3,
  Cpu,
  Files,
  HardDrive,
  Plus,
  ShieldCheck,
} from "lucide-react";

import { CaseStatusBadge } from "@/components/CaseStatusBadge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { dashboardQueryOptions, formatCaseReference, profileQueryOptions } from "@/lib/meetshield-data";
import { extractExtendedProfile, formatTimestamp } from "@/lib/preferences";
import { getRoleMeta } from "@/lib/rbac";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({
    meta: [
      { title: "Investigation overview | MeetShield" },
      { name: "description", content: "Live overview of your MeetShield investigation case files." },
      { property: "og:title", content: "Investigation overview | MeetShield" },
      { property: "og:description", content: "Live overview of your MeetShield investigation case files." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(dashboardQueryOptions(context.currentUser.id)),
  component: DashboardPage,
});

function DashboardPage() {
  const { currentUser } = Route.useRouteContext();
  const { data } = useSuspenseQuery(dashboardQueryOptions(currentUser.id));
  const { data: profile } = useSuspenseQuery(profileQueryOptions(currentUser.id));
  const ext = extractExtendedProfile(currentUser);
  const roleMeta = getRoleMeta(ext.role);

  const metrics = [
    { label: "All case files", value: data.total, icon: Files, tone: "text-primary", note: "In your workspace" },
    { label: "Open cases", value: data.open, icon: BriefcaseBusiness, tone: "text-chart-1", note: "Active investigations" },
    { label: "Pending review", value: data.pendingReview, icon: Clock3, tone: "text-chart-2", note: "Awaiting disposition" },
    { label: "Closed cases", value: data.closed, icon: CheckCircle2, tone: "text-muted-foreground", note: "Recorded outcomes" },
  ];

  return (
    <div className="space-y-8">
      <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-mono text-[10px] uppercase text-primary">Operations / Overview</p>
            <Badge variant="outline" className={roleMeta.badgeClass}>
              {roleMeta.label}
            </Badge>
          </div>
          <h1 className="mt-2 text-3xl font-semibold">Welcome back, {profile.display_name}</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
            Zero-egress browser forensics, private retention governance, and accountable case dispositions.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <Link to="/retention">
              <HardDrive aria-hidden="true" /> Retention vault
            </Link>
          </Button>
          <Button asChild>
            <Link to="/cases">
              <Plus aria-hidden="true" /> New case
            </Link>
          </Button>
        </div>
      </div>

      <section aria-label="Case totals" className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {metrics.map((metric) => {
          const Icon = metric.icon;
          return (
            <div key={metric.label} className="rounded-md border border-border bg-card p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-sm text-muted-foreground">{metric.label}</p>
                  <p className="mt-4 font-mono text-3xl font-medium tabular-nums">{metric.value.toLocaleString()}</p>
                </div>
                <Icon className={`size-5 ${metric.tone}`} aria-hidden="true" />
              </div>
              <p className="mt-4 border-t border-border pt-3 font-mono text-[10px] uppercase text-muted-foreground">
                {metric.note}
              </p>
            </div>
          );
        })}
      </section>

      <section aria-labelledby="recent-cases-heading">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border pb-4">
          <div>
            <p className="font-mono text-[10px] uppercase text-muted-foreground">Case activity</p>
            <h2 id="recent-cases-heading" className="mt-1 text-lg font-semibold">
              Recently updated
            </h2>
          </div>
          <Button asChild variant="ghost" size="sm">
            <Link to="/cases">
              All case files <ArrowRight aria-hidden="true" />
            </Link>
          </Button>
        </div>

        {data.recentCases.length > 0 ? (
          <div className="divide-y divide-border">
            {data.recentCases.map((caseFile) => (
              <Link
                key={caseFile.id}
                to="/cases/$caseId"
                params={{ caseId: caseFile.id }}
                className="grid gap-3 py-4 transition-colors hover:bg-accent/30 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center sm:px-3"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="font-mono text-[10px] text-muted-foreground">{formatCaseReference(caseFile.id)}</span>
                    <span className="truncate text-sm font-medium">{caseFile.title}</span>
                  </div>
                  <p className="mt-1 line-clamp-1 text-xs text-muted-foreground">
                    {caseFile.source_context || "No case summary added"}
                  </p>
                </div>
                <CaseStatusBadge status={caseFile.status} />
                <time className="font-mono text-[10px] uppercase text-muted-foreground" dateTime={caseFile.updated_at}>
                  {formatTimestamp(caseFile.updated_at, {
                    language: ext.preferences.language,
                    timezone: ext.preferences.timezone,
                    includeTime: false,
                  })}
                </time>
              </Link>
            ))}
          </div>
        ) : (
          <div className="flex flex-col items-center py-16 text-center">
            <div className="flex size-12 items-center justify-center rounded-md border border-border bg-card text-primary">
              <Files className="size-5" aria-hidden="true" />
            </div>
            <h3 className="mt-4 text-base font-semibold">No case files yet</h3>
            <p className="mt-1 max-w-sm text-sm text-muted-foreground">
              Create your first case file to launch browser-native forensic scans and export PDF evidence reports.
            </p>
            <Button asChild variant="outline" className="mt-5">
              <Link to="/cases">
                <Plus aria-hidden="true" /> Create a case
              </Link>
            </Button>
          </div>
        )}
      </section>

      <section className="grid gap-4 border-t border-border pt-6 sm:grid-cols-3">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md bg-chart-1/10 text-chart-1">
            <Cpu className="size-4" aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-sm font-medium">Browser-native forensics</h2>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              Quality gate, AV-sync, and rPPG analysis execute locally inside your browser session.
            </p>
          </div>
        </div>
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
            <ShieldCheck className="size-4" aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-sm font-medium">Private case custody</h2>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              Only your authenticated account can access case records, retained blobs, and audit logs.
            </p>
          </div>
        </div>
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md bg-chart-3/10 text-chart-3">
            <Clock3 className="size-4" aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-sm font-medium">Human judgment central</h2>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              Approve, Reject, Flag, and Escalate dispositions remain accountable to verified reviewers.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
