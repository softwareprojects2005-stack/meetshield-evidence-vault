import type { User } from "@supabase/supabase-js";

import { normalizeUserRole, type UserRole } from "@/lib/rbac";
import type { ThemeMode } from "@/lib/theme";

export type SupportedLanguage = "en" | "es" | "fr" | "de" | "ja";

export const LANGUAGE_OPTIONS: { value: SupportedLanguage; label: string; locale: string }[] = [
  { value: "en", label: "English (US)", locale: "en-US" },
  { value: "es", label: "Español", locale: "es-ES" },
  { value: "fr", label: "Français", locale: "fr-FR" },
  { value: "de", label: "Deutsch", locale: "de-DE" },
  { value: "ja", label: "日本語", locale: "ja-JP" },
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

export function getDefaultPreferences(): UserPreferences {
  return {
    theme: "dark",
    language: "en",
    timezone: detectLocalTimezone(),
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
    themeRaw === "light" || themeRaw === "dark" || themeRaw === "system" ? themeRaw : defaults.theme;

  const langRaw = prefsRaw["language"];
  const language: SupportedLanguage =
    langRaw === "en" || langRaw === "es" || langRaw === "fr" || langRaw === "de" || langRaw === "ja"
      ? langRaw
      : defaults.language;

  const timezone =
    typeof prefsRaw["timezone"] === "string" && prefsRaw["timezone"].trim()
      ? prefsRaw["timezone"]
      : defaults.timezone;

  const badgeFallback = `INV-${user.id.replaceAll("-", "").slice(0, 6).toUpperCase()}`;

  return {
    role: roleFromAppMetadata(user.app_metadata),
    jobTitle: typeof meta["jobTitle"] === "string" ? meta["jobTitle"] : "",
    department: typeof meta["department"] === "string" ? meta["department"] : "",
    organization: typeof meta["organization"] === "string" ? meta["organization"] : "",
    phone: typeof meta["phone"] === "string" ? meta["phone"] : "",
    bio: typeof meta["bio"] === "string" ? meta["bio"] : "",
    badgeId: typeof meta["badgeId"] === "string" && meta["badgeId"] ? meta["badgeId"] : badgeFallback,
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
  return LANGUAGE_OPTIONS.find((item) => item.value === language)?.locale ?? "en-US";
}

export function formatTimestamp(
  isoValue: string,
  options?: { language?: SupportedLanguage; timezone?: string; includeTime?: boolean },
): string {
  const date = new Date(isoValue);
  if (Number.isNaN(date.getTime())) return isoValue;
  const locale = getLocaleForLanguage(options?.language ?? "en");
  const timeZone = options?.timezone || detectLocalTimezone();
  try {
    return new Intl.DateTimeFormat(locale, {
      dateStyle: "medium",
      ...(options?.includeTime === false ? {} : { timeStyle: "short" }),
      timeZone,
    }).format(date);
  } catch {
    return new Intl.DateTimeFormat("en-US", {
      dateStyle: "medium",
      ...(options?.includeTime === false ? {} : { timeStyle: "short" }),
    }).format(date);
  }
}
