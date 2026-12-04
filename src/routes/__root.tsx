import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { AlertTriangle, ArrowLeft, Home, RefreshCw, ShieldAlert } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { AppSplash } from "@/components/AppSplash";
import { Toaster } from "@/components/ui/sonner";
import { supabase } from "@/integrations/supabase/client";
import { reportLovableError } from "@/lib/lovable-error-reporting";
import { ThemeProvider } from "@/lib/theme";

const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem('meetshield.theme')||'dark';var r=t==='system'?(window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):t;var d=document.documentElement;d.classList.remove('light','dark');d.classList.add(r==='light'?'light':'dark');d.style.colorScheme=r==='light'?'light':'dark';}catch(e){}})();`;

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md rounded-xl border border-border bg-card p-8 text-center shadow-lg">
        <div className="mx-auto flex size-12 items-center justify-center rounded-lg border border-border bg-muted text-primary">
          <ShieldAlert className="size-6" aria-hidden="true" />
        </div>
        <p className="mt-5 font-mono text-xs uppercase tracking-widest text-muted-foreground">Error 404</p>
        <h1 className="mt-2 text-2xl font-semibold text-foreground">Record or page not found</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          The page or case record you requested does not exist, has been purged under retention policy, or requires authorization.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Link
            to="/"
            className="inline-flex items-center justify-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            <Home className="size-4" aria-hidden="true" />
            Home
          </Link>
          <Link
            to="/dashboard"
            className="inline-flex items-center justify-center gap-2 rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            Workspace
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md rounded-xl border border-destructive/30 bg-card p-8 text-center shadow-lg">
        <div className="mx-auto flex size-12 items-center justify-center rounded-lg bg-destructive/10 text-destructive">
          <AlertTriangle className="size-6" aria-hidden="true" />
        </div>
        <p className="mt-5 font-mono text-xs uppercase tracking-widest text-destructive">Runtime exception</p>
        <h1 className="mt-2 text-xl font-semibold tracking-tight text-foreground">
          This page didn't load cleanly
        </h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          An unexpected error interrupted rendering. Your case records and local evidence remain safe.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            type="button"
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            <RefreshCw className="size-4" aria-hidden="true" />
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center gap-2 rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "MeetShield | Zero-Egress Meeting Forensics & Evidence Vault" },
      {
        name: "description",
        content:
          "Browser-native meeting forensic analysis, AV-sync & rPPG coherence verification, media retention controls, and tamper-evident PDF case reports.",
      },
      { name: "author", content: "MeetShield" },
      { property: "og:title", content: "MeetShield | Zero-Egress Meeting Forensics & Evidence Vault" },
      {
        property: "og:description",
        content:
          "Browser-native meeting forensic analysis, AV-sync & rPPG coherence verification, media retention controls, and tamper-evident PDF case reports.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600&family=IBM+Plex+Sans:wght@400;500;600;700&display=swap",
      },
      { rel: "icon", href: "/favicon.ico", type: "image/x-icon" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <head>
        <HeadContent />
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-screen bg-background font-sans antialiased">
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const router = useRouter();
  const [bootReady, setBootReady] = useState(false);

  useEffect(() => {
    let active = true;
    const bootstrapAuth = async () => {
      try {
        await supabase.auth.getSession();
      } catch {
        // Proceed cleanly even if offline or unauthenticated
      } finally {
        if (active) setBootReady(true);
      }
    };
    void bootstrapAuth();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (event !== "SIGNED_IN" && event !== "SIGNED_OUT" && event !== "USER_UPDATED") return;
      void router.invalidate();
      if (event !== "SIGNED_OUT") void queryClient.invalidateQueries();
    });
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [queryClient, router]);

  return (
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <AppSplash ready={bootReady} />
        <Toaster position="top-right" richColors closeButton />
        <Outlet />
      </QueryClientProvider>
    </ThemeProvider>
  );
}
