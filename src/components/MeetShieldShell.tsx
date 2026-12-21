import { useEffect, useLayoutEffect, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Link, Outlet, useLocation, useNavigate, useRouter } from "@tanstack/react-router";
import {
  Activity,
  ArrowUpRight,
  ClipboardList,
  HardDrive,
  LayoutDashboard,
  LogOut,
  PanelLeft,
  Settings,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";

import { ThemeToggle } from "@/components/ThemeToggle";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { profileQueryOptions } from "@/lib/meetshield-data";
import { applyDocumentLocale, extractExtendedProfile } from "@/lib/preferences";
import { getLocalizedRoleMeta, workspaceText, type WorkspaceCopyKey } from "@/lib/workspace-copy";

const SIDEBAR_STORAGE_KEY = "meetshield.sidebar";

type NavItem = {
  to: "/dashboard" | "/cases" | "/retention" | "/profile" | "/settings";
  label: string;
  icon: LucideIcon;
};

const navGroups: {
  label: WorkspaceCopyKey;
  items: (NavItem & { label: WorkspaceCopyKey })[];
}[] = [
  {
    label: "Investigate",
    items: [
      { to: "/dashboard", label: "Overview", icon: LayoutDashboard },
      { to: "/cases", label: "Case files", icon: ClipboardList },
    ],
  },
  {
    label: "Custody",
    items: [{ to: "/retention", label: "Retention vault", icon: HardDrive }],
  },
  {
    label: "Account",
    items: [
      { to: "/profile", label: "Profile", icon: UserRound },
      { to: "/settings", label: "Settings", icon: Settings },
    ],
  },
];

const navItems = navGroups.flatMap((group) => group.items);

export function MeetShieldShell({ user }: { user: User }) {
  const { data: profile } = useSuspenseQuery(profileQueryOptions(user.id));
  const ext = extractExtendedProfile(user);
  const language = ext.preferences.language;
  const text = (key: WorkspaceCopyKey) => workspaceText(language, key);
  useLayoutEffect(() => {
    applyDocumentLocale(ext.preferences.language, ext.preferences.timezone);
  }, [ext.preferences.language, ext.preferences.timezone]);
  const roleMeta = getLocalizedRoleMeta(ext.role, language);

  const location = useLocation();
  const navigate = useNavigate();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [signingOut, setSigningOut] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    try {
      setCollapsed(window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === "collapsed");
    } catch {
      // Ignore storage restrictions.
    }
  }, []);

  function toggleCollapsed() {
    setCollapsed((current) => {
      const next = !current;
      try {
        window.localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? "collapsed" : "expanded");
      } catch {
        // Ignore storage restrictions.
      }
      return next;
    });
  }

  async function handleSignOut() {
    setSigningOut(true);
    await queryClient.cancelQueries();
    queryClient.clear();
    const { error } = await supabase.auth.signOut();
    setSigningOut(false);
    if (error) {
      toast.error(text("Sign out could not be completed. Please try again."));
      return;
    }
    await router.invalidate();
    await navigate({ to: "/auth", replace: true });
  }

  const initials = profile.display_name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");

  const sidebarWidth = collapsed ? "md:w-[84px]" : "md:w-[272px]";
  const contentOffset = collapsed ? "md:pl-[84px]" : "md:pl-[272px]";

  return (
    <div className="min-h-screen max-w-full overflow-x-hidden bg-background text-foreground">
      <a
        href="#main-content"
        className="sr-only z-[100] rounded-md bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground focus:not-sr-only focus:absolute focus:left-4 focus:top-4"
      >
        {text("Skip to main content")}
      </a>
      <aside
        className={`app-sidebar fixed inset-y-0 left-0 z-30 hidden min-h-0 flex-col border-r border-sidebar-border bg-sidebar transition-[width] duration-300 ease-out md:flex ${sidebarWidth}`}
      >
        <div
          className={`flex h-[76px] items-center border-b border-sidebar-border ${collapsed ? "justify-center px-2" : "gap-3 px-5"}`}
        >
          <Link
            to="/"
            className="flex items-center gap-3 rounded-lg transition-opacity hover:opacity-90"
            title={text("MeetShield home")}
          >
            <img
              src="/meetshield-logo.png"
              alt=""
              className="size-9 shrink-0 rounded-lg object-cover"
            />
            {!collapsed && (
              <div>
                <p className="font-semibold leading-tight tracking-wide">MeetShield</p>
                <p className="mt-1 font-mono text-[11px] uppercase text-muted-foreground">
                  {text("Evidence console")}
                </p>
              </div>
            )}
          </Link>
          {!collapsed && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="ml-auto size-8 text-muted-foreground"
              aria-label={text("Collapse sidebar")}
              title={text("Collapse sidebar")}
              onClick={toggleCollapsed}
            >
              <PanelLeft aria-hidden="true" />
            </Button>
          )}
        </div>

        <nav
          className="sidebar-scroll min-h-0 flex-1 px-3 py-5"
          aria-label={text("Main navigation")}
        >
          {collapsed && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="mb-4 size-10 w-full text-muted-foreground"
              aria-label={text("Expand sidebar")}
              title={text("Expand sidebar")}
              onClick={toggleCollapsed}
            >
              <PanelLeft aria-hidden="true" />
            </Button>
          )}
          {navGroups.map((group) => (
            <div key={group.label} className="mb-5">
              {!collapsed && (
                <p className="px-3 pb-2 font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                  {text(group.label)}
                </p>
              )}
              <div className="space-y-1">
                {group.items.map((item) => {
                  const active =
                    location.pathname === item.to ||
                    (item.to === "/cases" && location.pathname.startsWith("/cases/"));
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.to}
                      to={item.to}
                      title={text(item.label)}
                      className={`group relative flex h-11 items-center rounded-xl text-[0.95rem] transition-colors duration-200 ${
                        collapsed ? "justify-center px-0" : "gap-3 px-3"
                      } ${
                        active
                          ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground shadow-sm"
                          : "text-muted-foreground hover:bg-sidebar-accent/70 hover:text-foreground"
                      }`}
                      aria-current={active ? "page" : undefined}
                    >
                      {active && (
                        <span
                          className="absolute bottom-2 left-1 top-2 w-0.5 rounded-full bg-primary"
                          aria-hidden="true"
                        />
                      )}
                      <Icon className="size-[18px] shrink-0" aria-hidden="true" />
                      {!collapsed && <span className="truncate">{text(item.label)}</span>}
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="p-3">
          <div
            className={`rounded-xl border border-sidebar-border bg-background/60 ${collapsed ? "p-2" : "p-3"}`}
          >
            <div className={`flex items-center ${collapsed ? "justify-center" : "gap-3"}`}>
              <Avatar className="size-9 shrink-0 border border-border">
                {profile.avatar_path ? (
                  <AvatarImage src={profile.avatar_path} alt={profile.display_name} />
                ) : null}
                <AvatarFallback className="bg-secondary font-mono text-xs font-medium text-secondary-foreground">
                  {initials || "MS"}
                </AvatarFallback>
              </Avatar>
              {!collapsed && (
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[0.95rem] font-medium">{profile.display_name}</p>
                  <p className="mt-0.5 truncate font-mono text-[11px] uppercase text-primary">
                    {roleMeta.label}
                  </p>
                </div>
              )}
              {!collapsed && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-8 shrink-0 text-muted-foreground"
                  title={text("Sign out")}
                  aria-label={text("Sign out")}
                  disabled={signingOut}
                  onClick={() => void handleSignOut()}
                >
                  <LogOut aria-hidden="true" />
                </Button>
              )}
            </div>
            {collapsed && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="mt-2 size-8 w-full text-muted-foreground"
                title={text("Sign out")}
                aria-label={text("Sign out")}
                disabled={signingOut}
                onClick={() => void handleSignOut()}
              >
                <LogOut aria-hidden="true" />
              </Button>
            )}
          </div>
          {!collapsed && (
            <div className="mt-3 flex items-center justify-between px-1 font-mono text-[11px] uppercase text-muted-foreground">
              <span className="flex items-center gap-2">
                <Activity className="size-3.5 text-chart-1" aria-hidden="true" />{" "}
                {text("Local analysis")}
              </span>
              <span>v2.1</span>
            </div>
          )}
        </div>
      </aside>

      <div
        className={`min-w-0 max-w-full transition-[padding] duration-300 ease-out ${contentOffset}`}
      >
        <header className="sticky top-0 z-20 border-b border-border bg-background/95 backdrop-blur">
          <div className="flex min-h-[72px] items-center justify-between gap-2 px-3 sm:px-7 lg:px-10">
            <div className="flex min-w-0 items-center gap-2 sm:gap-3">
              <Link
                to="/"
                className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-lg md:hidden"
                aria-label={text("MeetShield home")}
              >
                <img src="/meetshield-logo.png" alt="" className="size-full object-cover" />
              </Link>
              <div className="min-w-0">
                <p className="truncate text-base font-semibold">MeetShield</p>
                <p className="truncate font-mono text-[11px] uppercase text-muted-foreground">
                  {text("Private investigations")} · {ext.preferences.timezone}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
              <span className="hidden items-center gap-2 rounded-full border border-border px-3 py-1.5 font-mono text-[11px] uppercase text-muted-foreground sm:inline-flex">
                <span className="size-1.5 rounded-full bg-chart-1" aria-hidden="true" />
                {roleMeta.label}
              </span>
              <ThemeToggle language={language} />
              <Link
                to="/profile"
                className="hidden max-w-48 truncate text-base text-muted-foreground transition-colors hover:text-foreground lg:block"
              >
                {profile.display_name}
              </Link>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="md:hidden"
                title={text("Sign out")}
                aria-label={text("Sign out")}
                disabled={signingOut}
                onClick={() => void handleSignOut()}
              >
                <LogOut aria-hidden="true" />
              </Button>
              <Link
                to="/cases"
                className="hidden items-center gap-1 text-sm text-primary hover:underline sm:inline-flex"
              >
                {text("Open cases")} <ArrowUpRight className="size-4" aria-hidden="true" />
              </Link>
            </div>
          </div>
          <nav
            className="sidebar-scroll flex w-full max-w-full overflow-x-auto border-t border-border px-1.5 py-2 md:hidden"
            aria-label={text("Mobile navigation")}
          >
            {navItems.map((item) => {
              const active =
                location.pathname === item.to ||
                (item.to === "/cases" && location.pathname.startsWith("/cases/"));
              const Icon = item.icon;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  className={`flex min-h-11 w-max shrink-0 items-center justify-center gap-1.5 rounded-lg px-2.5 text-sm transition-colors ${
                    active
                      ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                  aria-current={active ? "page" : undefined}
                >
                  <Icon className="size-4" aria-hidden="true" />
                  <span>{text(item.label)}</span>
                </Link>
              );
            })}
          </nav>
        </header>

        <main
          id="main-content"
          tabIndex={-1}
          className="mx-auto w-full min-w-0 max-w-[1440px] overflow-x-hidden px-4 py-8 sm:px-8 sm:py-10 lg:px-12 lg:py-12"
        >
          <div key={location.pathname} className="page-enter">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
