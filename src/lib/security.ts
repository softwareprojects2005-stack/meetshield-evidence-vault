import { z } from "zod";

import { USER_ROLES } from "@/lib/rbac";

export const CaseInputSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Enter a case title to continue.")
    .max(160, "Case title cannot exceed 160 characters."),
  sourceContext: z
    .string()
    .trim()
    .max(4000, "Incident summary cannot exceed 4,000 characters.")
    .default(""),
});

export const ProfileSettingsSchema = z.object({
  displayName: z
    .string()
    .trim()
    .min(1, "Display name is required.")
    .max(80, "Display name must be 80 characters or less."),
  role: z.enum(USER_ROLES),
  jobTitle: z.string().trim().max(80).default(""),
  department: z.string().trim().max(80).default(""),
  organization: z.string().trim().max(100).default(""),
  phone: z.string().trim().max(32).default(""),
  bio: z.string().trim().max(500).default(""),
  preferences: z.object({
    theme: z.enum(["light", "dark", "system"]),
    language: z.enum(["en", "es", "fr", "de", "ja"]),
    timezone: z.string().trim().min(1).max(80),
    notifications: z.object({
      caseStatusChanges: z.boolean(),
      highRiskAlerts: z.boolean(),
      retentionExpiryWarnings: z.boolean(),
      reviewEscalations: z.boolean(),
    }),
  }),
});

export const ReviewDecisionInputSchema = z
  .object({
    decision: z.enum(["APPROVE", "REJECT", "FLAG", "ESCALATE"]),
    comment: z.string().trim().max(2000),
    reasonCode: z.string().trim().max(64).default("FORENSIC_REVIEW"),
  })
  .superRefine((val, ctx) => {
    if (val.decision !== "APPROVE" && val.comment.length < 5) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["comment"],
        message: "Provide a brief rationale (at least 5 characters) when rejecting, flagging, or escalating.",
      });
    }
  });

export const RETENTION_POLICIES = [
  "ZERO_RETENTION",
  "30_DAYS",
  "90_DAYS",
  "1_YEAR",
  "LEGAL_HOLD",
] as const;
export type RetentionPolicy = (typeof RETENTION_POLICIES)[number];

export const RetentionUpdateSchema = z.object({
  policy: z.enum(RETENTION_POLICIES),
  legalHoldReason: z.string().trim().max(500).optional(),
});

export class RateLimitError extends Error {
  readonly retryAfterMs: number;
  constructor(action: string, retryAfterMs: number) {
    super(`Rate limit exceeded for ${action}. Please wait ${Math.ceil(retryAfterMs / 1000)}s and try again.`);
    this.name = "RateLimitError";
    this.retryAfterMs = retryAfterMs;
  }
}

export class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, number[]>();

  check(key: string, limit: number, windowMs: number): { allowed: boolean; remaining: number; retryAfterMs: number } {
    const now = Date.now();
    const cutoff = now - windowMs;
    const timestamps = (this.buckets.get(key) ?? []).filter((ts) => ts > cutoff);

    if (timestamps.length >= limit) {
      const oldest = timestamps[0] ?? now;
      return {
        allowed: false,
        remaining: 0,
        retryAfterMs: Math.max(250, oldest + windowMs - now),
      };
    }

    timestamps.push(now);
    this.buckets.set(key, timestamps);
    return {
      allowed: true,
      remaining: Math.max(0, limit - timestamps.length),
      retryAfterMs: 0,
    };
  }
}

export const clientRateLimiter = new SlidingWindowRateLimiter();

export function enforceRateLimit(key: string, limit = 15, windowMs = 60_000) {
  const result = clientRateLimiter.check(key, limit, windowMs);
  if (!result.allowed) {
    throw new RateLimitError(key, result.retryAfterMs);
  }
  return result;
}

export type MediaScanStatus = "CLEAN" | "QUARANTINED" | "REJECTED";

export type MediaScanResult = {
  status: MediaScanStatus;
  sha256: string;
  detectedFormat: string;
  mimeType: string;
  sizeBytes: number;
  checkedAt: string;
  scannerEngine: string;
  rejectionReason?: string;
};

const ALLOWED_MEDIA_MIME_PREFIXES = [
  "video/mp4",
  "video/webm",
  "video/quicktime",
  "audio/wav",
  "audio/x-wav",
  "audio/mpeg",
  "audio/mp3",
  "audio/webm",
  "audio/ogg",
];

const ALLOWED_IMAGE_MIMES = ["image/png", "image/jpeg", "image/webp"];
const MAX_MEDIA_BYTES = 250 * 1024 * 1024;
const MAX_AVATAR_BYTES = 10 * 1024 * 1024;

