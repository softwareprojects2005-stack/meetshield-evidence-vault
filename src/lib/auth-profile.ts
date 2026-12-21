import { queryOptions } from "@tanstack/react-query";
import type { User } from "@supabase/supabase-js";

import { supabase } from "@/integrations/supabase/client";

export const AUTH_USER_QUERY_KEY = ["meetshield", "auth-user"] as const;

export function authUserQueryOptions() {
  return queryOptions({
    queryKey: AUTH_USER_QUERY_KEY,
    staleTime: 60_000,
    gcTime: 5 * 60_000,
    retry: false,
    queryFn: async (): Promise<User> => {
      const { data, error } = await supabase.auth.getSession();
      if (error) {
        throw error;
      }
      if (!data.session?.user) {
        throw new Error("Session is not authenticated.");
      }
      return data.session.user;
    },
  });
}

export async function ensureAuthProfile(user: User): Promise<void> {
  const { data: existing, error: readError } = await supabase
    .from("profiles")
    .select("id")
    .eq("id", user.id)
    .maybeSingle();

  if (readError) throw readError;
  if (existing) return;

  const metadata = user.user_metadata as Record<string, unknown> | null;
  const displayName =
    (typeof metadata?.["display_name"] === "string" && metadata["display_name"].trim()) ||
    (typeof metadata?.["full_name"] === "string" && metadata["full_name"].trim()) ||
    (typeof metadata?.["name"] === "string" && metadata["name"].trim()) ||
    user.email?.split("@")[0] ||
    "MeetShield Investigator";

  const { error: insertError } = await supabase.from("profiles").insert({
    id: user.id,
    display_name: displayName,
  });
  if (insertError) throw insertError;
}
