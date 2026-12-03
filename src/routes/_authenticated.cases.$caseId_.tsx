import { useState, type FormEvent } from "react";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { ArrowLeft, CalendarDays, Clock3, FileText, History, LoaderCircle, Pencil, ShieldCheck } from "lucide-react";
import { toast } from "sonner";

import { CaseStatusBadge } from "@/components/CaseStatusBadge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { CASE_STATUSES, caseDetailQueryOptions, caseStatusLabel, formatCaseReference, updateCase, type CaseActivityRecord, type CaseStatus } from "@/lib/meetshield-data";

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
    const result = await context.queryClient.ensureQueryData(caseDetailQueryOptions(context.currentUser.id, params.caseId));
    if (!result) throw notFound();
    return result;
  },
  component: CaseDetailPage,
});

function CaseDetailPage() {
  const { currentUser } = Route.useRouteContext();
  const { caseId } = Route.useParams();
  const { data } = useSuspenseQuery(caseDetailQueryOptions(currentUser.id, caseId));
  if (!data) throw notFound();

  const [editOpen, setEditOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const queryClient = useQueryClient();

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
      await queryClient.invalidateQueries({ queryKey: ["meetshield"] });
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
      await queryClient.invalidateQueries({ queryKey: ["meetshield"] });
      toast.success("Case status updated.");
    } catch {
      toast.error("The status could not be updated.");
    }
  }

  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link to="/cases" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" aria-hidden="true" /> Case files
        </Link>
        <span className="font-mono text-xs text-muted-foreground">{formatCaseReference(data.record.id)}</span>
      </div>

      <section className="border-b border-border pb-6">
        <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-start">
          <div className="min-w-0">
            <div className="mb-3 flex flex-wrap items-center gap-3">
              <p className="font-mono text-[10px] uppercase text-primary">Case record</p>
              <CaseStatusBadge status={data.record.status} />
            </div>
            <h1 className="break-words text-3xl font-semibold">{data.record.title}</h1>
            <p className="mt-3 max-w-3xl whitespace-pre-wrap text-sm leading-6 text-muted-foreground">{data.record.source_context || "No incident summary has been added."}</p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => { setError(""); setEditOpen(true); }}>
              <Pencil aria-hidden="true" /> Edit details
            </Button>
          </div>
        </div>
      </section>

      <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_340px]">
        <section aria-labelledby="activity-heading">
          <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
            <div>
              <p className="font-mono text-[10px] uppercase text-muted-foreground">Record history</p>
              <h2 id="activity-heading" className="mt-1 text-lg font-semibold">Case activity</h2>
            </div>
            <div className="w-full sm:w-56">
              <Label className="sr-only" htmlFor="case-status">Case status</Label>
              <Select value={data.record.status} onValueChange={(value) => void handleStatusChange(value)}>
                <SelectTrigger id="case-status" aria-label="Case status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CASE_STATUSES.map((status) => <SelectItem key={status} value={status}>{caseStatusLabel(status)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>

          {data.activity.length > 0 ? (
            <ol className="divide-y divide-border">
              {data.activity.map((event) => <ActivityItem key={event.id} event={event} />)}
            </ol>
          ) : (
            <p className="py-10 text-sm text-muted-foreground">No activity has been recorded.</p>
          )}
        </section>

        <aside className="space-y-6">
          <div className="rounded-md border border-border bg-card p-5">
            <div className="flex items-center gap-2 text-primary">
              <FileText className="size-4" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-foreground">Record details</h2>
            </div>
            <dl className="mt-5 space-y-4">
              <div className="flex items-start gap-3">
                <CalendarDays className="mt-0.5 size-4 text-muted-foreground" aria-hidden="true" />
                <div><dt className="font-mono text-[10px] uppercase text-muted-foreground">Created</dt><dd className="mt-1 text-sm">{formatDate(data.record.created_at)}</dd></div>
              </div>
              <div className="flex items-start gap-3">
                <Clock3 className="mt-0.5 size-4 text-muted-foreground" aria-hidden="true" />
                <div><dt className="font-mono text-[10px] uppercase text-muted-foreground">Last updated</dt><dd className="mt-1 text-sm">{formatDate(data.record.updated_at)}</dd></div>
              </div>
              <div className="flex items-start gap-3">
                <History className="mt-0.5 size-4 text-muted-foreground" aria-hidden="true" />
                <div><dt className="font-mono text-[10px] uppercase text-muted-foreground">Activity entries</dt><dd className="mt-1 text-sm tabular-nums">{data.activity.length}</dd></div>
              </div>
            </dl>
          </div>
          <div className="flex items-start gap-3 border-l-2 border-primary/70 pl-4">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            <p className="text-xs leading-5 text-muted-foreground">This record and its activity history are visible only to the account that created it.</p>
          </div>
        </aside>
      </div>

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
              <Textarea id="edit-case-summary" name="source_context" maxLength={4000} rows={4} defaultValue={data.record.source_context} />
            </div>
            {error && <p className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm" role="alert">{error}</p>}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={saving}>
                {saving && <LoaderCircle className="animate-spin" aria-hidden="true" />}
                Save changes
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ActivityItem({ event }: { event: CaseActivityRecord }) {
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
          <time className="font-mono text-[10px] uppercase text-muted-foreground" dateTime={event.created_at}>{formatDate(event.created_at)}</time>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">{event.actor_id ? "You" : "System"}</p>
      </div>
    </li>
  );
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}