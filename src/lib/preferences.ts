import type { User } from "@supabase/supabase-js";

import { normalizeUserRole, type UserRole } from "@/lib/rbac";
import type { ThemeMode } from "@/lib/theme";

export const SUPPORTED_LANGUAGES = ["en", "es"] as const;
export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number];
export const PUBLIC_LANGUAGE_STORAGE_KEY = "meetshield.publicLanguage";

export function normalizeSupportedLanguage(value: unknown): SupportedLanguage {
  return value === "es" ? "es" : "en";
}

export function getStoredPublicLanguage(): SupportedLanguage {
  if (typeof window === "undefined") return "en";
  try {
    const stored = window.localStorage.getItem(PUBLIC_LANGUAGE_STORAGE_KEY);
    const language = normalizeSupportedLanguage(stored);
    if (stored !== null && stored !== language) {
      window.localStorage.setItem(PUBLIC_LANGUAGE_STORAGE_KEY, language);
    }
    return language;
  } catch {
    return "en";
  }
}

export function setStoredPublicLanguage(language: unknown): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PUBLIC_LANGUAGE_STORAGE_KEY, normalizeSupportedLanguage(language));
  } catch {
    // Public localization remains usable when storage is unavailable.
  }
}

export const LANGUAGE_OPTIONS: { value: SupportedLanguage; label: string; locale: string }[] = [
  { value: "en", label: "English (US)", locale: "en-US" },
  { value: "es", label: "Español", locale: "es-ES" },
];

export const COMMON_TIMEZONES = [
  "UTC",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "Europe/London",
  "Europe/Berlin",
  "Europe/Paris",
  "Asia/Kolkata",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Australia/Sydney",
] as const;

export type NotificationPreferences = {
  caseStatusChanges: boolean;
  highRiskAlerts: boolean;
  retentionExpiryWarnings: boolean;
  reviewEscalations: boolean;
};

export type UserPreferences = {
  theme: ThemeMode;
  language: SupportedLanguage;
  timezone: string;
  notifications: NotificationPreferences;
};

export type ExtendedProfileMetadata = {
  role: UserRole;
  jobTitle: string;
  department: string;
  organization: string;
  phone: string;
  bio: string;
  badgeId: string;
  preferences: UserPreferences;
};

export function roleFromAppMetadata(value: unknown): UserRole {
  if (typeof value !== "object" || value === null || !("role" in value)) {
    return normalizeUserRole(undefined);
  }
  return normalizeUserRole(value.role);
}

export function detectLocalTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

function isValidTimezone(value: unknown): value is string {
  if (typeof value !== "string" || !value.trim()) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value.trim() }).format(0);
    return true;
  } catch (error) {
    if (error instanceof RangeError) return false;
    throw error;
  }
}

function normalizeTimezone(value: unknown, fallback = "UTC"): string {
  if (isValidTimezone(value)) return value.trim();
  if (isValidTimezone(fallback)) return fallback.trim();
  return "UTC";
}

export function getDefaultPreferences(): UserPreferences {
  return {
    theme: "dark",
    language: "en",
    timezone: "UTC",
    notifications: {
      caseStatusChanges: true,
      highRiskAlerts: true,
      retentionExpiryWarnings: true,
      reviewEscalations: true,
    },
  };
}

export function extractExtendedProfile(user: User): ExtendedProfileMetadata {
  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const prefsRaw = (meta["preferences"] ?? {}) as Record<string, unknown>;
  const notifRaw = (prefsRaw["notifications"] ?? {}) as Record<string, unknown>;
  const defaults = getDefaultPreferences();

  const themeRaw = prefsRaw["theme"];
  const theme: ThemeMode =
    themeRaw === "light" || themeRaw === "dark" || themeRaw === "system"
      ? themeRaw
      : defaults.theme;

  const language = normalizeSupportedLanguage(prefsRaw["language"]);

  const timezone = normalizeTimezone(prefsRaw["timezone"], defaults.timezone);

  const badgeFallback = `INV-${user.id.replaceAll("-", "").slice(0, 6).toUpperCase()}`;

  return {
    role: roleFromAppMetadata(user.app_metadata),
    jobTitle: typeof meta["jobTitle"] === "string" ? meta["jobTitle"] : "",
    department: typeof meta["department"] === "string" ? meta["department"] : "",
    organization: typeof meta["organization"] === "string" ? meta["organization"] : "",
    phone: typeof meta["phone"] === "string" ? meta["phone"] : "",
    bio: typeof meta["bio"] === "string" ? meta["bio"] : "",
    badgeId:
      typeof meta["badgeId"] === "string" && meta["badgeId"] ? meta["badgeId"] : badgeFallback,
    preferences: {
      theme,
      language,
      timezone,
      notifications: {
        caseStatusChanges:
          typeof notifRaw["caseStatusChanges"] === "boolean"
            ? notifRaw["caseStatusChanges"]
            : defaults.notifications.caseStatusChanges,
        highRiskAlerts:
          typeof notifRaw["highRiskAlerts"] === "boolean"
            ? notifRaw["highRiskAlerts"]
            : defaults.notifications.highRiskAlerts,
        retentionExpiryWarnings:
          typeof notifRaw["retentionExpiryWarnings"] === "boolean"
            ? notifRaw["retentionExpiryWarnings"]
            : defaults.notifications.retentionExpiryWarnings,
        reviewEscalations:
          typeof notifRaw["reviewEscalations"] === "boolean"
            ? notifRaw["reviewEscalations"]
            : defaults.notifications.reviewEscalations,
      },
    },
  };
}

export function getLocaleForLanguage(language: SupportedLanguage): string {
  return language === "es" ? "es-ES" : "en-US";
}

export function applyDocumentLocale(language: SupportedLanguage, timezone: string): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.lang = language;
  root.dataset["timezone"] = normalizeTimezone(timezone);
  root.dir = "ltr";
}

export function formatNumber(
  value: number,
  language: SupportedLanguage = "en",
  options?: Intl.NumberFormatOptions,
): string {
  if (!Number.isFinite(value)) return "0";
  return new Intl.NumberFormat(getLocaleForLanguage(language), options).format(value);
}

export function formatTimestamp(
  isoValue: string,
  options?: { language?: SupportedLanguage; timezone?: string; includeTime?: boolean },
): string {
  const date = new Date(isoValue);
  if (Number.isNaN(date.getTime())) return isoValue;
  const locale = getLocaleForLanguage(options?.language ?? "en");
  const timeZone = normalizeTimezone(options?.timezone);
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    ...(options?.includeTime === false ? {} : { timeStyle: "short" }),
    timeZone,
  }).format(date);
}
