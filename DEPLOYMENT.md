# MeetShield deployment handoff

This handoff describes the repository's locally verified deployment preparation. It does not authorize provisioning, deployment, database changes, secret changes, or credential use.

## Recommended target

Deploy a Nitro/TanStack Start server build through a platform compatible with the existing Node/edge worker entry and HTTPS. The repository currently supplies a production server wrapper for TanStack Start and a Cloudflare-targeted Nitro build by the configured Vite integration. Confirm the selected host supports the required worker, WASM, model, Web Worker, SSR, CSP nonce, and callback behavior before release.

Lovable Cloud/Supabase is the existing account and auth integration. The hosting target must remain compatible with the configured Supabase URL and exact OAuth redirect origins. Cloud provisioning and deployment remain external until the project owner confirms resource and credit availability.

## Build

```sh
npm ci
npm run build
npm run preview
```

The build creates `.output/`. The preview command is local verification only and is not evidence of production Cloud configuration.

## Environment variables

Set public runtime values through the selected hosting provider:

- `VITE_SUPABASE_URL`: public Supabase/Lovable Cloud project URL used by browser clients.
- `VITE_SUPABASE_PUBLISHABLE_KEY`: publishable browser key, not a service-role or secret key.
- `SUPABASE_URL`: server-side Supabase/Lovable Cloud URL. Keep aligned with the public URL.
- `SUPABASE_PUBLISHABLE_KEY`: server-side publishable key. Keep aligned with the browser key.

Do not place a Supabase service-role key, OAuth client secret, database credential, or any secret in `VITE_*` variables or browser code. Store server secrets only in the host/provider secret manager.

## Hosting and routing

- Serve all application routes with TanStack Start SSR/SPA fallback support.
- HTTPS is mandatory.
- Register every exact local and deployed callback origin, including `/auth/callback`, in Supabase Auth.
- Configure Google OAuth only if the provider, client ID, client secret, and redirect allowlist are approved.
- Serve `/mediapipe-wasm/`, `/ort-wasm/ort-wasm-simd-threaded.wasm`, and `/models/` as same-origin static assets with their original filenames and MIME types. All static assets stay under Cloudflare Workers' 25 MiB per-file limit (`community-forensics-vit-int8.onnx` `22.0 MB`, `aasist.onnx` `1.54 MB`, `ort-wasm-simd-threaded.wasm` `14.16 MB`).
- Confirm that `.task`, `.onnx`, `.wasm`, worker JavaScript, and module JavaScript are served without unexpected compression or URL rewriting.

## Security headers

The production server wrapper sets a nonce-bearing CSP and `nosniff`, `DENY` framing, strict-origin referrer, and `permissions-policy: camera=(self), microphone=(self), display-capture=(self), geolocation=()` so same-origin user-authorized live screening works without opening third-party device origins or geolocation. The CSP permits same-origin workers and local WASM/model assets plus Supabase connection origins derived from runtime configuration.

Before deploy, verify:

- HTML responses have a unique script nonce and matching nonce-bearing CSP.
- Inline theme bootstrap scripts carry the nonce.
- Worker and WASM asset requests pass CSP.
- `frame-ancestors 'none'` or equivalent is effective.
- No remote script, font, stylesheet, media, or telemetry request is unexpected.
- Supabase REST/Auth origins are the only external `connect-src` origins.

## Post-deployment smoke test

1. Open `/`, `/auth`, `/forgot-password`, and `/reset-password`.
2. Confirm the MeetShield favicon, title, theme, and no vendor-facing footer or dialog branding.
3. Complete email sign-in or the configured Google OAuth callback.
4. Open `/dashboard`, `/cases`, `/retention`, `/profile`, and `/settings`.
5. Verify denied/inaccessible case routes fail closed.
6. Analyze a synthetic local media fixture and confirm no media upload or external telemetry request.
7. Open Evidence Review and export metadata JSON and a PDF.
8. Confirm local file preview cleanup and worker termination after navigation/cancel.
9. Inspect console/network/CSP and verify no `Lovable` browser branding or editor telemetry is emitted.
10. Verify mobile layouts at 320 px and keyboard focus restoration.

## Rollback

1. Remove the failed deployment from the live traffic target.
2. Restore the previous known-good build and environment-variable set.
3. Preserve the failed build artifacts and logs locally for diagnosis.
4. Do not roll back database migrations or RLS/Storage policies from this repository.
5. Re-run the same post-deployment smoke test before returning traffic.

## Cloud-dependent blockers

No deployed RLS, Storage, review, retention, audit, or scheduled-worker behavior has been verified. The application currently fails closed for workflow writes. Review and retention persistence, scheduled expiry, trusted audit writes, and deployed denial tests require authorized Lovable Cloud/Supabase provisioning and manual operator verification.

## Final repository cleanup state

The repository no longer contains `.lovable` editor metadata, duplicate Bun package-manager metadata, or regenerable Wrangler/TanStack cache directories. Removed shadcn modules had no source or test imports; the npm lockfile is the remaining package-manager lock. The Lovable Vite/TanStack integration package remains because it configures the current TanStack Start and Nitro build pipeline. Supabase preview-session brokering remains isolated to editor-preview infrastructure and normal production authentication uses Supabase's existing browser session integration.

## Provider-reference footprint audit (2026-12-19)

The repository search found no user-facing Lovable logo, editor link, vendor footer/dialog, or branded application copy in source UI. Remaining provider-name references are technical or governance details and are retained for these reasons:

- `AGENTS.md`, `PROJECT_CONTEXT.md`, `README.md`, and `roadmap.md`: project governance, historical implementation records, and Cloud/deployment dependencies.
- `package.json`, `package-lock.json`, `vite.config.ts`, and `drizzle.config.ts`: build integration and migration-tool configuration. The Vite integration supplies the current TanStack Start/Nitro build pipeline.
- `src/integrations/supabase/previewAuthStorage.ts`: origin-restricted editor-preview session bridge; it is not the production authentication path.
- Generated `.output/public/assets/client-*.js` and `.output/server/_ssr/client-*.mjs`: the built preview-session bridge strings and compiled public auth endpoint/config are present in client/server bundles. These are runtime integration data/compatibility code, not visible UI branding; generated output is not hand-edited.
- `src/start.ts`, `src/integrations/supabase/cron-auth.ts`, `scripts/quality/changed-files.mjs`, and `tests/e2e/browser-validation.spec.ts`: implementation comments/environment-variable names, cleanup filters, and a negative test that checks the browser UI stays free of provider branding.
- `.gitignore` and `.env`: ignore/configuration references. `.env` contains local runtime configuration and was not opened, copied, or included in this audit output.
- `DEPLOYMENT.md`: this handoff documents the required build integration, existing Supabase connection, and provider-dependent deployment work.

No provider secrets or `.env` values are reproduced here. No Lovable Cloud/Supabase resource, schema, policy, secret, or deployment setting was changed or verified by this repository audit.
