import { useEffect, useState, type FormEvent } from "react";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Files, LoaderCircle, Plus, Search } from "lucide-react";
import { toast } from "sonner";

import { CaseStatusBadge } from "@/components/CaseStatusBadge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { createCase, caseListQueryOptions, caseStatusLabel, formatCaseReference, CASE_STATUSES, type CaseStatusFilter } from "@/lib/meetshield-data";

export const Route = createFileRoute("/_authenticated/cases")({
  head: () => ({
    meta: [
      { title: "Case files | MeetShield" },
      { name: "description", content: "Search and manage private MeetShield investigation records." },
      { property: "og:title", content: "Case files | MeetShield" },
      { property: "og:description", content: "Search and manage private MeetShield investigation records." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(caseListQueryOptions(context.currentUser.id, { page: 0, search: "", status: "ALL" })),
  component: CasesPage,
});

const filters: { value: CaseStatusFilter; label: string }[] = [
  { value: "ALL", label: "All cases" },
  ...CASE_STATUSES.map((status) => ({ value: status, label: caseStatusLabel(status) })),
];

function CasesPage() {
  const { currentUser } = Route.useRouteContext();
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<CaseStatusFilter>("ALL");
  const [page, setPage] = useState(0);
  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { data } = useSuspenseQuery(caseListQueryOptions(currentUser.id, { page, search, status }));

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(0);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  async function handleCreateCase(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError("");
    const formData = new FormData(event.currentTarget);
    const title = String(formData.get("title") ?? "").trim();
    const sourceContext = String(formData.get("source_context") ?? "").trim();
    if (!title) {
      setFormError("Enter a case title to continue.");
      return;
    }

    setSaving(true);
    try {
      const created = await createCase({ title, sourceContext });
      await queryClient.invalidateQueries({ queryKey: ["meetshield"] });
      setCreateOpen(false);
      toast.success("Case file created.");
      await navigate({ to: "/cases/$caseId", params: { caseId: created.id } });
    } catch {
      setFormError("The case could not be saved. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  const totalPages = Math.max(1, Math.ceil(data.count / data.pageSize));
  const firstItem = data.count === 0 ? 0 : page * data.pageSize + 1;
  const lastItem = Math.min((page + 1) * data.pageSize, data.count);

  return (
    <div className="space-y-7">
      <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
        <div>
          <p className="font-mono text-[10px] uppercase text-primary">Operations / Case files</p>
          <h1 className="mt-2 text-3xl font-semibold">Case files</h1>
          <p className="mt-2 text-sm text-muted-foreground">{data.count.toLocaleString()} records in your workspace</p>
        </div>
        <Button className="w-full sm:w-auto" onClick={() => { setFormError(""); setCreateOpen(true); }}>
          <Plus aria-hidden="true" /> New case
        </Button>
      </div>

      <section aria-label="Case search and filters" className="space-y-4 border-b border-border pb-5">
        <div className="relative max-w-lg">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input
            className="h-10 pl-10"
            type="search"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="Search case titles"
            aria-label="Search case titles"
          />
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by case status">
          {filters.map((filter) => (
            <Button
              key={filter.value}
              type="button"
              size="sm"
              variant={filter.value === status ? "secondary" : "ghost"}
              aria-pressed={filter.value === status}
              onClick={() => { setStatus(filter.value); setPage(0); }}
            >
              {filter.label}
            </Button>
          ))}
        </div>
      </section>

      <section aria-label="Case results">
        {data.rows.length > 0 ? (
          <div className="divide-y divide-border">
            {data.rows.map((caseFile) => (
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
                  <p className="mt-1 line-clamp-2 text-xs leading-5 text-muted-foreground">{caseFile.source_context || "No case summary added"}</p>
                </div>
                <CaseStatusBadge status={caseFile.status} />
                <time className="font-mono text-[10px] uppercase text-muted-foreground" dateTime={caseFile.updated_at}>
                  Updated {new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" }).format(new Date(caseFile.updated_at))}
                </time>
              </Link>
            ))}
          </div>
        ) : (
          <div className="flex flex-col items-center py-16 text-center">
            <div className="flex size-12 items-center justify-center rounded-md border border-border bg-card text-primary">
              <Files className="size-5" aria-hidden="true" />
            </div>
            <h2 className="mt-4 text-base font-semibold">{data.count === 0 && !search && status === "ALL" ? "No case files yet" : "No matching cases"}</h2>
            <p className="mt-1 max-w-sm text-sm text-muted-foreground">{data.count === 0 && !search && status === "ALL" ? "Create a case file to begin organizing an investigation." : "Try another title or status filter."}</p>
            {data.count === 0 && !search && status === "ALL" && (
              <Button className="mt-5" onClick={() => { setFormError(""); setCreateOpen(true); }}><Plus aria-hidden="true" /> New case</Button>
            )}
          </div>
        )}
      </section>

      {data.count > data.pageSize && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
          <p className="font-mono text-xs text-muted-foreground">Showing {firstItem}–{lastItem} of {data.count}</p>
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" size="sm" disabled={page === 0} onClick={() => setPage((value) => Math.max(0, value - 1))}>Previous</Button>
            <span className="min-w-16 text-center font-mono text-xs text-muted-foreground">{page + 1} / {totalPages}</span>
            <Button type="button" variant="outline" size="sm" disabled={page + 1 >= totalPages} onClick={() => setPage((value) => Math.min(totalPages - 1, value + 1))}>Next</Button>
          </div>
        </div>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-[560px]">
          <DialogHeader>
            <p className="font-mono text-[10px] uppercase text-primary">New record</p>
            <DialogTitle>Create a case file</DialogTitle>
            <DialogDescription>Start with a clear title and a short incident summary.</DialogDescription>
          </DialogHeader>
          <form key={String(createOpen)} className="space-y-4" onSubmit={(event) => void handleCreateCase(event)}>
            <div className="space-y-2">
              <Label htmlFor="case-title">Case title</Label>
              <Input id="case-title" name="title" maxLength={160} required autoFocus placeholder="e.g. Executive briefing review" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="case-summary">Incident summary <span className="font-normal text-muted-foreground">(optional)</span></Label>
              <Textarea id="case-summary" name="source_context" maxLength={4000} rows={4} placeholder="Context relevant to the investigation" />
            </div>
            {formError && <p className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm" role="alert">{formError}</p>}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={saving}>
                {saving && <LoaderCircle className="animate-spin" aria-hidden="true" />}
                Create case
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}