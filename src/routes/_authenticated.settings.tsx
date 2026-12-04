import { lazy, Suspense, useEffect, useState, type FormEvent } from "react";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import {
  Bell,
  Camera,
  CheckCircle2,
  Globe2,
  KeyRound,
  LoaderCircle,
  LockKeyhole,
  Mail,
  Palette,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserRound,
} from "lucide-react";
import { toast } from "sonner";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { profileQueryOptions, saveExtendedProfile, updateAvatarPath } from "@/lib/meetshield-data";
import {
  COMMON_TIMEZONES,
  LANGUAGE_OPTIONS,
  detectLocalTimezone,
  extractExtendedProfile,
  formatTimestamp,
  type SupportedLanguage,
} from "@/lib/preferences";
import { USER_ROLES, getRoleMeta, hasPermission, type Permission, type UserRole } from "@/lib/rbac";
import { useTheme, type ThemeMode } from "@/lib/theme";

const AvatarCropDialog = lazy(() =>
  import("@/components/AvatarCropDialog").then((m) => ({ default: m.AvatarCropDialog })),
);

const PERMISSION_LABELS: { key: Permission; label: string }[] = [
  { key: "case:create", label: "Create & edit case records" },
  { key: "analysis:run", label: "Execute browser forensic scans" },
  { key: "review:flag", label: "Flag cases for inspection" },
  { key: "review:decide", label: "Finalize Approve / Reject / Escalate decisions" },
  { key: "retention:manage", label: "Modify retention & Legal Hold policies" },
  { key: "media:delete", label: "Purge retained evidence blobs" },
  { key: "report:export", label: "Generate & download PDF dossiers" },
];

