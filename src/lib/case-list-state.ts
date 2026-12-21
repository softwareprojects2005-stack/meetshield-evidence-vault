import { CASE_STATUSES, type CaseStatusFilter } from "@/lib/meetshield-data";

export type CaseListUrlSearch = {
  q: string;
  status: CaseStatusFilter;
  page: number;
};

export type CaseListState = {
  q: string;
  status: CaseStatusFilter;
  page: number;
};

export function normalizeCaseStatus(value: unknown): CaseStatusFilter {
  if (
    typeof value === "string" &&
    CASE_STATUSES.includes(value as (typeof CASE_STATUSES)[number])
  ) {
    return value as CaseStatusFilter;
  }
  return value === "ALL" ? "ALL" : "ALL";
}

export function normalizeCaseSearch(value: unknown): string {
  return typeof value === "string" ? value.trim().slice(0, 160) : "";
}

export function normalizeCasePage(value: unknown): number {
  return normalizeCasePageParameter(value) - 1;
}

function normalizeCasePageParameter(value: unknown): number {
  const parsed =
    typeof value === "string" && /^\d+$/.test(value)
      ? Number.parseInt(value, 10)
      : typeof value === "number" && Number.isSafeInteger(value)
        ? value
        : 1;
  return Math.max(1, Math.min(parsed, 1_000_001));
}

export function validateCaseListSearch(
  search: Record<string, unknown>,
): Partial<CaseListUrlSearch> {
  return {
    q: normalizeCaseSearch(search["q"]),
    status: normalizeCaseStatus(search["status"]),
    page: normalizeCasePageParameter(search["page"]),
  };
}

export function toCaseListUrlSearch(search: CaseListState): {
  q?: string;
  status?: CaseStatusFilter;
  page?: number;
} {
  return {
    ...(search.q ? { q: search.q } : {}),
    ...(search.status !== "ALL" ? { status: search.status } : {}),
    ...(search.page > 0 ? { page: search.page + 1 } : {}),
  };
}

export function clampCasePage(page: number, count: number, pageSize: number): number {
  if (!Number.isFinite(count) || count <= 0 || !Number.isFinite(pageSize) || pageSize <= 0)
    return 0;
  const totalPages = Math.max(1, Math.ceil(count / pageSize));
  return Math.max(0, Math.min(page, totalPages - 1));
}
