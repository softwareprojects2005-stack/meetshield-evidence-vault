import { describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start/server-entry", () => ({
  default: {
    fetch: vi.fn(async () => {
      return new Response("<html><head></head><body><script>window.__ok=1</script></body></html>", {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }),
  },
}));

describe("server security headers and permissions policy", () => {
  it("authorizes same-origin camera, microphone, and display-capture while keeping CSP and geolocation strict", async () => {
    const server = await import("@/server");
    const response = await server.default.fetch(new Request("http://127.0.0.1:4179/"), {}, {});

    expect(response.status).toBe(200);
    expect(response.headers.get("permissions-policy")).toBe(
      "camera=(self), microphone=(self), display-capture=(self), geolocation=()",
    );
    expect(response.headers.get("x-frame-options")).toBe("DENY");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");

    const csp = response.headers.get("content-security-policy") ?? "";
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("worker-src 'self' blob:");
    expect(csp).toContain("media-src 'self' blob:");
    const scriptDirective = csp
      .split(";")
      .find((part) => part.trim().startsWith("script-src"))
      ?.trim();
    expect(scriptDirective).toBeDefined();
    expect(scriptDirective).not.toContain("'unsafe-inline'");
    expect(scriptDirective).toMatch(/^script-src 'self' 'wasm-unsafe-eval' 'nonce-[a-f0-9]+'$/);

    const html = await response.text();
    expect(html).toMatch(/<script nonce="[a-f0-9]+">window\.__ok=1<\/script>/);
  });

  it("includes Supabase origins from Cloudflare Worker env bindings in CSP connect-src", async () => {
    const server = await import("@/server");
    const response = await server.default.fetch(
      new Request("http://127.0.0.1:4179/"),
      { SUPABASE_URL: "https://worker-binding.supabase.co" },
      {},
    );

    const csp = response.headers.get("content-security-policy") ?? "";
    expect(csp).toContain("https://worker-binding.supabase.co");
  });
});
