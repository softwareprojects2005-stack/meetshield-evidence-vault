import { useEffect, useRef, useState, type FormEvent } from "react";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Files, LoaderCircle, Plus } from "lucide-react";
import { toast } from "sonner";

import { CaseInventoryPagination, CaseInventoryToolbar } from "@/components/CaseInventoryControls";
import { CaseStatusBadge } from "@/components/CaseStatusBadge";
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
import { Textarea } from "@/components/ui/textarea";
import { createCase, caseListQueryOptions, formatCaseReference } from "@/lib/meetshield-data";
import {
  clampCasePage,
  normalizeCasePage,
  normalizeCaseSearch,
  toCaseListUrlSearch,
  validateCaseListSearch,
} from "@/lib/case-list-state";
import { extractExtendedProfile, formatNumber, formatTimestamp } from "@/lib/preferences";
import { workspaceText, type WorkspaceCopyKey } from "@/lib/workspace-copy";

export const Route = createFileRoute("/_authenticated/cases")({
  head: () => ({
    meta: [
      { title: "Case Files | MeetShield" },
      {
        name: "description",
        content: "Search and manage private MeetShield investigation records.",
      },
      { property: "og:title", content: "Case files | MeetShield" },
      {
        property: "og:description",
        content: "Search and manage private MeetShield investigation records.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  validateSearch: (search: Record<string, unknown>) => validateCaseListSearch(search),
  loaderDeps: ({ search }) => search,
  loader: ({ context, deps }) =>
    context.queryClient.ensureQueryData(
      caseListQueryOptions(context.currentUser.id, {
        page: normalizeCasePage(deps.page),
        search: deps.q ?? "",
        status: deps.status ?? "ALL",
      }),
    ),
  component: CasesPage,
});

function CasesPage() {
  const { currentUser } = Route.useRouteContext();
  const routeSearch = Route.useSearch();
  const navigate = useNavigate();
  const [searchInput, setSearchInput] = useState(routeSearch.q ?? "");
  const search = routeSearch.q ?? "";
  const status = routeSearch.status ?? "ALL";
  const page = normalizeCasePage(routeSearch.page);
  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const createTriggerRef = useRef<HTMLButtonElement | null>(null);
  const queryClient = useQueryClient();
  const { data } = useSuspenseQuery(caseListQueryOptions(currentUser.id, { page, search, status }));
  const ext = extractExtendedProfile(currentUser);
  const language = ext.preferences.language;
  const text = (key: WorkspaceCopyKey, values?: Record<string, string | number>) =>
    workspaceText(language, key, values);
  const safePage = clampCasePage(page, data.count, data.pageSize);

  useEffect(() => {
    document.title = `${workspaceText(language, "Case Files page title")} | MeetShield`;
  }, [language]);

  useEffect(() => {
    if (safePage !== page) {
      void navigate({
        to: "/cases",
        replace: true,
        search: toCaseListUrlSearch({ q: search, status, page: safePage }),
      });
    }
  }, [navigate, page, safePage, search, status]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const nextSearch = normalizeCaseSearch(searchInput);
      if (nextSearch !== search) {
        void navigate({
          to: "/cases",
          replace: true,
          search: toCaseListUrlSearch({ q: nextSearch, status, page: 0 }),
        });
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [navigate, search, searchInput, status]);

  async function handleCreateCase(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError("");
    const formData = new FormData(event.currentTarget);
    const title = String(formData.get("title") ?? "").trim();
    const sourceContext = String(formData.get("source_context") ?? "").trim();
    if (!title) {
      setFormError(text("Enter a case title to continue."));
      return;
    }

    setSaving(true);
    try {
      const created = await createCase({ title, sourceContext });
      await queryClient.invalidateQueries({ queryKey: ["meetshield"] });
      setCreateOpen(false);
      toast.success(text("Case file created."));
      await navigate({ to: "/cases/$caseId", params: { caseId: created.id } });
    } catch {
      setFormError(text("The case could not be saved. Please try again."));
    } finally {
      setSaving(false);
    }
  }

  function openCreateDialog(trigger: HTMLButtonElement) {
    createTriggerRef.current = trigger;
    setFormError("");
    setCreateOpen(true);
  }

  return (
    <div className="space-y-7">
      <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
        <div>
          <p className="font-mono text-[10px] uppercase text-primary">
            {text("Operations / Case files")}
          </p>
          <h1 className="mt-2 text-3xl font-semibold">{text("Case files")}</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {text("{count} records in your workspace", {
              count: formatNumber(data.count, language),
            })}
          </p>
        </div>
        <Button
          className="w-full sm:w-auto"
          onClick={(event) => openCreateDialog(event.currentTarget)}
        >
          <Plus aria-hidden="true" /> {text("New case")}
        </Button>
      </div>

      <CaseInventoryToolbar
        searchInput={searchInput}
        onSearchInputChange={setSearchInput}
        search={search}
        status={status}
        language={language}
        totalCount={data.count}
        onStatusChange={(nextStatus) => {
          void navigate({
            to: "/cases",
            replace: true,
            search: toCaseListUrlSearch({ q: search, status: nextStatus, page: 0 }),
          });
        }}
        onClearFilters={() => {
          setSearchInput("");
          void navigate({
            to: "/cases",
            replace: true,
            search: toCaseListUrlSearch({ q: "", status: "ALL", page: 0 }),
          });
        }}
      />

      <section aria-label={text("Case results")}>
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
                    <span className="font-mono text-[10px] text-muted-foreground">
                      {formatCaseReference(caseFile.id)}
                    </span>
                    <span className="truncate text-sm font-medium">{caseFile.title}</span>
                  </div>
                  <p className="mt-1 line-clamp-2 text-xs leading-5 text-muted-foreground">
                    {caseFile.source_context || text("No case summary added")}
                  </p>
                </div>
                <CaseStatusBadge status={caseFile.status} language={language} />
                <time
                  className="font-mono text-[10px] uppercase text-muted-foreground"
                  dateTime={caseFile.updated_at}
                >
                  {text("Updated {date}", {
                    date: formatTimestamp(caseFile.updated_at, {
                      language,
                      timezone: ext.preferences.timezone,
                      includeTime: false,
                    }),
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
            <h2 className="mt-4 text-base font-semibold">
              {data.count === 0 && !search && status === "ALL"
                ? text("No case files yet")
                : text("No matching cases")}
            </h2>
            <p className="mt-1 max-w-sm text-sm text-muted-foreground">
              {data.count === 0 && !search && status === "ALL"
                ? text("Create a case file to begin organizing an investigation.")
                : text("Try another title or status filter.")}
            </p>
            {data.count === 0 && !search && status === "ALL" && (
              <Button className="mt-5" onClick={(event) => openCreateDialog(event.currentTarget)}>
                <Plus aria-hidden="true" /> {text("New case")}
              </Button>
            )}
          </div>
        )}
      </section>

      <CaseInventoryPagination
        page={safePage}
        pageSize={data.pageSize}
        totalCount={data.count}
        language={language}
        onPageChange={(nextPage) => {
          void navigate({
            to: "/cases",
            replace: true,
            search: toCaseListUrlSearch({ q: search, status, page: nextPage }),
          });
        }}
      />

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent
          className="sm:max-w-[560px]"
          onCloseAutoFocus={(event) => {
            if (createTriggerRef.current?.isConnected) {
              event.preventDefault();
              createTriggerRef.current.focus();
            }
          }}
        >
          <DialogHeader>
            <p className="font-mono text-[10px] uppercase text-primary">{text("New record")}</p>
            <DialogTitle>{text("Create a case file")}</DialogTitle>
            <DialogDescription>
              {text("Start with a clear title and a short incident summary.")}
            </DialogDescription>
          </DialogHeader>
          <form
            key={String(createOpen)}
            className="space-y-4"
            onSubmit={(event) => void handleCreateCase(event)}
          >
            <div className="space-y-2">
              <Label htmlFor="case-title">{text("Case title")}</Label>
              <Input
                id="case-title"
                name="title"
                maxLength={160}
                required
                autoFocus
                placeholder={text("e.g. Executive briefing review")}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="case-summary">
                {text("Incident summary")}{" "}
                <span className="font-normal text-muted-foreground">({text("optional")})</span>
              </Label>
              <Textarea
                id="case-summary"
                name="source_context"
                maxLength={4000}
                rows={4}
                placeholder={text("Context relevant to the investigation")}
              />
            </div>
            {formError && (
              <p
                className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm"
                role="alert"
              >
                {formError}
              </p>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                {text("Cancel")}
              </Button>
              <Button type="submit" disabled={saving}>
                {saving && <LoaderCircle className="animate-spin" aria-hidden="true" />}
                {text("Create case")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
