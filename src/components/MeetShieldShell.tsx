import { useState } from "react";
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
  Settings,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import { toast } from "sonner";

import { ThemeToggle } from "@/components/ThemeToggle";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { profileQueryOptions } from "@/lib/meetshield-data";
import { extractExtendedProfile } from "@/lib/preferences";
import { getRoleMeta } from "@/lib/rbac";

const navItems = [
  { to: "/dashboard", label: "Overview", icon: LayoutDashboard },
  { to: "/cases", label: "Case files", icon: ClipboardList },
  { to: "/retention", label: "Retention vault", icon: HardDrive },
  { to: "/profile", label: "Profile", icon: UserRound },
  { to: "/settings", label: "Settings", icon: Settings },
] as const;

export function MeetShieldShell({ user }: { user: User }) {
  const { data: profile } = useSuspenseQuery(profileQueryOptions(user.id));
  const ext = extractExtendedProfile(user);
  const roleMeta = getRoleMeta(ext.role);

  const location = useLocation();
  const navigate = useNavigate();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [signingOut, setSigningOut] = useState(false);

  async function handleSignOut() {
    setSigningOut(true);
    await queryClient.cancelQueries();
    queryClient.clear();
    const { error } = await supabase.auth.signOut();
    setSigningOut(false);
    if (error) {
      toast.error("Sign out could not be completed. Please try again.");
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

  return (
    <div className="min-h-screen bg-background text-foreground">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[252px] flex-col border-r border-sidebar-border bg-sidebar md:flex">
        <Link to="/" className="flex h-[76px] items-center gap-3 border-b border-sidebar-border px-6 transition-opacity hover:opacity-90">
          <div className="flex size-9 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <ShieldCheck className="size-5" aria-hidden="true" />
          </div>
          <div>
            <p className="font-semibold leading-tight tracking-wide">MeetShield</p>
            <p className="mt-1 font-mono text-[10px] uppercase text-muted-foreground">Evidence console</p>
          </div>
        </Link>

        <div className="px-4 pt-7">
          <p className="px-3 pb-3 font-mono text-[10px] uppercase text-muted-foreground">Workspace</p>
          <nav className="space-y-1" aria-label="Main navigation">
            {navItems.map((item) => {
              const active =
                location.pathname === item.to ||
                (item.to === "/cases" && location.pathname.startsWith("/cases/"));
              const Icon = item.icon;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  className={`flex h-10 items-center gap-3 rounded-md px-3 text-sm transition-colors ${
                    active
                      ? "bg-sidebar-accent text-sidebar-accent-foreground font-medium"
                      : "text-muted-foreground hover:bg-sidebar-accent/70 hover:text-foreground"
                  }`}
                  aria-current={active ? "page" : undefined}
                >
                  <Icon className="size-4" aria-hidden="true" />
                  <span>{item.label}</span>
                  {active && <span className="ml-auto size-1.5 rounded-full bg-primary" aria-hidden="true" />}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="mt-auto p-4">
          <div className="rounded-md border border-sidebar-border bg-background/50 p-3">
            <div className="flex items-center gap-3">
              <Avatar className="size-9 shrink-0 border border-border">
                {profile.avatar_path ? <AvatarImage src={profile.avatar_path} alt={profile.display_name} /> : null}
                <AvatarFallback className="bg-secondary font-mono text-xs font-medium text-secondary-foreground">
                  {initials || "MS"}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{profile.display_name}</p>
                <p className="mt-0.5 truncate font-mono text-[10px] uppercase text-primary">{roleMeta.label}</p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-8 shrink-0 text-muted-foreground"
                title="Sign out"
                aria-label="Sign out"
                disabled={signingOut}
                onClick={() => void handleSignOut()}
              >
                <LogOut aria-hidden="true" />
              </Button>
            </div>
          </div>
          <div className="mt-4 flex items-center justify-between px-1 font-mono text-[10px] uppercase text-muted-foreground">
            <span className="flex items-center gap-2">
              <Activity className="size-3 text-chart-1" aria-hidden="true" /> Local analysis
            </span>
            <span>v2.1</span>
          </div>
        </div>
      </aside>

      <div className="md:pl-[252px]">
        <header className="sticky top-0 z-20 border-b border-border bg-background/95 backdrop-blur">
          <div className="flex min-h-[68px] items-center justify-between gap-4 px-4 sm:px-7 lg:px-9">
            <div className="flex min-w-0 items-center gap-3">
              <Link
                to="/"
                className="flex size-9 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground md:hidden"
                aria-label="MeetShield home"
              >
                <ShieldCheck className="size-5" aria-hidden="true" />
              </Link>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold md:text-base">MeetShield</p>
                <p className="truncate font-mono text-[10px] uppercase text-muted-foreground">
                  Private investigations · {ext.preferences.timezone}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2.5">
              <span className="hidden items-center gap-2 rounded-sm border border-border px-2.5 py-1.5 font-mono text-[10px] uppercase text-muted-foreground sm:inline-flex">
                <span className="size-1.5 rounded-full bg-chart-1" aria-hidden="true" />
                {roleMeta.label}
              </span>
              <ThemeToggle />
              <Link
                to="/profile"
                className="hidden max-w-40 truncate text-sm text-muted-foreground hover:text-foreground lg:block"
              >
                {profile.display_name}
              </Link>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="md:hidden"
                title="Sign out"
                aria-label="Sign out"
                disabled={signingOut}
                onClick={() => void handleSignOut()}
              >
                <LogOut aria-hidden="true" />
              </Button>
              <Link to="/cases" className="hidden items-center gap-1 text-xs text-primary hover:underline sm:inline-flex">
                Open cases <ArrowUpRight className="size-3.5" aria-hidden="true" />
              </Link>
            </div>
          </div>
          <nav className="flex overflow-x-auto border-t border-border px-2 py-2 md:hidden" aria-label="Mobile navigation">
            {navItems.map((item) => {
              const active =
                location.pathname === item.to ||
                (item.to === "/cases" && location.pathname.startsWith("/cases/"));
              const Icon = item.icon;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  className={`flex min-h-10 shrink-0 flex-1 items-center justify-center gap-1.5 rounded-md px-2.5 text-xs ${
                    active ? "bg-sidebar-accent text-sidebar-accent-foreground font-medium" : "text-muted-foreground"
                  }`}
                  aria-current={active ? "page" : undefined}
                >
                  <Icon className="size-3.5" aria-hidden="true" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </header>

        <main className="mx-auto w-full max-w-[1500px] px-4 py-6 sm:px-7 sm:py-8 lg:px-10 lg:py-10">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
