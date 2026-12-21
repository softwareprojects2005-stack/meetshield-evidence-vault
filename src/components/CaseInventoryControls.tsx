import { Search } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CASE_STATUSES, type CaseStatusFilter } from "@/lib/meetshield-data";
import { formatNumber, type SupportedLanguage } from "@/lib/preferences";
import {
  getLocalizedCaseStatusLabel,
  workspaceText,
  type WorkspaceCopyKey,
} from "@/lib/workspace-copy";

const STATUS_FILTERS: CaseStatusFilter[] = ["ALL", ...CASE_STATUSES];

/**
 * Shared accessible search bar, status filter group, and live count
 * announcement used across case and retention inventory pages.
 */
export function CaseInventoryToolbar({
  searchInput,
  onSearchInputChange,
  search,
  status,
  onStatusChange,
  onClearFilters,
  totalCount,
  language,
  sectionLabel = "Case search and filters",
}: {
  searchInput: string;
  onSearchInputChange: (value: string) => void;
  search: string;
  status: CaseStatusFilter;
  onStatusChange: (nextStatus: CaseStatusFilter) => void;
  onClearFilters: () => void;
  totalCount: number;
  language: SupportedLanguage;
  sectionLabel?: WorkspaceCopyKey | undefined;
}) {
  return (
    <section
      aria-label={workspaceText(language, sectionLabel)}
      className="space-y-4 border-b border-border pb-5"
    >
      <div className="relative max-w-lg">
        <Search
          className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          className="h-10 pl-10"
          type="search"
          value={searchInput}
          onChange={(event) => onSearchInputChange(event.target.value)}
          placeholder={workspaceText(language, "Search case titles")}
          aria-label={workspaceText(language, "Search case titles")}
        />
      </div>
      <div
        className="flex flex-wrap gap-1.5"
        role="group"
        aria-label={workspaceText(language, "Filter by case status")}
      >
        {STATUS_FILTERS.map((filter) => (
          <Button
            key={filter}
            type="button"
            size="sm"
            variant={filter === status ? "secondary" : "ghost"}
            aria-pressed={filter === status}
            onClick={() => onStatusChange(filter)}
          >
            {getLocalizedCaseStatusLabel(filter, language)}
          </Button>
        ))}
        {(search || status !== "ALL") && (
          <Button type="button" size="sm" variant="ghost" onClick={onClearFilters}>
            {workspaceText(language, "Clear filters")}
          </Button>
        )}
      </div>
      <p className="sr-only" role="status" aria-live="polite">
        {totalCount === 1
          ? workspaceText(language, "1 case found")
          : workspaceText(language, "{count} cases found", {
              count: formatNumber(totalCount, language),
            })}
      </p>
    </section>
  );
}

/**
 * Shared Previous/Next inventory pagination footer matching URL-clamped page state.
 */
export function CaseInventoryPagination({
  page,
  pageSize,
  totalCount,
  language,
  onPageChange,
}: {
  page: number;
  pageSize: number;
  totalCount: number;
  language: SupportedLanguage;
  onPageChange: (nextPage: number) => void;
}) {
  if (totalCount <= pageSize) return null;

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const safePage = Math.max(0, Math.min(page, totalPages - 1));
  const firstItem = safePage * pageSize + 1;
  const lastItem = Math.min((safePage + 1) * pageSize, totalCount);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
      <p className="font-mono text-xs text-muted-foreground">
        {workspaceText(language, "Showing {first}–{last} of {total}", {
          first: formatNumber(firstItem, language),
          last: formatNumber(lastItem, language),
          total: formatNumber(totalCount, language),
        })}
      </p>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={safePage === 0}
          onClick={() => onPageChange(Math.max(0, safePage - 1))}
        >
          {workspaceText(language, "Previous")}
        </Button>
        <span className="min-w-16 text-center font-mono text-xs text-muted-foreground">
          {formatNumber(safePage + 1, language)} / {formatNumber(totalPages, language)}
        </span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={safePage + 1 >= totalPages}
          onClick={() => onPageChange(Math.min(totalPages - 1, safePage + 1))}
        >
          {workspaceText(language, "Next")}
        </Button>
      </div>
    </div>
  );
}
