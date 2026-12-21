import { useEffect } from "react";
import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  BadgeCheck,
  Bell,
  Building2,
  CalendarDays,
  Globe2,
  Mail,
  Pencil,
  Phone,
  ShieldCheck,
} from "lucide-react";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { profileQueryOptions } from "@/lib/meetshield-data";
import { LANGUAGE_OPTIONS, extractExtendedProfile, formatTimestamp } from "@/lib/preferences";
import { getLocalizedRoleMeta, workspaceText, type WorkspaceCopyKey } from "@/lib/workspace-copy";

export const Route = createFileRoute("/_authenticated/profile")({
  head: () => ({
    meta: [
      { title: "Profile | MeetShield" },
      {
        name: "description",
        content: "View your MeetShield investigator profile, role, and preferences.",
      },
    ],
  }),
  loader: ({ context }) =>
    context.queryClient.ensureQueryData(profileQueryOptions(context.currentUser.id)),
  component: ProfileViewPage,
});

function ProfileViewPage() {
  const { currentUser } = Route.useRouteContext();
  const { data: profile } = useSuspenseQuery(profileQueryOptions(currentUser.id));
  const ext = extractExtendedProfile(currentUser);
  const language = ext.preferences.language;
  const text = (key: WorkspaceCopyKey, values?: Record<string, string | number>) =>
    workspaceText(language, key, values);
  const roleMeta = getLocalizedRoleMeta(ext.role, language);
  useEffect(() => {
    document.title = `${workspaceText(language, "Profile")} | MeetShield`;
  }, [language]);
  const langLabel =
    LANGUAGE_OPTIONS.find((item) => item.value === ext.preferences.language)?.label ??
    ext.preferences.language;

  const initials = profile.display_name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");
  const alertItems: [WorkspaceCopyKey, boolean][] = [
    ["Case status changes", ext.preferences.notifications.caseStatusChanges],
    ["High-risk forensic alerts", ext.preferences.notifications.highRiskAlerts],
    ["Retention expiry warnings", ext.preferences.notifications.retentionExpiryWarnings],
    ["Review escalations", ext.preferences.notifications.reviewEscalations],
  ];

  return (
    <div className="space-y-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="font-mono text-[10px] uppercase text-primary">
            {text("Workspace / Profile view")}
          </p>
          <h1 className="mt-2 text-3xl font-semibold">{text("Investigator profile")}</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {text(
              "Identity and reporting metadata attached to your forensic reviews and exported PDF dossiers.",
            )}
          </p>
        </div>
        <Button asChild>
          <Link to="/settings">
            <Pencil className="size-4" aria-hidden="true" /> {text("Edit profile & settings")}
          </Link>
        </Button>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
        <section className="rounded-xl border border-border bg-card p-6 sm:p-8">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
            <Avatar className="size-20 border border-border">
              {profile.avatar_path ? (
                <AvatarImage src={profile.avatar_path} alt={profile.display_name} />
              ) : null}
              <AvatarFallback className="bg-secondary font-mono text-xl font-semibold">
                {initials || "MS"}
              </AvatarFallback>
            </Avatar>
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="text-2xl font-semibold">{profile.display_name}</h2>
                <Badge variant="outline" className={roleMeta.badgeClass}>
                  {roleMeta.label}
                </Badge>
              </div>
              <p className="mt-1 text-sm text-muted-foreground">
                {ext.jobTitle || text("Digital Media & Meeting Forensics Investigator")}
              </p>
              <p className="mt-2 inline-flex items-center gap-1.5 font-mono text-xs text-primary">
                <BadgeCheck className="size-3.5" aria-hidden="true" />
                {text("Badge ID: {id}", { id: ext.badgeId })}
              </p>
            </div>
          </div>

          <div className="mt-6 border-t border-border pt-6">
            <h3 className="font-mono text-[10px] uppercase text-muted-foreground">
              {text("Investigator bio")}
            </h3>
            <p className="mt-2 text-sm leading-6 text-foreground/90">
              {ext.bio ||
                text(
                  "No investigator bio added yet. Add your credentials in Account settings to include them on exported PDF reports.",
                )}
            </p>
          </div>

          <dl className="mt-6 grid gap-4 border-t border-border pt-6 sm:grid-cols-2">
            <div className="flex items-start gap-3">
              <Mail className="mt-0.5 size-4 text-muted-foreground" aria-hidden="true" />
              <div>
                <dt className="font-mono text-[10px] uppercase text-muted-foreground">
                  {text("Verified email")}
                </dt>
                <dd className="mt-1 text-sm">{currentUser.email}</dd>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <Building2 className="mt-0.5 size-4 text-muted-foreground" aria-hidden="true" />
              <div>
                <dt className="font-mono text-[10px] uppercase text-muted-foreground">
                  {text("Organization / Dept")}
                </dt>
                <dd className="mt-1 text-sm">
                  {[ext.organization, ext.department].filter(Boolean).join(" · ") ||
                    text("Not specified")}
                </dd>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <Phone className="mt-0.5 size-4 text-muted-foreground" aria-hidden="true" />
              <div>
                <dt className="font-mono text-[10px] uppercase text-muted-foreground">
                  {text("Contact phone")}
                </dt>
                <dd className="mt-1 text-sm">{ext.phone || "Not specified"}</dd>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <CalendarDays className="mt-0.5 size-4 text-muted-foreground" aria-hidden="true" />
              <div>
                <dt className="font-mono text-[10px] uppercase text-muted-foreground">
                  {text("Member since")}
                </dt>
                <dd className="mt-1 text-sm">
                  {formatTimestamp(profile.created_at, {
                    language: ext.preferences.language,
                    timezone: ext.preferences.timezone,
                    includeTime: false,
                  })}
                </dd>
              </div>
            </div>
          </dl>
        </section>

        <aside className="space-y-6">
          <div className="rounded-xl border border-border bg-card p-6">
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <Globe2 className="size-4 text-primary" aria-hidden="true" />{" "}
              {text("Active preferences")}
            </h3>
            <dl className="mt-4 space-y-3 text-sm">
              <div className="flex items-center justify-between border-b border-border pb-2.5">
                <dt className="text-muted-foreground">{text("Theme")}</dt>
                <dd className="font-mono text-xs uppercase">{ext.preferences.theme}</dd>
              </div>
              <div className="flex items-center justify-between border-b border-border pb-2.5">
                <dt className="text-muted-foreground">{text("Language")}</dt>
                <dd>{langLabel}</dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-muted-foreground">{text("Timezone")}</dt>
                <dd className="font-mono text-xs">{ext.preferences.timezone}</dd>
              </div>
            </dl>
          </div>

          <div className="rounded-xl border border-border bg-card p-6">
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <Bell className="size-4 text-primary" aria-hidden="true" />{" "}
              {text("Alert subscriptions")}
            </h3>
            <ul className="mt-4 space-y-2.5 text-xs">
              {alertItems.map(([label, enabled]) => (
                <li key={String(label)} className="flex items-center justify-between">
                  <span className="text-muted-foreground">{text(label)}</span>
                  <span
                    className={`font-mono uppercase ${enabled ? "text-chart-1" : "text-muted-foreground"}`}
                  >
                    {text(enabled ? "Enabled" : "Muted")}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <div className="flex items-start gap-3 rounded-xl border border-border bg-card p-5">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            <p className="text-xs leading-5 text-muted-foreground">{roleMeta.description}</p>
          </div>
        </aside>
      </div>
    </div>
  );
}
