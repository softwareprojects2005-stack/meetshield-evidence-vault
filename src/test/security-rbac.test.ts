import { describe, expect, it, vi } from "vitest";

import { getRoleMeta, hasPermission, normalizeUserRole, USER_ROLES } from "@/lib/rbac";
import { roleFromAppMetadata } from "@/lib/preferences";
import { requireClaimPermission, roleFromVerifiedClaims } from "@/lib/authorization";
import { authErrorMessage } from "@/lib/auth-errors";
import {
  CaseInputSchema,
  MAX_MEDIA_BYTES,
  ProfileSettingsSchema,
  ReviewDecisionInputSchema,
  SlidingWindowRateLimiter,
  computeFileSha256,
  inspectFileBeforeUse,
  sanitizeStorageFilename,
  validateFileBeforeUse,
} from "@/lib/security";

describe("Authentication error mapping", () => {
  it("shows actionable email and provider failures", () => {
    expect(
      authErrorMessage(
        { code: "invalid_credentials", message: "Invalid login credentials" },
        "Could not sign in.",
      ),
    ).toBe("The email or password is incorrect.");
    expect(
      authErrorMessage(
        { code: "email_not_allowed", message: "Email address is not allowed" },
        "Could not create account.",
      ),
    ).toContain("valid email address");
  });
});

