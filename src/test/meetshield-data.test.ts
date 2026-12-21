import { describe, expect, it } from "vitest";
import type { User } from "@supabase/supabase-js";

import { CASE_STATUSES } from "@/lib/meetshield-data";
import {
  clampCasePage,
  normalizeCasePage,
  normalizeCaseSearch,
  toCaseListUrlSearch,
  validateCaseListSearch,
} from "@/lib/case-list-state";
import {
  applyDocumentLocale,
  detectLocalTimezone,
  extractExtendedProfile,
  formatNumber,
  formatTimestamp,
  getDefaultPreferences,
  getStoredPublicLanguage,
  getLocaleForLanguage,
  LANGUAGE_OPTIONS,
  PUBLIC_LANGUAGE_STORAGE_KEY,
  setStoredPublicLanguage,
  SUPPORTED_LANGUAGES,
} from "@/lib/preferences";

describe("MeetShield case workflow", () => {
  it("keeps the case states aligned with the product workflow", () => {
    expect(CASE_STATUSES).toEqual(["OPEN", "ANALYZING", "PENDING_REVIEW", "CLOSED"]);
  });

  describe("Locale and preference consistency", () => {
    it("maps supported languages to browser locales", () => {
      expect(getLocaleForLanguage("en")).toBe("en-US");
      expect(getLocaleForLanguage("es")).toBe("es-ES");
      expect(SUPPORTED_LANGUAGES).toEqual(["en", "es"]);
      expect(LANGUAGE_OPTIONS.map(({ value }) => value)).toEqual(["en", "es"]);
    });

    it("formats finite numbers by the selected language and fails safely", () => {
      expect(formatNumber(1234.5, "en", { minimumFractionDigits: 1 })).toBe("1,234.5");
      expect(formatNumber(1234567.5, "es", { minimumFractionDigits: 1 })).toBe("1.234.567,5");
      expect(formatNumber(Number.NaN, "en")).toBe("0");
    });

    it("applies document language and timezone metadata", () => {
      applyDocumentLocale("es", "Europe/Madrid");
      expect(document.documentElement.lang).toBe("es");
      expect(document.documentElement.dataset["timezone"]).toBe("Europe/Madrid");
      expect(document.documentElement.dir).toBe("ltr");
    });

    it("normalizes invalid saved timezones to the deterministic UTC default", () => {
      const user: User = {
        id: "user-1",
        app_metadata: {},
        user_metadata: {
          preferences: { language: "fr", timezone: "Invalid/Timezone" },
        },
        aud: "authenticated",
        created_at: "2026-01-01T00:00:00.000Z",
      };

      expect(getDefaultPreferences().timezone).toBe("UTC");
      expect(extractExtendedProfile(user).preferences.timezone).toBe("UTC");
      expect(extractExtendedProfile(user).preferences.language).toBe("en");
    });

    it("preserves the selected locale when an invalid timezone falls back to UTC", () => {
      const timestamp = "2026-04-05T16:30:00.000Z";
      const expected = new Intl.DateTimeFormat("es-ES", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "UTC",
      }).format(new Date(timestamp));

      expect(formatTimestamp(timestamp, { language: "es", timezone: "Invalid/Timezone" })).toBe(
        expected,
      );
    });

    it("normalizes invalid timezone metadata applied to the document", () => {
      applyDocumentLocale("es", "Invalid/Timezone");

      expect(document.documentElement.lang).toBe("es");
      expect(document.documentElement.dataset["timezone"]).toBe("UTC");
    });

    it("migrates unsupported stored public languages to English", () => {
      localStorage.setItem(PUBLIC_LANGUAGE_STORAGE_KEY, "ja");

      expect(getStoredPublicLanguage()).toBe("en");
      expect(localStorage.getItem(PUBLIC_LANGUAGE_STORAGE_KEY)).toBe("en");

      setStoredPublicLanguage("fr");
      expect(localStorage.getItem(PUBLIC_LANGUAGE_STORAGE_KEY)).toBe("en");
    });

    it("returns an input timestamp rather than inventing one for invalid dates", () => {
      expect(formatTimestamp("not-a-date", { language: "en", timezone: "UTC" })).toBe("not-a-date");
    });
  });

  it("normalizes URL-backed case inventory filters", () => {
    expect(
      validateCaseListSearch({
        q: "  board review  ",
        status: "PENDING_REVIEW",
        page: "3",
      }),
    ).toEqual({
      q: "board review",
      status: "PENDING_REVIEW",
      page: 3,
    });
    expect(validateCaseListSearch({ q: 42, status: "INVALID", page: "-2" })).toEqual({
      q: "",
      status: "ALL",
      page: 1,
    });
    const validated = validateCaseListSearch({ page: 2 });
    expect(validateCaseListSearch(validated)).toEqual(validated);
  });

  it("bounds search text and inventory pages", () => {
    expect(normalizeCaseSearch(`  ${"x".repeat(200)}  `)).toHaveLength(160);
    expect(normalizeCasePage("3")).toBe(2);
    expect(normalizeCasePage(3)).toBe(2);
    expect(normalizeCasePage(99)).toBe(98);
    expect(normalizeCasePage(0)).toBe(0);
    expect(normalizeCasePage("-4")).toBe(0);
    expect(clampCasePage(20, 25, 12)).toBe(2);
    expect(clampCasePage(2, 0, 12)).toBe(0);
  });

  it("omits default values from shareable case inventory URLs", () => {
    expect(
      toCaseListUrlSearch({
        q: "",
        status: "ALL",
        page: 0,
      }),
    ).toEqual({});
    expect(
      toCaseListUrlSearch({
        q: "review",
        status: "PENDING_REVIEW",
        page: 3,
      }),
    ).toEqual({
      q: "review",
      status: "PENDING_REVIEW",
      page: 4,
    });
  });
});
