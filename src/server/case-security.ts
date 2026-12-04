import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { SlidingWindowRateLimiter } from "@/lib/security";

const serverRateLimiter = new SlidingWindowRateLimiter();

const AuditCheckSchema = z.object({
  caseId: z.string().uuid(),
});

/**
 * Authenticated, rate-limited server function that verifies case ownership
 * and returns authoritative case + audit counts directly from Supabase.
 */
export const verifyCaseIntegrityServerFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => AuditCheckSchema.parse(data))
  .handler(async ({ data, context }) => {
    const rate = serverRateLimiter.check(`verify:${context.userId}`, 30, 60_000);
    if (!rate.allowed) {
      throw new Error(`Rate limit exceeded. Retry in ${Math.ceil(rate.retryAfterMs / 1000)}s.`);
    }

    const { data: caseRow, error: caseError } = await context.supabase
      .from("cases")
      .select("id, owner_id, status, updated_at")
      .eq("id", data.caseId)
      .eq("owner_id", context.userId)
      .maybeSingle();

    if (caseError) {
      throw new Error("Unable to verify case integrity.");
    }
    if (!caseRow) {
      throw new Error("Case not found or access denied.");
    }

    const { count, error: countError } = await context.supabase
      .from("case_audit_events")
      .select("id", { count: "exact", head: true })
      .eq("case_id", data.caseId);

    if (countError) {
      throw new Error("Unable to verify audit log count.");
    }

    return {
      verified: true,
      caseId: caseRow.id,
      status: caseRow.status,
      auditEventCount: count ?? 0,
      checkedAt: new Date().toISOString(),
    };
  });