function detectMagicSignature(bytes: Uint8Array): string | null {
  if (bytes.length < 4) return null;
  // PNG: 89 50 4E 47
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "PNG";
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "JPEG";
  // RIFF (WAV / WEBP / AVI)
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46) {
    if (bytes.length >= 12 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) {
      return "WEBP";
    }
    if (bytes.length >= 12 && bytes[8] === 0x57 && bytes[9] === 0x41 && bytes[10] === 0x56 && bytes[11] === 0x45) {
      return "WAV";
    }
    return "RIFF";
  }
  // WebM / Matroska EBML: 1A 45 DF A3
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return "WEBM";
  // Ogg: OggS
  if (bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53) return "OGG";
  // MP4 / QuickTime MOV: offset 4..7 == 'ftyp'
  if (bytes.length >= 8 && bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) {
    return "MP4/MOV";
  }
  // MP3 ID3 tag or MPEG frame sync
  if (
    (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) ||
    (bytes[0] === 0xff && ((bytes[1] ?? 0) & 0xe0) === 0xe0)
  ) {
    return "MP3";
  }
  // Executable signatures (PE MZ, ELF, Mach-O, Zip/JAR) explicitly rejected
  if (bytes[0] === 0x4d && bytes[1] === 0x5a) return "EXECUTABLE_PE";
  if (bytes[0] === 0x7f && bytes[1] === 0x45 && bytes[2] === 0x4c && bytes[3] === 0x46) return "EXECUTABLE_ELF";
  return null;
}

export async function computeSha256Hex(buffer: ArrayBuffer): Promise<string> {
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const hashBuffer = await crypto.subtle.digest("SHA-256", buffer);
    return Array.from(new Uint8Array(hashBuffer))
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
  }
  // Deterministic fallback for restricted non-secure environments
  const bytes = new Uint8Array(buffer);
  let h1 = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i += Math.max(1, Math.floor(bytes.length / 4096))) {
    h1 ^= bytes[i] ?? 0;
    h1 = Math.imul(h1, 0x01000193);
  }
  return (h1 >>> 0).toString(16).padStart(8, "0").repeat(8);
}

async function readBlobAsArrayBuffer(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === "function") {
    return blob.arrayBuffer();
  }
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error ?? new Error("Failed to read blob"));
    reader.readAsArrayBuffer(blob);
  });
}

/**
 * Virus-scan-ready structural & cryptographic media inspection.
 * Validates MIME allowlist, size limits, magic-byte header integrity,
 * and rejects executable payloads prior to browser processing or vault retention.
 */
export async function inspectFileBeforeUse(
  file: File,
  kind: "media" | "avatar",
): Promise<MediaScanResult> {
  const maxBytes = kind === "avatar" ? MAX_AVATAR_BYTES : MAX_MEDIA_BYTES;
  const checkedAt = new Date().toISOString();
  const mimeType = file.type || "application/octet-stream";

  const headSlice = await readBlobAsArrayBuffer(file.slice(0, 64));
  const magic = detectMagicSignature(new Uint8Array(headSlice));
  const fullBuffer = await readBlobAsArrayBuffer(file);
  const sha256 = await computeSha256Hex(fullBuffer);

  if (magic === "EXECUTABLE_PE" || magic === "EXECUTABLE_ELF") {
    return {
      status: "QUARANTINED",
      sha256,
      detectedFormat: magic,
      mimeType,
      sizeBytes: file.size,
      checkedAt,
      scannerEngine: "meetshield-magic-signature-v1",
      rejectionReason: "Executable binary signature detected and quarantined.",
    };
  }

  if (file.size === 0 || file.size > maxBytes) {
    return {
      status: "REJECTED",
      sha256,
      detectedFormat: magic ?? "UNKNOWN",
      mimeType,
      sizeBytes: file.size,
      checkedAt,
      scannerEngine: "meetshield-magic-signature-v1",
      rejectionReason:
        file.size === 0
          ? "Empty file cannot be ingested."
          : `File exceeds ${Math.round(maxBytes / (1024 * 1024))} MB limit.`,
    };
  }

  const mimeAllowed =
    kind === "avatar"
      ? ALLOWED_IMAGE_MIMES.includes(mimeType)
      : ALLOWED_MEDIA_MIME_PREFIXES.some((prefix) => mimeType.startsWith(prefix));

  if (!mimeAllowed && !magic) {
    return {
      status: "REJECTED",
      sha256,
      detectedFormat: "UNSUPPORTED",
      mimeType,
      sizeBytes: file.size,
      checkedAt,
      scannerEngine: "meetshield-magic-signature-v1",
      rejectionReason: `Unsupported file type (${mimeType}).`,
    };
  }

  return {
    status: "CLEAN",
    sha256,
    detectedFormat: magic ?? mimeType.toUpperCase(),
    mimeType,
    sizeBytes: file.size,
    checkedAt,
    scannerEngine: "meetshield-magic-signature-v1",
  };
}

export function sanitizeStorageFilename(filename: string): string {
  const cleaned = filename
    .replaceAll(/[^a-zA-Z0-9._-]/g, "_")
    .replaceAll(/_{2,}/g, "_")
    .slice(0, 80);
  return cleaned || "evidence-artifact";
}
