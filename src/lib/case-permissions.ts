import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { SlidingWindowRateLimiter } from "@/lib/security";
import { requireClaimPermission } from "@/lib/authorization";
import { rejectUnbackedWorkflowWrite } from "@/lib/workflow-persistence";

const serverRateLimiter = new SlidingWindowRateLimiter();
const CasePermissionSchema = z.object({
  caseId: z.string().uuid(),
  permission: z.enum([
    "analysis:run",
    "review:flag",
    "review:decide",
    "retention:manage",
    "media:retain",
    "media:delete",
    "report:export",
    "audit:view",
  ]),
  purpose: z.enum(["authorize", "mutate"]).default("authorize"),
});

export const authorizeCasePermissionServerFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => CasePermissionSchema.parse(data))
  .handler(async ({ data, context }) => {
    const role = requireClaimPermission(context.claims, data.permission);
    const rate = serverRateLimiter.check(`permission:${context.userId}`, 60, 60_000);
    if (!rate.allowed) {
      throw new Error(`Rate limit exceeded. Retry in ${Math.ceil(rate.retryAfterMs / 1000)}s.`);
    }

    const { data: caseRow, error } = await context.supabase
      .from("cases")
      .select("id")
      .eq("id", data.caseId)
      .eq("owner_id", context.userId)
      .maybeSingle();

    if (error) throw new Error("Unable to verify case access.");
    if (!caseRow) throw new Error("Case not found or access denied.");

    if (data.purpose === "mutate") {
      return rejectUnbackedWorkflowWrite();
    }

    return { authorized: true, role, caseId: caseRow.id };
  });
