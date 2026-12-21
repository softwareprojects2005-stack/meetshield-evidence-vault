import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

function createScriptNonce(): string {
  return crypto.randomUUID().replaceAll("-", "");
}

function configuredSupabaseOrigins(workerEnv?: unknown): string[] {
  const origins = new Set<string>();
  const envObj =
    typeof workerEnv === "object" && workerEnv !== null
      ? (workerEnv as Record<string, unknown>)
      : null;
  const metaEnv =
    typeof import.meta !== "undefined" &&
    typeof import.meta.env === "object" &&
    import.meta.env !== null
      ? (import.meta.env as Record<string, unknown>)
      : null;
  const candidates = [
    process.env["SUPABASE_URL"],
    process.env["VITE_SUPABASE_URL"],
    typeof envObj?.["SUPABASE_URL"] === "string" ? envObj["SUPABASE_URL"] : undefined,
    typeof envObj?.["VITE_SUPABASE_URL"] === "string" ? envObj["VITE_SUPABASE_URL"] : undefined,
    typeof metaEnv?.["VITE_SUPABASE_URL"] === "string" ? metaEnv["VITE_SUPABASE_URL"] : undefined,
  ];
  for (const value of candidates) {
    if (!value) continue;
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") {
      throw new Error("Supabase URL must use HTTP or HTTPS.");
    }
    origins.add(url.origin);
  }
  return [...origins];
}

async function withSecurityHeaders(response: Response, workerEnv?: unknown): Promise<Response> {
  const headers = new Headers(response.headers);
  const isHtml = headers.get("content-type")?.includes("text/html") ?? false;
  const scriptNonce = isHtml ? createScriptNonce() : null;
  if (!headers.has("x-content-type-options")) headers.set("x-content-type-options", "nosniff");
  if (!headers.has("x-frame-options")) headers.set("x-frame-options", "DENY");
  if (!headers.has("referrer-policy"))
    headers.set("referrer-policy", "strict-origin-when-cross-origin");
  if (!headers.has("permissions-policy")) {
    headers.set(
      "permissions-policy",
      "camera=(self), microphone=(self), display-capture=(self), geolocation=()",
    );
  }
  if (!headers.has("content-security-policy")) {
    headers.set(
      "content-security-policy",
      [
        "default-src 'self'",
        "base-uri 'none'",
        "frame-ancestors 'none'",
        "object-src 'none'",
        scriptNonce
          ? `script-src 'self' 'wasm-unsafe-eval' 'nonce-${scriptNonce}'`
          : "script-src 'self' 'wasm-unsafe-eval'",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "font-src 'self' https://fonts.gstatic.com data:",
        `connect-src 'self' blob: data: ${configuredSupabaseOrigins(workerEnv).join(" ")}`.trim(),
        "media-src 'self' blob:",
        "worker-src 'self' blob:",
      ].join("; "),
    );
  }
  let body: BodyInit | null = response.body;
  if (isHtml && scriptNonce) {
    const html = await response.clone().text();
    body = html.replaceAll("<script", `<script nonce="${scriptNonce}"`);
  }
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

// Hosting compresses every response at the edge. Never compress a body (gzip, brotli,
// CompressionStream) or set content-encoding here or in a server route: the body gets encoded
// twice and renders garbled.
export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      const normalized = await normalizeCatastrophicSsrResponse(response);
      return await withSecurityHeaders(normalized, env);
    } catch (error) {
      console.error(error);
      return await withSecurityHeaders(
        new Response(renderErrorPage(), {
          status: 500,
          headers: { "content-type": "text/html; charset=utf-8" },
        }),
        env,
      );
    }
  },
};
