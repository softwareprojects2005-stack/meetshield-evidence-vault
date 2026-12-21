import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  HeadContent,
  Link,
  Outlet,
  Scripts,
  createRootRouteWithContext,
  useLocation,
  useRouter,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { AlertTriangle, ArrowLeft, Home, RefreshCw, ShieldAlert } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { AppSplash } from "@/components/AppSplash";
import { Toaster } from "@/components/ui/sonner";
import { supabase } from "@/integrations/supabase/client";
import { AUTH_USER_QUERY_KEY } from "@/lib/auth-profile";
import { reportApplicationError } from "@/lib/application-error-reporting";
import { ThemeProvider } from "@/lib/theme";
import { applyDocumentLocale, getStoredPublicLanguage } from "@/lib/preferences";

const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem('meetshield.theme')||'dark';var r=t==='system'?(window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):t;var d=document.documentElement;d.classList.remove('light','dark');d.classList.add(r==='light'?'light':'dark');d.style.colorScheme=r==='light'?'light':'dark';var l=localStorage.getItem('meetshield.publicLanguage');d.lang=l==='es'?'es':'en';}catch(e){}})();`;

function fallbackTitleForPathname(pathname: string): string {
  const clean = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (clean === "/") return "MeetShield";
  if (clean === "/auth") return "Login | MeetShield";
  if (clean === "/auth/callback") return "Sign In | MeetShield";
  if (clean === "/forgot-password") return "Forgot Password | MeetShield";
  if (clean === "/reset-password") return "Reset Password | MeetShield";
  if (clean === "/dashboard") return "Dashboard | MeetShield";
  if (clean === "/cases") return "Case Files | MeetShield";
  if (clean.startsWith("/cases/")) return "Case Record | MeetShield";
  if (clean === "/retention") return "Evidence Vault | MeetShield";
  if (clean === "/profile") return "Profile | MeetShield";
  if (clean === "/settings") return "Settings | MeetShield";
  return "Page Not Found | MeetShield";
}

function NotFoundComponent() {
  useEffect(() => {
    document.title = "Page Not Found | MeetShield";
  }, []);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md rounded-xl border border-border bg-card p-8 text-center shadow-lg">
        <div className="mx-auto flex size-12 items-center justify-center rounded-lg border border-border bg-muted text-primary">
          <ShieldAlert className="size-6" aria-hidden="true" />
        </div>
        <p className="mt-5 font-mono text-xs uppercase tracking-widest text-muted-foreground">
          Error 404
        </p>
        <h1 className="mt-2 text-2xl font-semibold text-foreground">Record or page not found</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          The page or case record you requested does not exist, has been purged under retention
          policy, or requires authorization.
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
    document.title = "Application Error | MeetShield";
    reportApplicationError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md rounded-xl border border-destructive/30 bg-card p-8 text-center shadow-lg">
        <div className="mx-auto flex size-12 items-center justify-center rounded-lg bg-destructive/10 text-destructive">
          <AlertTriangle className="size-6" aria-hidden="true" />
        </div>
        <p className="mt-5 font-mono text-xs uppercase tracking-widest text-destructive">
          Runtime exception
        </p>
        <h1 className="mt-2 text-xl font-semibold tracking-tight text-foreground">
          This page didn't load cleanly
        </h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          An unexpected error interrupted rendering. Your case records and local evidence remain
          safe.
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
      { title: "Vault | MeetShield" },
      {
        name: "description",
        content:
          "On-device exploratory media measurements, human review workflows, retention controls, and branded PDF case reports.",
      },
      { name: "author", content: "MeetShield" },
      { property: "og:title", content: "MeetShield | On-Device Media Review & Case Vault" },
      {
        property: "og:description",
        content:
          "On-device exploratory media measurements, human review workflows, retention controls, and branded PDF case reports.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "icon", href: "/favicon.ico", sizes: "any" },
      { rel: "icon", href: "/meetshield-favicon.png", type: "image/png" },
      { rel: "apple-touch-icon", href: "/meetshield-favicon.png" },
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
        <script suppressHydrationWarning dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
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
  const pathname = useLocation({ select: (location) => location.pathname });
  const [bootReady, setBootReady] = useState(false);

  useEffect(() => {
    if (pathname === "/") {
      document.title = "MeetShield";
    } else if (
      !document.title ||
      document.title === "MeetShield" ||
      !document.title.endsWith("| MeetShield")
    ) {
      document.title = fallbackTitleForPathname(pathname);
    }
  }, [pathname]);

  useEffect(() => {
    setBootReady(true);

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event !== "SIGNED_IN" && event !== "SIGNED_OUT" && event !== "USER_UPDATED") return;
      if (event === "SIGNED_OUT") {
        queryClient.removeQueries({ queryKey: ["meetshield"] });
      } else if (session?.user) {
        queryClient.setQueryData(AUTH_USER_QUERY_KEY, session.user);
        void queryClient.invalidateQueries({
          queryKey: ["meetshield"],
          predicate: (query) => query.queryKey[1] !== "auth-user",
        });
      }
      void router.invalidate();
    });
    return () => {
      subscription.unsubscribe();
    };
  }, [queryClient, router]);

  useEffect(() => {
    if (
      pathname === "/" ||
      pathname === "/auth" ||
      pathname.startsWith("/auth/callback") ||
      pathname === "/forgot-password" ||
      pathname === "/reset-password"
    ) {
      applyDocumentLocale(getStoredPublicLanguage(), "UTC");
    }
  }, [pathname]);

  return (
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <AppSplash ready={bootReady || pathname.startsWith("/auth")} />
        <Toaster position="top-right" richColors closeButton />
        <Outlet />
      </QueryClientProvider>
    </ThemeProvider>
  );
}
