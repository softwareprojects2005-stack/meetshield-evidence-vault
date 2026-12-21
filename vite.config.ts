// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// Never set ssr.external or resolve.external: the Worker has no runtime module resolution, so
// the build fails. Never add compression (compressPublicAssets, vite-plugin-compression):
// hosting already compresses at the edge.
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";

export default defineConfig({
  vite: {
    optimizeDeps: {
      // Pre-bundle lazily loaded panel and worker dependencies so Vite dev does not
      // trigger mid-analysis full page reloads when they are first imported.
      include: [
        "react",
        "react-dom",
        "react-dom/client",
        "@mediapipe/tasks-vision",
        "@radix-ui/react-alert-dialog",
        "@radix-ui/react-avatar",
        "@radix-ui/react-dialog",
        "@radix-ui/react-dropdown-menu",
        "@radix-ui/react-label",
        "@radix-ui/react-progress",
        "@radix-ui/react-select",
        "@radix-ui/react-slider",
        "@radix-ui/react-switch",
        "@radix-ui/react-tabs",
        "@supabase/supabase-js",
        "@tanstack/react-query",
        "@tanstack/react-router",
        "@tanstack/router-core",
        "@tanstack/router-core/ssr/client",
        "@tanstack/start-fn-stubs",
        "cookie-es",
        "jspdf",
        "lucide-react",
        "recharts",
        "seroval",
        "seroval-plugins",
        "seroval-plugins/web",
        "sonner",
        "zod",
      ],
    },
    server: {
      warmup: {
        // Prime the route graph before the first browser navigation. Cold client
        // transforms otherwise delay React hydration behind the startup splash.
        clientFiles: ["./src/routes/**/*.tsx"],
      },
      watch: {
        ignored: [
          "**/test-results/**",
          "**/playwright-report/**",
          "**/.output/**",
          "**/.nitro/**",
          "**/.wrangler/**",
        ],
      },
    },
  },
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
});
