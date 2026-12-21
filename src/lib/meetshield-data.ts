import { queryOptions } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";
import type { ExtendedProfileMetadata } from "@/lib/preferences";
import { CaseInputSchema, ProfileSettingsSchema, enforceRateLimit } from "@/lib/security";

export const CASE_STATUSES = ["OPEN", "ANALYZING", "PENDING_REVIEW", "CLOSED"] as const;
export type CaseStatus = (typeof CASE_STATUSES)[number];
export type CaseStatusFilter = CaseStatus | "ALL";

const CASE_COLUMNS = "id, owner_id, title, source_context, status, created_at, updated_at";
const PAGE_SIZE = 12;

export type CaseRecord = {
  id: string;
  owner_id: string;
  title: string;
  source_context: string;
  status: CaseStatus;
  created_at: string;
  updated_at: string;
};

export type ProfileRecord = {
  id: string;
  display_name: string;
  avatar_path: string | null;
  created_at: string;
  updated_at: string;
};

export type CaseActivityRecord = {
  id: string;
  case_id: string;
  actor_id: string | null;
  event_type: "case.created" | "case.updated";
  details: Record<string, unknown>;
  created_at: string;
};

export function dashboardQueryOptions(userId: string) {
  return queryOptions({
    queryKey: ["meetshield", "dashboard", userId],
    staleTime: 60_000,
    queryFn: async () => {
      const countCases = async (status?: CaseStatus) => {
        let request = supabase.from("cases").select("id", { count: "exact", head: true });
        if (status) request = request.eq("status", status);
        const { count, error } = await request;
        if (error) throw error;
        return count ?? 0;
      };

      const [total, open, pendingReview, closed, recentResult] = await Promise.all([
        countCases(),
        countCases("OPEN"),
        countCases("PENDING_REVIEW"),
        countCases("CLOSED"),
        supabase
          .from("cases")
          .select(CASE_COLUMNS)
          .order("updated_at", { ascending: false })
          .limit(7),
      ]);

      if (recentResult.error) throw recentResult.error;
      return {
        total,
        open,
        pendingReview,
        closed,
        recentCases: (recentResult.data ?? []) as CaseRecord[],
      };
    },
  });
}

export function caseListQueryOptions(
  userId: string,
  filters: { page: number; search: string; status: CaseStatusFilter },
) {
  return queryOptions({
    queryKey: ["meetshield", "cases", userId, filters],
    staleTime: 60_000,
    placeholderData: (previousData) => previousData,
    queryFn: async () => {
      let request = supabase.from("cases").select(CASE_COLUMNS, { count: "exact" });
      if (filters.status !== "ALL") request = request.eq("status", filters.status);
      const search = filters.search.trim();
      if (search) request = request.ilike("title", `%${search}%`);

      const start = filters.page * PAGE_SIZE;
      const { data, error, count } = await request
        .order("updated_at", { ascending: false })
        .range(start, start + PAGE_SIZE - 1);
      if (error) throw error;
      return { rows: (data ?? []) as CaseRecord[], count: count ?? 0, pageSize: PAGE_SIZE };
    },
  });
}

export function caseDetailQueryOptions(userId: string, caseId: string) {
  return queryOptions({
    queryKey: ["meetshield", "case-detail", userId, caseId],
    staleTime: 60_000,
    queryFn: async () => {
      const { data: record, error } = await supabase
        .from("cases")
        .select(CASE_COLUMNS)
        .eq("id", caseId)
        .maybeSingle();
      if (error) throw error;
      if (!record) return null;

      const { data: activity, error: activityError } = await supabase
        .from("case_audit_events")
        .select("id, case_id, actor_id, event_type, details, created_at")
        .eq("case_id", caseId)
        .order("created_at", { ascending: false })
        .limit(100);
      if (activityError) throw activityError;
      return {
        record: record as CaseRecord,
        activity: (activity ?? []) as unknown as CaseActivityRecord[],
      };
    },
  });
}

export function profileQueryOptions(userId: string) {
  return queryOptions({
    queryKey: ["meetshield", "profile", userId],
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select("id, display_name, avatar_path, created_at, updated_at")
        .eq("id", userId)
        .single();
      if (error) throw error;
      return data as ProfileRecord;
    },
  });
}

export async function createCase(input: { title: string; sourceContext: string }) {
  enforceRateLimit("case:create", 20, 60_000);
  const parsed = CaseInputSchema.parse(input);
  const { data, error } = await supabase
    .from("cases")
    .insert({ title: parsed.title, source_context: parsed.sourceContext })
    .select(CASE_COLUMNS)
    .single();
  if (error) throw error;
  return data as CaseRecord;
}

export async function updateCase(
  caseId: string,
  changes: Partial<Pick<CaseRecord, "title" | "source_context">>,
) {
  enforceRateLimit(`case:update:${caseId}`, 40, 60_000);
  const { data, error } = await supabase
    .from("cases")
    .update(changes)
    .eq("id", caseId)
    .select(CASE_COLUMNS)
    .single();
  if (error) throw error;
  return data as CaseRecord;
}

export async function updateDisplayName(userId: string, displayName: string) {
  enforceRateLimit(`profile:update:${userId}`, 20, 60_000);
  const { data, error } = await supabase
    .from("profiles")
    .update({ display_name: displayName.trim() })
    .eq("id", userId)
    .select("id, display_name, avatar_path, created_at, updated_at")
    .single();
  if (error) throw error;
  return data as ProfileRecord;
}

export async function updateAvatarPath(userId: string, avatarPath: string | null) {
  enforceRateLimit(`profile:avatar:${userId}`, 15, 60_000);
  const { data, error } = await supabase
    .from("profiles")
    .update({ avatar_path: avatarPath })
    .eq("id", userId)
    .select("id, display_name, avatar_path, created_at, updated_at")
    .single();
  if (error) throw error;
  return data as ProfileRecord;
}

export async function saveExtendedProfile(
  userId: string,
  input: { displayName: string } & Omit<ExtendedProfileMetadata, "badgeId" | "role">,
) {
  enforceRateLimit(`profile:save:${userId}`, 20, 60_000);
  const parsed = ProfileSettingsSchema.parse(input);

  const [profileResult, authResult] = await Promise.all([
    supabase
      .from("profiles")
      .update({ display_name: parsed.displayName })
      .eq("id", userId)
      .select("id, display_name, avatar_path, created_at, updated_at")
      .single(),
    supabase.auth.updateUser({
      data: {
        display_name: parsed.displayName,
        jobTitle: parsed.jobTitle,
        department: parsed.department,
        organization: parsed.organization,
        phone: parsed.phone,
        bio: parsed.bio,
        preferences: parsed.preferences,
      },
    }),
  ]);

  if (profileResult.error) throw profileResult.error;
  if (authResult.error) throw authResult.error;
  return {
    profile: profileResult.data as ProfileRecord,
    user: authResult.data.user,
  };
}

export function formatCaseReference(caseId: string) {
  return `MS-${caseId.replaceAll("-", "").slice(0, 8).toUpperCase()}`;
}

export function caseStatusLabel(status: CaseStatus) {
  switch (status) {
    case "OPEN":
      return "Open";
    case "ANALYZING":
      return "Analyzing";
    case "PENDING_REVIEW":
      return "Pending review";
    case "CLOSED":
      return "Closed";
  }
}
