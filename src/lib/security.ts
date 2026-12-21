import { z } from "zod";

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
  jobTitle: z.string().trim().max(80).default(""),
  department: z.string().trim().max(80).default(""),
  organization: z.string().trim().max(100).default(""),
  phone: z.string().trim().max(32).default(""),
  bio: z.string().trim().max(500).default(""),
  preferences: z.object({
    theme: z.enum(["light", "dark", "system"]),
    language: z.enum(["en", "es"]),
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
        message:
          "Provide a brief rationale (at least 5 characters) when rejecting, flagging, or escalating.",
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
    super(
      `Rate limit exceeded for ${action}. Please wait ${Math.ceil(retryAfterMs / 1000)}s and try again.`,
    );
    this.name = "RateLimitError";
    this.retryAfterMs = retryAfterMs;
  }
}

export class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, number[]>();

  check(
    key: string,
    limit: number,
    windowMs: number,
  ): { allowed: boolean; remaining: number; retryAfterMs: number } {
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
  sha256: string | null;
  detectedFormat: string;
  mimeType: string;
  sizeBytes: number;
  checkedAt: string;
  scannerEngine: string;
  rejectionReason?: string;
};

export const MAX_MEDIA_BYTES = 100 * 1024 * 1024;
export const MAX_AVATAR_BYTES = 10 * 1024 * 1024;

type SupportedFileRule = {
  extensions: readonly string[];
  mimeTypes: readonly string[];
  detectedFormat: string;
  kind: "media" | "avatar";
};

const SUPPORTED_FILE_RULES: readonly SupportedFileRule[] = [
  { extensions: ["mp4"], mimeTypes: ["video/mp4"], detectedFormat: "MP4/MOV", kind: "media" },
  {
    extensions: ["mov"],
    mimeTypes: ["video/quicktime", "video/mp4"],
    detectedFormat: "MP4/MOV",
    kind: "media",
  },
  {
    extensions: ["webm"],
    mimeTypes: ["video/webm", "audio/webm"],
    detectedFormat: "WEBM",
    kind: "media",
  },
  {
    extensions: ["wav"],
    mimeTypes: ["audio/wav", "audio/x-wav"],
    detectedFormat: "WAV",
    kind: "media",
  },
  {
    extensions: ["mp3"],
    mimeTypes: ["audio/mpeg", "audio/mp3"],
    detectedFormat: "MP3",
    kind: "media",
  },
  { extensions: ["ogg", "oga"], mimeTypes: ["audio/ogg"], detectedFormat: "OGG", kind: "media" },
  { extensions: ["png"], mimeTypes: ["image/png"], detectedFormat: "PNG", kind: "avatar" },
  {
    extensions: ["jpg", "jpeg"],
    mimeTypes: ["image/jpeg"],
    detectedFormat: "JPEG",
    kind: "avatar",
  },
  { extensions: ["webp"], mimeTypes: ["image/webp"], detectedFormat: "WEBP", kind: "avatar" },
];

function detectMagicSignature(bytes: Uint8Array): string | null {
  if (bytes.length < 4) return null;
  // PNG: 89 50 4E 47
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47)
    return "PNG";
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "JPEG";
  // RIFF (WAV / WEBP / AVI)
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46) {
    if (
      bytes.length >= 12 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    ) {
      return "WEBP";
    }
    if (
      bytes.length >= 12 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x41 &&
      bytes[10] === 0x56 &&
      bytes[11] === 0x45
    ) {
      return "WAV";
    }
    return "RIFF";
  }
  // WebM / Matroska EBML: 1A 45 DF A3
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3)
    return "WEBM";
  // Ogg: OggS
  if (bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53)
    return "OGG";
  // MP4 / QuickTime MOV: offset 4..7 == 'ftyp'
  if (
    bytes.length >= 8 &&
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  ) {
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
  if (bytes[0] === 0x7f && bytes[1] === 0x45 && bytes[2] === 0x4c && bytes[3] === 0x46)
    return "EXECUTABLE_ELF";
  return null;
}

export async function computeSha256Hex(buffer: ArrayBuffer): Promise<string> {
  if (typeof crypto === "undefined" || !crypto.subtle) {
    throw new Error("Secure SHA-256 hashing is unavailable in this browser.");
  }
  const hashBuffer = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(hashBuffer))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export async function readBlobAsArrayBuffer(
  blob: Blob,
  signal?: AbortSignal,
): Promise<ArrayBuffer> {
  throwIfAborted(signal);
  if (signal && typeof FileReader !== "undefined") {
    return new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader();
      const cleanup = () => signal.removeEventListener("abort", handleAbort);
      const handleAbort = () => {
        reader.abort();
        cleanup();
        reject(abortError());
      };
      reader.onload = () => {
        cleanup();
        if (reader.result instanceof ArrayBuffer) resolve(reader.result);
        else reject(new Error("Failed to read blob as an ArrayBuffer."));
      };
      reader.onerror = () => {
        cleanup();
        reject(reader.error ?? new Error("Failed to read blob"));
      };
      reader.onabort = () => {
        cleanup();
        reject(abortError());
      };
      signal.addEventListener("abort", handleAbort, { once: true });
      if (signal.aborted) {
        handleAbort();
        return;
      }
      reader.readAsArrayBuffer(blob);
    });
  }
  if (typeof blob.arrayBuffer === "function") {
    const read = blob.arrayBuffer();
    if (!signal) return read;
    return new Promise<ArrayBuffer>((resolve, reject) => {
      const handleAbort = () => reject(abortError());
      signal.addEventListener("abort", handleAbort, { once: true });
      read.then(resolve, reject).finally(() => signal.removeEventListener("abort", handleAbort));
      if (signal.aborted) handleAbort();
    });
  }
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error ?? new Error("Failed to read blob"));
    reader.readAsArrayBuffer(blob);
  });
}