export const Route = createFileRoute("/_authenticated/settings")({
  head: () => ({
    meta: [
      { title: "Account settings | MeetShield" },
      { name: "description", content: "Manage your MeetShield investigator profile, role, preferences, and security." },
      { property: "og:title", content: "Account settings | MeetShield" },
      { property: "og:description", content: "Manage your MeetShield investigator profile, role, preferences, and security." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(profileQueryOptions(context.currentUser.id)),
  component: AccountSettingsPage,
});

function AccountSettingsPage() {
  const { currentUser } = Route.useRouteContext();
  const { data: profile } = useSuspenseQuery(profileQueryOptions(currentUser.id));
  const queryClient = useQueryClient();
  const router = useRouter();
  const { setTheme } = useTheme();

  const initialExt = extractExtendedProfile(currentUser);
  const [activeTab, setActiveTab] = useState("edit");
  const [cropOpen, setCropOpen] = useState(false);

  // Profile fields
  const [displayName, setDisplayName] = useState(profile.display_name);
  const [role, setRole] = useState<UserRole>(initialExt.role);
  const [jobTitle, setJobTitle] = useState(initialExt.jobTitle);
  const [department, setDepartment] = useState(initialExt.department);
  const [organization, setOrganization] = useState(initialExt.organization);
  const [phone, setPhone] = useState(initialExt.phone);
  const [bio, setBio] = useState(initialExt.bio);

  // Preferences
  const [prefTheme, setPrefTheme] = useState<ThemeMode>(initialExt.preferences.theme);
  const [language, setLanguage] = useState<SupportedLanguage>(initialExt.preferences.language);
  const [timezone, setTimezone] = useState(initialExt.preferences.timezone);
  const [notifCase, setNotifCase] = useState(initialExt.preferences.notifications.caseStatusChanges);
  const [notifHighRisk, setNotifHighRisk] = useState(initialExt.preferences.notifications.highRiskAlerts);
  const [notifRetention, setNotifRetention] = useState(initialExt.preferences.notifications.retentionExpiryWarnings);
  const [notifEscalation, setNotifEscalation] = useState(initialExt.preferences.notifications.reviewEscalations);

  // Security controls
  const [newEmail, setNewEmail] = useState(currentUser.email ?? "");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingSecurity, setSavingSecurity] = useState(false);

  useEffect(() => {
    setDisplayName(profile.display_name);
  }, [profile.display_name]);

  const roleMeta = getRoleMeta(role);
  const initials = displayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");

  async function handleSaveAll(event?: FormEvent) {
    event?.preventDefault();
    if (!displayName.trim()) {
      toast.error("Display name is required.");
      return;
    }
    setSavingProfile(true);
    try {
      const result = await saveExtendedProfile(currentUser.id, {
        displayName,
        role,
        jobTitle,
        department,
        organization,
        phone,
        bio,
        preferences: {
          theme: prefTheme,
          language,
          timezone,
          notifications: {
            caseStatusChanges: notifCase,
            highRiskAlerts: notifHighRisk,
            retentionExpiryWarnings: notifRetention,
            reviewEscalations: notifEscalation,
          },
        },
      });
      setTheme(prefTheme);
      queryClient.setQueryData(profileQueryOptions(currentUser.id).queryKey, result.profile);
      await router.invalidate();
      toast.success("Profile and preferences saved.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save account settings.");
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleSaveAvatar(dataUrl: string) {
    const updated = await updateAvatarPath(currentUser.id, dataUrl);
    queryClient.setQueryData(profileQueryOptions(currentUser.id).queryKey, updated);
    toast.success("Profile photo updated.");
  }

  async function handleRemoveAvatar() {
    try {
      const updated = await updateAvatarPath(currentUser.id, null);
      queryClient.setQueryData(profileQueryOptions(currentUser.id).queryKey, updated);
      toast.success("Profile photo removed.");
    } catch {
      toast.error("Could not remove profile photo.");
    }
  }

  async function handleEmailUpdate(event: FormEvent) {
    event.preventDefault();
    const trimmed = newEmail.trim();
    if (!trimmed || trimmed === currentUser.email) {
      toast.info("Enter a new email address to request an update.");
      return;
    }
    setSavingSecurity(true);
    try {
      const { error } = await supabase.auth.updateUser({ email: trimmed });
      if (error) throw error;
      toast.success(`Verification link sent to ${trimmed}. Confirm both addresses to complete change.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not initiate email update.");
    } finally {
      setSavingSecurity(false);
    }
  }

  async function handlePasswordUpdate(event: FormEvent) {
    event.preventDefault();
    if (newPassword.length < 8) {
      toast.error("Choose a password with at least 8 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error("Passwords do not match.");
      return;
    }
    setSavingSecurity(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw error;
      setNewPassword("");
      setConfirmPassword("");
      toast.success("Password updated successfully.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update password.");
    } finally {
      setSavingSecurity(false);
    }
  }

  const timezoneList = Array.from(new Set([timezone, detectLocalTimezone(), ...COMMON_TIMEZONES]));

  return (
    <div className="space-y-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="font-mono text-[10px] uppercase text-primary">Workspace / Account</p>
          <h1 className="mt-2 text-3xl font-semibold">Account settings</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Manage your investigator identity, RBAC role, localization preferences, and security credentials.
          </p>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link to="/profile">
            <UserRound className="size-4" aria-hidden="true" /> View profile dossier
          </Link>
        </Button>
      </div>

      {/* Investigator header summary */}
      <div className="flex flex-col justify-between gap-5 rounded-xl border border-border bg-card p-6 sm:flex-row sm:items-center">
        <div className="flex items-center gap-4">
          <Avatar className="size-16 border border-border">
            {profile.avatar_path ? <AvatarImage src={profile.avatar_path} alt={displayName} /> : null}
            <AvatarFallback className="bg-secondary font-mono text-base font-semibold">
              {initials || "MS"}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate text-lg font-semibold">{displayName || "Investigator"}</h2>
              <Badge variant="outline" className={roleMeta.badgeClass}>
                {roleMeta.label}
              </Badge>
            </div>
            <p className="mt-0.5 truncate text-sm text-muted-foreground">{currentUser.email}</p>
            <p className="mt-1 font-mono text-[10px] uppercase text-muted-foreground">
              Badge {initialExt.badgeId} · Updated {formatTimestamp(profile.updated_at, { language, timezone })}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => setCropOpen(true)}>
            <Camera className="size-4" aria-hidden="true" />
            {profile.avatar_path ? "Change photo" : "Upload photo"}
          </Button>
          {profile.avatar_path && (
            <Button type="button" variant="ghost" size="sm" onClick={() => void handleRemoveAvatar()}>
              <Trash2 className="size-4 text-destructive" aria-hidden="true" />
              Remove
            </Button>
          )}
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
        <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1 bg-muted/50 p-1">
          <TabsTrigger value="edit" className="gap-2">
            <UserRound className="size-3.5" aria-hidden="true" /> Profile & Role
          </TabsTrigger>
          <TabsTrigger value="preferences" className="gap-2">
            <Palette className="size-3.5" aria-hidden="true" /> Preferences
          </TabsTrigger>
          <TabsTrigger value="security" className="gap-2">
            <LockKeyhole className="size-3.5" aria-hidden="true" /> Security & RBAC
          </TabsTrigger>
        </TabsList>

        {/* Edit Profile & Role */}
        <TabsContent value="edit" className="space-y-6">
          <form
            className="grid gap-6 rounded-xl border border-border bg-card p-6 lg:grid-cols-2"
            onSubmit={(event) => void handleSaveAll(event)}
          >
            <div className="space-y-2">
              <Label htmlFor="settings-display-name">Full / Display name</Label>
              <Input
                id="settings-display-name"
                value={displayName}
                maxLength={80}
                required
                onChange={(event) => setDisplayName(event.target.value)}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="settings-role">Workspace Role (RBAC)</Label>
              <Select value={role} onValueChange={(val) => setRole(val as UserRole)}>
                <SelectTrigger id="settings-role">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {USER_ROLES.map((r) => (
                    <SelectItem key={r} value={r}>
                      {getRoleMeta(r).label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">{roleMeta.description}</p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="settings-job-title">Job title</Label>
              <Input
                id="settings-job-title"
                value={jobTitle}
                maxLength={80}
                placeholder="e.g. Senior Trust & Safety Investigator"
                onChange={(event) => setJobTitle(event.target.value)}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="settings-department">Department / Unit</Label>
              <Input
                id="settings-department"
                value={department}
                maxLength={80}
                placeholder="e.g. Digital Forensics & Fraud"
                onChange={(event) => setDepartment(event.target.value)}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="settings-organization">Organization</Label>
              <Input
                id="settings-organization"
                value={organization}
                maxLength={100}
                placeholder="e.g. Acme Financial Corp"
                onChange={(event) => setOrganization(event.target.value)}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="settings-phone">Contact phone</Label>
              <Input
                id="settings-phone"
                type="tel"
                value={phone}
                maxLength={32}
                placeholder="+1 (555) 010-2400"
                onChange={(event) => setPhone(event.target.value)}
              />
            </div>

            <div className="space-y-2 lg:col-span-2">
              <Label htmlFor="settings-bio">Investigator bio / signature note</Label>
              <Textarea
                id="settings-bio"
                rows={3}
                maxLength={500}
                value={bio}
                placeholder="Credentials or forensic specialization attached to exported PDF reports."
                onChange={(event) => setBio(event.target.value)}
              />
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-border pt-4 lg:col-span-2">
              <Button type="submit" disabled={savingProfile}>
                {savingProfile && <LoaderCircle className="animate-spin" aria-hidden="true" />}
                Save profile changes
              </Button>
            </div>
          </form>
        </TabsContent>

        {/* Preferences */}
        <TabsContent value="preferences" className="space-y-6">
          <form
            className="space-y-6 rounded-xl border border-border bg-card p-6"
            onSubmit={(event) => void handleSaveAll(event)}
          >
            <div className="grid gap-6 md:grid-cols-3">
              <div className="space-y-2">
                <Label htmlFor="pref-theme" className="flex items-center gap-2">
                  <Palette className="size-3.5 text-primary" aria-hidden="true" /> Appearance theme
                </Label>
                <Select
                  value={prefTheme}
                  onValueChange={(val) => {
                    const next = val as ThemeMode;
                    setPrefTheme(next);
                    setTheme(next);
                  }}
                >
                  <SelectTrigger id="pref-theme">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="dark">Dark (Forensic Slate)</SelectItem>
                    <SelectItem value="light">Light (Daylight Audit)</SelectItem>
                    <SelectItem value="system">System default</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="pref-language" className="flex items-center gap-2">
                  <Globe2 className="size-3.5 text-primary" aria-hidden="true" /> Display language
                </Label>
                <Select value={language} onValueChange={(val) => setLanguage(val as SupportedLanguage)}>
                  <SelectTrigger id="pref-language">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {LANGUAGE_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="pref-timezone">Reporting timezone</Label>
                  <button
                    type="button"
                    className="text-[11px] text-primary hover:underline"
                    onClick={() => setTimezone(detectLocalTimezone())}
                  >
                    Auto-detect
                  </button>
                </div>
                <Select value={timezone} onValueChange={setTimezone}>
                  <SelectTrigger id="pref-timezone">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {timezoneList.map((tz) => (
                      <SelectItem key={tz} value={tz}>
                        {tz}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="border-t border-border pt-6">
              <h3 className="flex items-center gap-2 text-sm font-semibold">
                <Bell className="size-4 text-primary" aria-hidden="true" /> Notification alerts
              </h3>
              <p className="mt-1 text-xs text-muted-foreground">
                Control which workspace alerts appear for case lifecycle events.
              </p>

              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                {[
                  {
                    id: "notif-case",
                    label: "Case status changes",
                    desc: "Notify when cases transition to Pending Review or Closed.",
                    checked: notifCase,
                    onChange: setNotifCase,
                  },
                  {
                    id: "notif-risk",
                    label: "High-risk forensic alerts",
                    desc: "Immediate alert when confidence score drops below 60%.",
                    checked: notifHighRisk,
                    onChange: setNotifHighRisk,
                  },
                  {
                    id: "notif-retention",
                    label: "Retention expiry warnings",
                    desc: "Warn before retained case media reaches auto-expiry.",
                    checked: notifRetention,
                    onChange: setNotifRetention,
                  },
                  {
                    id: "notif-escalation",
                    label: "Review escalations",
                    desc: "Highlight cases flagged or escalated to compliance.",
                    checked: notifEscalation,
                    onChange: setNotifEscalation,
                  },
                ].map((item) => (
                  <div
                    key={item.id}
                    className="flex items-start justify-between gap-4 rounded-lg border border-border bg-background/50 p-4"
                  >
                    <div>
                      <Label htmlFor={item.id} className="text-sm font-medium">
                        {item.label}
                      </Label>
                      <p className="mt-1 text-xs text-muted-foreground">{item.desc}</p>
                    </div>
                    <Switch id={item.id} checked={item.checked} onCheckedChange={item.onChange} />
                  </div>
                ))}
              </div>
            </div>

            <div className="flex justify-end border-t border-border pt-4">
              <Button type="submit" disabled={savingProfile}>
                {savingProfile && <LoaderCircle className="animate-spin" aria-hidden="true" />}
                Save preferences
              </Button>
            </div>
          </form>
        </TabsContent>

        {/* Security & RBAC */}
        <TabsContent value="security" className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-2">
            <form
              className="space-y-4 rounded-xl border border-border bg-card p-6"
              onSubmit={(event) => void handleEmailUpdate(event)}
            >
              <div className="flex items-center gap-2 text-primary">
                <Mail className="size-4" aria-hidden="true" />
                <h3 className="text-sm font-semibold text-foreground">Account email</h3>
              </div>
              <p className="text-xs leading-5 text-muted-foreground">
                Verified sign-in email. Changing your email sends confirmation links before switching.
              </p>
              <div className="space-y-2">
                <Label htmlFor="security-email">Email address</Label>
                <Input
                  id="security-email"
                  type="email"
                  required
                  value={newEmail}
                  onChange={(event) => setNewEmail(event.target.value)}
                />
              </div>
              <Button type="submit" variant="outline" disabled={savingSecurity || newEmail.trim() === currentUser.email}>
                Request email change
              </Button>
            </form>

            <form
              className="space-y-4 rounded-xl border border-border bg-card p-6"
              onSubmit={(event) => void handlePasswordUpdate(event)}
            >
              <div className="flex items-center gap-2 text-primary">
                <KeyRound className="size-4" aria-hidden="true" />
                <h3 className="text-sm font-semibold text-foreground">Change password</h3>
              </div>
              <div className="space-y-2">
                <Label htmlFor="security-password">New password</Label>
                <Input
                  id="security-password"
                  type="password"
                  minLength={8}
                  value={newPassword}
                  onChange={(event) => setNewPassword(event.target.value)}
                  placeholder="Minimum 8 characters"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="security-confirm">Confirm password</Label>
                <Input
                  id="security-confirm"
                  type="password"
                  minLength={8}
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  placeholder="Re-enter password"
                />
              </div>
              <Button type="submit" variant="outline" disabled={savingSecurity || !newPassword}>
                Update password
              </Button>
            </form>
          </div>

          <div className="rounded-xl border border-border bg-card p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-4">
              <div className="flex items-center gap-2">
                <UserCheck className="size-4 text-primary" aria-hidden="true" />
                <h3 className="text-sm font-semibold">Active Role Permissions ({roleMeta.label})</h3>
              </div>
              <Badge variant="outline" className={roleMeta.badgeClass}>
                RBAC Enforced
              </Badge>
            </div>
            <ul className="mt-4 grid gap-2.5 sm:grid-cols-2">
              {PERMISSION_LABELS.map((perm) => {
                const granted = hasPermission(role, perm.key);
                return (
                  <li
                    key={perm.key}
                    className={`flex items-center gap-2.5 rounded-md border px-3 py-2 text-xs ${
                      granted
                        ? "border-chart-1/25 bg-chart-1/5 text-foreground"
                        : "border-border bg-muted/20 text-muted-foreground opacity-65"
                    }`}
                  >
                    <CheckCircle2
                      className={`size-3.5 shrink-0 ${granted ? "text-chart-1" : "text-muted-foreground"}`}
                      aria-hidden="true"
                    />
                    <span>{perm.label}</span>
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="flex items-start gap-3 rounded-xl border border-border bg-card p-5">
            <ShieldCheck className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
            <div>
              <p className="text-sm font-medium">Zero-egress evidence isolation</p>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                Meeting recordings are processed locally in your browser. Only case metadata, forensic JSON manifests, and explicitly retained media artifacts stored under your private account/case folder are persisted in Lovable Cloud.
              </p>
            </div>
          </div>
        </TabsContent>
      </Tabs>

      {cropOpen && (
        <Suspense fallback={null}>
          <AvatarCropDialog
            open={cropOpen}
            onOpenChange={setCropOpen}
            onSaveCropped={handleSaveAvatar}
          />
        </Suspense>
      )}
    </div>
  );
}
