import { loadEnv } from "vite";
import type { Page, Route } from "@playwright/test";
import type { SupportedLanguage } from "../../src/lib/preferences";

export const FIXTURE_USER_ID = "00000000-0000-4000-8000-000000000001";
export const FIXTURE_CASE_ID = "00000000-0000-4000-8000-000000000101";

const publicSupabaseUrl = loadEnv("development", process.cwd(), "VITE_SUPABASE_URL")[
  "VITE_SUPABASE_URL"
];

if (!publicSupabaseUrl) {
  throw new Error("VITE_SUPABASE_URL is required to configure the isolated browser fixture.");
}

const supabaseUrl = new URL(publicSupabaseUrl);
export const supabaseOrigin = supabaseUrl.origin;
const supabasePath = supabaseUrl.pathname.replace(/\/+$/, "");

const fixtureUser = {
  id: FIXTURE_USER_ID,
  aud: "authenticated",
  role: "authenticated",
  email: "browser-fixture@example.invalid",
  email_confirmed_at: "2026-01-01T00:00:00.000Z",
  phone: "",
  app_metadata: { provider: "email", providers: ["email"], role: "ANALYST" },
  user_metadata: {
    display_name: "Browser Fixture",
    preferences: { language: "en", timezone: "UTC" },
  },
  identities: [],
  created_at: "2026-01-01T00:00:00.000Z",
  updated_at: "2026-01-01T00:00:00.000Z",
};

const fixtureCases = Array.from({ length: 25 }, (_, index) => {
  const suffix = String(index + 1).padStart(2, "0");
  return {
    id: `00000000-0000-4000-8000-${String(index + 101).padStart(12, "0")}`,
    owner_id: FIXTURE_USER_ID,
    title: `Synthetic investigation ${suffix}`,
    source_context: "Deterministic browser-only case fixture.",
    status: index % 4 === 0 ? "CLOSED" : index % 4 === 1 ? "PENDING_REVIEW" : "OPEN",
    created_at: `2026-01-${String(Math.min(index + 1, 28)).padStart(2, "0")}T00:00:00.000Z`,
    updated_at: new Date(Date.UTC(2026, 0, 25 - index)).toISOString(),
  };
});

type MockedSupabaseRequests = {
  method: string;
  path: string;
  range: string | null;
  offset: string | null;
  limit: string | null;
}[];

