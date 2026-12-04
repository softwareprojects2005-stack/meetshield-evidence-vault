import { describe, expect, it } from "vitest";

import { getRoleMeta, hasPermission, normalizeUserRole, USER_ROLES } from "@/lib/rbac";
import {
  CaseInputSchema,
  ReviewDecisionInputSchema,
  SlidingWindowRateLimiter,
  inspectFileBeforeUse,
  sanitizeStorageFilename,
} from "@/lib/security";

describe("RBAC permissions", () => {
  it("normalizes unknown roles to LEAD_INVESTIGATOR", () => {
    expect(normalizeUserRole("UNKNOWN_ROLE")).toBe("LEAD_INVESTIGATOR");
    expect(normalizeUserRole("ANALYST")).toBe("ANALYST");
    expect(USER_ROLES).toContain("ADMIN");
  });

  it("enforces role-specific review and purge permissions", () => {
    expect(hasPermission("ADMIN", "media:delete")).toBe(true);
    expect(hasPermission("LEAD_INVESTIGATOR", "review:decide")).toBe(true);
    expect(hasPermission("REVIEWER", "review:decide")).toBe(true);
    expect(hasPermission("REVIEWER", "media:delete")).toBe(false);
    expect(hasPermission("ANALYST", "review:flag")).toBe(true);
    expect(hasPermission("ANALYST", "review:decide")).toBe(false);
    expect(getRoleMeta("ANALYST").label).toBe("Analyst");
  });
});

describe("Validation, rate limiting, and virus-scan inspection", () => {
  it("validates case inputs and review decision rationale rules", () => {
    expect(CaseInputSchema.safeParse({ title: "  Wire audit ", sourceContext: "Summary" }).success).toBe(true);
    expect(CaseInputSchema.safeParse({ title: "   ", sourceContext: "" }).success).toBe(false);

    expect(
      ReviewDecisionInputSchema.safeParse({
        decision: "APPROVE",
        comment: "",
        reasonCode: "FORENSIC_SIGNAL_ALIGNMENT",
      }).success,
    ).toBe(true);

    expect(
      ReviewDecisionInputSchema.safeParse({
        decision: "REJECT",
        comment: "no",
        reasonCode: "AV_SYNC_DESYNC_DETECTED",
      }).success,
    ).toBe(false);
  });

  it("enforces sliding-window rate limits", () => {
    const limiter = new SlidingWindowRateLimiter();
    expect(limiter.check("op", 2, 10_000).allowed).toBe(true);
    expect(limiter.check("op", 2, 10_000).allowed).toBe(true);
    const blocked = limiter.check("op", 2, 10_000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterMs).toBeGreaterThan(0);
  });

  it("quarantines executable signatures and accepts valid WebM/PNG magic bytes", async () => {
    const peBytes = new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00]);
    const malwareFile = new File([peBytes], "evil.mp4", { type: "video/mp4" });
    const quarantined = await inspectFileBeforeUse(malwareFile, "media");
    expect(quarantined.status).toBe("QUARANTINED");

    const webmBytes = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81]);
    const validMedia = new File([webmBytes], "meeting.webm", { type: "video/webm" });
    const cleanMedia = await inspectFileBeforeUse(validMedia, "media");
    expect(cleanMedia.status).toBe("CLEAN");
    expect(cleanMedia.detectedFormat).toBe("WEBM");
    expect(cleanMedia.sha256).toHaveLength(64);

    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const validAvatar = new File([pngBytes], "avatar.png", { type: "image/png" });
    const cleanAvatar = await inspectFileBeforeUse(validAvatar, "avatar");
    expect(cleanAvatar.status).toBe("CLEAN");
    expect(cleanAvatar.detectedFormat).toBe("PNG");
  });

  it("sanitizes storage filenames safely", () => {
    expect(sanitizeStorageFilename("../../bad file (1)?.mp4")).toBe(".._.._bad_file_1_.mp4");
  });
});
