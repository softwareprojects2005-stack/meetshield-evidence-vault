import type { SupportedLanguage } from "@/lib/preferences";
import { workspaceText, type WorkspaceCopyKey } from "@/lib/workspace-copy";

export type ChallengePrompt = {
  id: string;
  nonce: string;
  instruction: string;
  durationSec: number;
  createdAt: string;
  expiresAt: string;
  completed: boolean;
};

export type ChallengeCaptureMetadata = {
  schemaVersion: "meetshield-challenge-v1";
  challengeId: string;
  nonce: string;
  prompt: string;
  createdAt: string;
  expiresAt: string;
  recordedAt: string;
  durationSec: number;
  requestedDurationSec: number;
  /** Browser monotonic recorder interval, not independently decoded media duration. */
  recordedDurationSec: number;
  recordedDurationBasis: "BROWSER_MONOTONIC_CAPTURE_INTERVAL";
  actionVerificationStatus: "NOT_PERFORMED";
  mediaMimeType: string;
  mediaBytes: number;
  sha256: string;
  storage: "SESSION_MEMORY_ONLY";
  interpretation: "NO_AUTHENTICITY_OR_IDENTITY_INFERENCE";
};

const PROMPTS = [
  "Face the camera and state: “MeetShield local verification response.”",
  "Turn slowly toward the left, then toward the right.",
  "Count aloud from one through five while facing the camera.",
] as const satisfies readonly WorkspaceCopyKey[];

function getSecureCrypto(): Crypto {
  if (typeof globalThis.crypto === "undefined" || !globalThis.crypto.getRandomValues) {
    throw new Error("Secure random challenge generation is unavailable in this browser.");
  }
  return globalThis.crypto;
}

function createNonce(): string {
  const cryptoApi = getSecureCrypto();
  if (typeof cryptoApi.randomUUID === "function") {
    return cryptoApi.randomUUID();
  }
  const bytes = cryptoApi.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
}

function secureRandomIndex(exclusiveMaximum: number): number {
  const cryptoApi = getSecureCrypto();
  const range = 0x1_0000_0000;
  const limit = range - (range % exclusiveMaximum);
  const sample = new Uint32Array(1);

  while (true) {
    cryptoApi.getRandomValues(sample);
    const value = sample[0] ?? 0;
    if (value < limit) return value % exclusiveMaximum;
  }
}

export function createChallengePrompt(
  now = new Date(),
  ttlSec = 300,
  language: SupportedLanguage = "en",
): ChallengePrompt {
  const promptIndex = secureRandomIndex(PROMPTS.length);
  const nonce = createNonce();
  const createdAt = now.toISOString();
  const instruction = PROMPTS[promptIndex] ?? PROMPTS[0];
  return {
    id: `CH-${nonce.slice(0, 8).toUpperCase()}`,
    nonce,
    instruction: workspaceText(language, instruction),
    durationSec: 10,
    createdAt,
    expiresAt: new Date(now.getTime() + ttlSec * 1000).toISOString(),
    completed: false,
  };
}

export function isChallengePromptActive(prompt: ChallengePrompt, now = new Date()): boolean {
  const expiresAt = Date.parse(prompt.expiresAt);
  return !prompt.completed && Number.isFinite(expiresAt) && expiresAt > now.getTime();
}

export async function sha256Blob(blob: Blob): Promise<string> {
  if (!globalThis.crypto?.subtle) {
    throw new Error("Browser cryptographic hashing is unavailable.");
  }
  let bytes: ArrayBuffer;
  if (typeof blob.arrayBuffer === "function") {
    bytes = await blob.arrayBuffer();
  } else {
    bytes = await new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = () => reject(reader.error ?? new Error("Could not read capture bytes."));
      reader.readAsArrayBuffer(blob);
    });
  }
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function buildChallengeCaptureMetadata(
  prompt: ChallengePrompt,
  blob: Blob,
  sha256: string,
  recordedDurationSec: number,
  recordedAt = new Date(),
): ChallengeCaptureMetadata {
  if (!Number.isFinite(recordedDurationSec) || recordedDurationSec < 0) {
    throw new Error("Recorded challenge duration must be a finite non-negative value.");
  }

  return {
    schemaVersion: "meetshield-challenge-v1",
    challengeId: prompt.id,
    nonce: prompt.nonce,
    prompt: prompt.instruction,
    createdAt: prompt.createdAt,
    expiresAt: prompt.expiresAt,
    recordedAt: recordedAt.toISOString(),
    durationSec: prompt.durationSec,
    requestedDurationSec: prompt.durationSec,
    recordedDurationSec,
    recordedDurationBasis: "BROWSER_MONOTONIC_CAPTURE_INTERVAL",
    actionVerificationStatus: "NOT_PERFORMED",
    mediaMimeType: blob.type || "application/octet-stream",
    mediaBytes: blob.size,
    sha256,
    storage: "SESSION_MEMORY_ONLY",
    interpretation: "NO_AUTHENTICITY_OR_IDENTITY_INFERENCE",
  };
}