function abortError(): DOMException {
  return new DOMException("Media inspection was cancelled.", "AbortError");
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw abortError();
}

function fileExtension(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  return dot < 0 ? "" : fileName.slice(dot + 1).toLowerCase();
}

function rejectedInspection(
  file: File,
  mimeType: string,
  checkedAt: string,
  rejectionReason: string,
  status: "REJECTED" | "QUARANTINED" = "REJECTED",
  detectedFormat = "UNKNOWN",
): MediaScanResult {
  return {
    status,
    sha256: null,
    detectedFormat,
    mimeType,
    sizeBytes: file.size,
    checkedAt,
    scannerEngine: "meetshield-structural-inspection-v3",
    rejectionReason,
  };
}

/**
 * Performs bounded size, extension, MIME, and signature checks without hashing.
 * A matching signature is structural validation, not malware scanning.
 */
export async function validateFileBeforeUse(
  file: File,
  kind: "media" | "avatar",
  signal?: AbortSignal,
): Promise<MediaScanResult> {
  const maxBytes = kind === "avatar" ? MAX_AVATAR_BYTES : MAX_MEDIA_BYTES;
  const checkedAt = new Date().toISOString();
  const declaredMime = file.type.trim().toLowerCase();
  const mimeEssence = declaredMime.split(";", 1)[0]?.trim() ?? "";
  const extension = fileExtension(file.name);
  const rule = SUPPORTED_FILE_RULES.find(
    (candidate) => candidate.kind === kind && candidate.extensions.includes(extension),
  );
  const mimeType = declaredMime || rule?.mimeTypes[0] || "application/octet-stream";

  throwIfAborted(signal);

  if (file.size === 0 || file.size > maxBytes) {
    return rejectedInspection(
      file,
      mimeType,
      checkedAt,
      file.size === 0
        ? "Empty file cannot be ingested."
        : `File exceeds ${Math.round(maxBytes / (1024 * 1024))} MB limit.`,
    );
  }

  if (!rule) {
    return rejectedInspection(file, mimeType, checkedAt, `Unsupported ${kind} file extension.`);
  }

  if (declaredMime && !rule.mimeTypes.includes(mimeEssence)) {
    return rejectedInspection(
      file,
      mimeType,
      checkedAt,
      "File extension and declared MIME type do not match.",
    );
  }

  throwIfAborted(signal);
  const headSlice = await readBlobAsArrayBuffer(file.slice(0, 64), signal);
  throwIfAborted(signal);
  const magic = detectMagicSignature(new Uint8Array(headSlice));

  if (magic === "EXECUTABLE_PE" || magic === "EXECUTABLE_ELF") {
    return rejectedInspection(
      file,
      mimeType,
      checkedAt,
      "Executable binary signature detected and rejected. This is not a malware scan.",
      "QUARANTINED",
      magic,
    );
  }

  if (!magic || magic !== rule.detectedFormat) {
    return rejectedInspection(
      file,
      mimeType,
      checkedAt,
      `File signature does not match the supported ${extension.toUpperCase()} container.`,
      "REJECTED",
      magic ?? "UNKNOWN",
    );
  }

  return {
    status: "CLEAN",
    sha256: null,
    detectedFormat: magic,
    mimeType,
    sizeBytes: file.size,
    checkedAt,
    scannerEngine: "meetshield-structural-inspection-v3",
  };
}

export async function computeFileSha256(file: File, signal?: AbortSignal): Promise<string> {
  throwIfAborted(signal);
  const buffer = await readBlobAsArrayBuffer(file, signal);
  try {
    throwIfAborted(signal);
    const digest = computeSha256Hex(buffer);
    if (!signal) return await digest;
    return await new Promise<string>((resolve, reject) => {
      let settled = false;
      const cleanup = () => signal.removeEventListener("abort", handleAbort);
      const handleAbort = () => {
        settled = true;
        cleanup();
        reject(abortError());
      };
      signal.addEventListener("abort", handleAbort, { once: true });
      digest.then(
        (hash) => {
          cleanup();
          if (!settled) resolve(hash);
        },
        (error: unknown) => {
          cleanup();
          if (!settled) reject(error);
        },
      );
      if (signal.aborted) handleAbort();
    });
  } finally {
    new Uint8Array(buffer).fill(0);
  }
}

/**
 * Performs structural validation and a bounded SHA-256 integrity check.
 * This does not scan for malware.
 */
export async function inspectFileBeforeUse(
  file: File,
  kind: "media" | "avatar",
  signal?: AbortSignal,
): Promise<MediaScanResult> {
  const inspection = await validateFileBeforeUse(file, kind, signal);
  if (inspection.status !== "CLEAN") return inspection;

  const sha256 = await computeFileSha256(file, signal);
  throwIfAborted(signal);
  return { ...inspection, sha256 };
}

export function sanitizeStorageFilename(filename: string): string {
  const cleaned = filename
    .replaceAll(/[^a-zA-Z0-9._-]/g, "_")
    .replaceAll(/_{2,}/g, "_")
    .slice(0, 80);
  return cleaned || "evidence-artifact";
}
