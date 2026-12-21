import type { SupportedLanguage } from "@/lib/preferences";
import { workspaceText } from "@/lib/workspace-copy";

export function authErrorMessage(
  error: unknown,
  fallback: string,
  language: SupportedLanguage = "en",
): string {
  if (!error || typeof error !== "object") return fallback;
  const record = error as { message?: unknown; status?: unknown; code?: unknown };
  const message = typeof record.message === "string" ? record.message : "";
  const code = typeof record.code === "string" ? record.code : "";
  const normalized = `${code} ${message}`.toLowerCase();
  if (normalized.includes("email not confirmed")) {
    return workspaceText(language, "Confirm the verification email before signing in.");
  }
  if (normalized.includes("invalid login credentials")) {
    return workspaceText(language, "The email or password is incorrect.");
  }
  if (normalized.includes("email address") && normalized.includes("not allowed")) {
    return workspaceText(
      language,
      "This email address is not accepted. Use a valid email address that can receive mail.",
    );
  }
  if (normalized.includes("already registered") || normalized.includes("already been registered")) {
    return workspaceText(
      language,
      "An account with this email already exists. Sign in or reset your password.",
    );
  }
  if (normalized.includes("signup is disabled") || normalized.includes("signups not allowed")) {
    return workspaceText(language, "Account signup is temporarily unavailable.");
  }
  if (normalized.includes("invalid email")) {
    return workspaceText(language, "Enter a valid email address.");
  }
  if (normalized.includes("password") && normalized.includes("weak")) {
    return workspaceText(language, "Choose a stronger password with at least 8 characters.");
  }
  if (normalized.includes("rate limit") || normalized.includes("too many")) {
    return workspaceText(language, "Too many attempts. Wait a moment and try again.");
  }
  return fallback;
}