describe("RBAC permissions", () => {
  it("defaults unknown roles to the least-privileged Analyst role", () => {
    expect(normalizeUserRole("UNKNOWN_ROLE")).toBe("ANALYST");
    expect(normalizeUserRole("ANALYST")).toBe("ANALYST");
    expect(USER_ROLES).toContain("ADMIN");
  });

  it("uses only valid trusted app metadata for role authorization", () => {
    expect(roleFromAppMetadata({ role: "ADMIN" })).toBe("ADMIN");
    expect(roleFromAppMetadata({ role: "UNKNOWN_ROLE" })).toBe("ANALYST");
    expect(roleFromVerifiedClaims({ user_metadata: { role: "ADMIN" } })).toBeNull();
    expect(roleFromVerifiedClaims({ app_metadata: {} })).toBeNull();
    expect(roleFromVerifiedClaims({ app_metadata: { role: "UNKNOWN_ROLE" } })).toBeNull();
    expect(roleFromVerifiedClaims({ app_metadata: { role: ["ADMIN"] } })).toBeNull();
    expect(() =>
      requireClaimPermission({ user_metadata: { role: "ADMIN" } }, "media:delete"),
    ).toThrow(/not authorized/i);
    expect(() =>
      requireClaimPermission({ app_metadata: { role: "UNKNOWN_ROLE" } }, "media:delete"),
    ).toThrow(/not authorized/i);
    expect(() => requireClaimPermission({ app_metadata: {} }, "analysis:run")).toThrow(
      /not authorized/i,
    );
    expect(requireClaimPermission({ app_metadata: { role: "ADMIN" } }, "media:delete")).toBe(
      "ADMIN",
    );
  });

  it("does not accept a role field in profile settings", () => {
    const parsed = ProfileSettingsSchema.parse({
      displayName: "A. Investigator",
      jobTitle: "",
      department: "",
      organization: "",
      phone: "",
      bio: "",
      role: "ADMIN",
      preferences: {
        theme: "system",
        language: "en",
        timezone: "UTC",
        notifications: {
          caseStatusChanges: true,
          highRiskAlerts: true,
          retentionExpiryWarnings: true,
          reviewEscalations: true,
        },
      },
    });
    expect(parsed).not.toHaveProperty("role");
  });

  it("rejects languages that are no longer supported in saved preferences", () => {
    const settings = ProfileSettingsSchema.parse({
      displayName: "A. Investigator",
      jobTitle: "",
      department: "",
      organization: "",
      phone: "",
      bio: "",
      preferences: {
        theme: "system",
        language: "en",
        timezone: "UTC",
        notifications: {
          caseStatusChanges: true,
          highRiskAlerts: true,
          retentionExpiryWarnings: true,
          reviewEscalations: true,
        },
      },
    });

    expect(
      ProfileSettingsSchema.safeParse({
        ...settings,
        preferences: { ...settings.preferences, language: "fr" },
      }).success,
    ).toBe(false);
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

describe("Validation, rate limiting, and structural file inspection", () => {
  it("validates case inputs and review decision rationale rules", () => {
    expect(
      CaseInputSchema.safeParse({ title: "  Wire audit ", sourceContext: "Summary" }).success,
    ).toBe(true);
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

    const mismatchedMedia = new File([webmBytes], "mislabelled.mp4", { type: "video/mp4" });
    const rejected = await inspectFileBeforeUse(mismatchedMedia, "media");
    expect(rejected.status).toBe("REJECTED");
  });

  it("rejects oversized media before reading a header or hashing", async () => {
    const oversizedFile = {
      name: "large.mp4",
      size: MAX_MEDIA_BYTES + 1,
      type: "video/mp4",
      slice: vi.fn(),
    } as unknown as File;

    const result = await inspectFileBeforeUse(oversizedFile, "media");

    expect(result.status).toBe("REJECTED");
    expect(result.sha256).toBeNull();
    expect(oversizedFile.slice).not.toHaveBeenCalled();
  });

  it("rejects extension/MIME mismatch before reading content", async () => {
    const webmBytes = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81]);
    const recordedMedia = new File([webmBytes], "recorded.webm", {
      type: "video/webm;codecs=vp8,opus",
    });
    const accepted = await validateFileBeforeUse(recordedMedia, "media");
    expect(accepted.status).toBe("CLEAN");
    expect(accepted.mimeType).toBe("video/webm;codecs=vp8,opus");

    const file = new File([webmBytes], "mislabelled.mp4", { type: "video/webm" });
    const sliceSpy = vi.spyOn(file, "slice");

    const result = await validateFileBeforeUse(file, "media");

    expect(result.status).toBe("REJECTED");
    expect(result.sha256).toBeNull();
    expect(sliceSpy).not.toHaveBeenCalled();
  });

  it("does not compute a hash for a corrupt container signature", async () => {
    const file = new File([new Uint8Array([1, 2, 3, 4])], "corrupt.webm", { type: "video/webm" });

    const result = await inspectFileBeforeUse(file, "media");

    expect(result.status).toBe("REJECTED");
    expect(result.sha256).toBeNull();
  });

  it("cancels a pending SHA-256 operation and clears its temporary input buffer", async () => {
    const deferred: { resolve?: (value: ArrayBuffer) => void } = {};
    let signalDigestStarted: (() => void) | null = null;
    const digestState: { input: BufferSource | null } = { input: null };
    const digestStarted = new Promise<void>((resolve) => {
      signalDigestStarted = resolve;
    });
    const digestResult = new Promise<ArrayBuffer>((resolve) => {
      deferred.resolve = resolve;
    });
    const digestSpy = vi
      .spyOn(globalThis.crypto.subtle, "digest")
      .mockImplementation((_algorithm, data) => {
        digestState.input = data;
        signalDigestStarted?.();
        return digestResult;
      });
    const controller = new AbortController();
    const file = new File([new Uint8Array([1, 2, 3, 4])], "private.bin", {
      type: "application/octet-stream",
    });

    try {
      const hashing = computeFileSha256(file, controller.signal);
      await digestStarted;
      controller.abort();

      await expect(hashing).rejects.toMatchObject({ name: "AbortError" });
      const input = digestState.input;
      if (!(input instanceof ArrayBuffer))
        throw new Error("Expected FileReader to provide an ArrayBuffer.");
      expect(Array.from(new Uint8Array(input))).toEqual([0, 0, 0, 0]);
    } finally {
      deferred.resolve?.(new ArrayBuffer(32));
      digestSpy.mockRestore();
    }
    await digestResult;
  });

  it("sanitizes storage filenames safely", () => {
    expect(sanitizeStorageFilename("../../bad file (1)?.mp4")).toBe(".._.._bad_file_1_.mp4");
  });
});
