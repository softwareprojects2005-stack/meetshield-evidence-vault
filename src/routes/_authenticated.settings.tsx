import { useEffect, useState, type FormEvent } from "react";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { LoaderCircle, LockKeyhole, ShieldCheck, UserRound } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { profileQueryOptions, updateDisplayName } from "@/lib/meetshield-data";

export const Route = createFileRoute("/_authenticated/settings")({
  head: () => ({
    meta: [
      { title: "Account profile | MeetShield" },
      { name: "description", content: "Manage your MeetShield investigator profile and privacy preferences." },
      { property: "og:title", content: "Account profile | MeetShield" },
      { property: "og:description", content: "Manage your MeetShield investigator profile and privacy preferences." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(profileQueryOptions(context.currentUser.id)),
  component: AccountPage,
});

function AccountPage() {
  const { currentUser } = Route.useRouteContext();
  const { data: profile } = useSuspenseQuery(profileQueryOptions(currentUser.id));
  const queryClient = useQueryClient();
  const [displayName, setDisplayName] = useState(profile.display_name);
  const [saving, setSaving] = useState(false);

  useEffect(() => setDisplayName(profile.display_name), [profile.display_name]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!displayName.trim()) {
      toast.error("Enter a display name to continue.");
      return;
    }
    setSaving(true);
    try {
      const updatedProfile = await updateDisplayName(currentUser.id, displayName);
      queryClient.setQueryData(profileQueryOptions(currentUser.id).queryKey, updatedProfile);
      toast.success("Profile updated.");
    } catch {
      toast.error("The profile could not be updated. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-8">
      <div>
        <p className="font-mono text-[10px] uppercase text-primary">Workspace / Account</p>
        <h1 className="mt-2 text-3xl font-semibold">Account profile</h1>
        <p className="mt-2 text-sm text-muted-foreground">Manage the investigator details attached to your case activity.</p>
      </div>

      <section className="grid gap-8 border-y border-border py-7 lg:grid-cols-[220px_minmax(0,1fr)]">
        <div>
          <div className="flex size-12 items-center justify-center rounded-md border border-border bg-card text-primary">
            <UserRound className="size-5" aria-hidden="true" />
          </div>
          <h2 className="mt-4 text-base font-semibold">Investigator details</h2>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">Your name appears beside recorded case activity.</p>
        </div>
        <form className="max-w-xl space-y-5" onSubmit={(event) => void handleSubmit(event)}>
          <div className="space-y-2">
            <Label htmlFor="profile-name">Display name</Label>
            <Input id="profile-name" value={displayName} maxLength={80} required onChange={(event) => setDisplayName(event.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="profile-email">Sign-in email</Label>
            <Input id="profile-email" type="email" value={currentUser.email ?? ""} readOnly aria-readonly="true" />
            <p className="text-xs text-muted-foreground">Email changes are managed through account verification.</p>
          </div>
          <Button type="submit" disabled={saving || displayName.trim() === profile.display_name}>
            {saving && <LoaderCircle className="animate-spin" aria-hidden="true" />}
            Save profile
          </Button>
        </form>
      </section>

      <section className="grid gap-8 border-b border-border pb-7 lg:grid-cols-[220px_minmax(0,1fr)]">
        <div>
          <div className="flex size-12 items-center justify-center rounded-md border border-border bg-card text-chart-1">
            <LockKeyhole className="size-5" aria-hidden="true" />
          </div>
          <h2 className="mt-4 text-base font-semibold">Evidence privacy</h2>
        </div>
        <div className="max-w-2xl">
          <div className="flex items-start gap-3">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            <div>
              <p className="text-sm font-medium">Private by default</p>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">Case files are account-scoped. The evidence vault is private and grants access only when a file belongs to one of your cases.</p>
            </div>
          </div>
          <p className="mt-4 border-l-2 border-chart-2/70 pl-4 text-xs leading-5 text-muted-foreground">No meeting media is uploaded by the dashboard or case list.</p>
        </div>
      </section>
    </div>
  );
}