export async function installSimulatedSupabase(page: Page, language: SupportedLanguage = "en") {
  const mockedRequests: MockedSupabaseRequests = [];
  const unexpectedRequests: string[] = [];
  const user = {
    ...fixtureUser,
    user_metadata: {
      ...fixtureUser.user_metadata,
      preferences: { ...fixtureUser.user_metadata.preferences, language },
    },
  };
  const userToken = createUnsignedFixtureToken();
  const sessionExpiresAt = Math.floor(Date.now() / 1000) + 3600;
  const headers = {
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "GET, HEAD, OPTIONS",
    "access-control-allow-headers":
      "apikey,authorization,content-type,prefer,range,range-unit,x-client-info",
    "access-control-expose-headers": "content-range,range,content-range",
    "content-type": "application/json",
  };

  const handleSupabaseRequest = async (route: Route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.slice(supabasePath.length) || "/";
    const method = request.method();
    mockedRequests.push({
      method,
      path,
      range: request.headers().range ?? null,
      offset: url.searchParams.get("offset"),
      limit: url.searchParams.get("limit"),
    });
    if (url.origin !== supabaseOrigin) {
      unexpectedRequests.push(`${method} ${path} (configured backend origin mismatch)`);
    }

    if (method === "OPTIONS") {
      await route.fulfill({ status: 204, headers });
      return;
    }

    if (method !== "GET" && method !== "HEAD") {
      unexpectedRequests.push(`${method} ${path}`);
      await route.fulfill({
        status: 405,
        headers,
        body: JSON.stringify({ message: "Writes are disabled in this browser fixture." }),
      });
      return;
    }

    if (path === "/auth/v1/user") {
      await route.fulfill({ status: 200, headers, body: JSON.stringify(user) });
      return;
    }

    if (path === "/rest/v1/profiles") {
      await route.fulfill({
        status: 200,
        headers,
        body: JSON.stringify({
          id: FIXTURE_USER_ID,
          display_name: "Browser Fixture",
          avatar_path: null,
          created_at: fixtureUser.created_at,
          updated_at: fixtureUser.updated_at,
        }),
      });
      return;
    }

    if (path === "/rest/v1/cases") {
      await fulfillCases(route, url, headers);
      return;
    }

    if (path === "/rest/v1/case_audit_events") {
      await route.fulfill({ status: 200, headers, body: "[]" });
      return;
    }

    if (path.startsWith("/storage/v1/object/")) {
      await route.fulfill({
        status: 404,
        headers,
        body: JSON.stringify({
          statusCode: "404",
          error: "Object not found",
          message: "Object not found",
        }),
      });
      return;
    }

    unexpectedRequests.push(`${method} ${path}`);
    await route.fulfill({
      status: 501,
      headers,
      body: JSON.stringify({ message: "Unexpected request in simulated Supabase fixture." }),
    });
  };
  await page.route("**/auth/v1/**", handleSupabaseRequest);
  await page.route("**/rest/v1/**", handleSupabaseRequest);
  await page.route("**/storage/v1/**", handleSupabaseRequest);
  await page.addInitScript(
    ({ storageKey, session }) => {
      window.localStorage.setItem(storageKey, JSON.stringify(session));
    },
    {
      storageKey: `sb-${supabaseUrl.hostname.split(".")[0]}-auth-token`,
      session: {
        access_token: userToken,
        refresh_token: "test-only-refresh-token",
        token_type: "bearer",
        expires_in: 3600,
        expires_at: sessionExpiresAt,
        user,
      },
    },
  );

  return {
    cases: fixtureCases,
    mockedRequests,
    unexpectedRequests,
  };
}

function createUnsignedFixtureToken(): string {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const expiresAt = Math.floor(Date.now() / 1000) + 3600;
  return [
    encode({ alg: "HS256", typ: "JWT" }),
    encode({
      aud: "authenticated",
      exp: expiresAt,
      iat: expiresAt - 3600,
      role: "authenticated",
      sub: FIXTURE_USER_ID,
      app_metadata: { role: "ANALYST" },
    }),
    "test-only-unsigned-fixture-signature",
  ].join(".");
}

async function fulfillCases(route: Route, url: URL, headers: Record<string, string>) {
  const statusFilter = url.searchParams.get("status")?.replace(/^eq\./, "");
  const titleFilter = url.searchParams.get("title")?.replace(/^ilike\./, "");
  const caseIdFilter = url.searchParams.get("id")?.replace(/^eq\./, "");
  let rows = fixtureCases.filter((item) => {
    if (statusFilter && item.status !== statusFilter) return false;
    if (
      titleFilter &&
      !item.title.toLowerCase().includes(titleFilter.replaceAll("%", "").toLowerCase())
    )
      return false;
    if (caseIdFilter && item.id !== caseIdFilter) return false;
    return true;
  });

  if (route.request().method() === "HEAD") {
    await route.fulfill({
      status: 200,
      headers: { ...headers, "content-range": `0-0/${rows.length}` },
      body: "",
    });
    return;
  }

  const range = route.request().headers().range;
  const [rangeStart, rangeEnd] = range ? range.split("-").map(Number) : [];
  const start = Number(url.searchParams.get("offset") ?? rangeStart ?? 0);
  const limit = Number(
    url.searchParams.get("limit") ?? (Number.isFinite(rangeEnd) ? rangeEnd - start + 1 : 12),
  );
  const count = rows.length;
  rows = rows.slice(start, start + limit);
  const last = rows.length ? start + rows.length - 1 : start;
  const contentRange = `${last < start ? "*" : `${start}-${last}`}/${count}`;

  await route.fulfill({
    status: 200,
    headers: { ...headers, "content-range": contentRange },
    body: JSON.stringify(rows),
  });
}
