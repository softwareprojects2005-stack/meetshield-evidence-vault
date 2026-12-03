import { useEffect, useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate, useRouter } from "@tanstack/react-router";
import { ArrowLeft, LoaderCircle, ShieldCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/reset-password")({
  head: () => ({
    meta: [
      { title: "Choose a new password | MeetShield" },
      { name: "description", content: "Set a new password for your MeetShield account." },
      { property: "og:title", content: "Choose a new password | MeetShield" },
      { property: "og:description", content: "Set a new password for your MeetShield account." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const navigate = useNavigate();
  const router = useRouter();
  const [recoveryReady, setRecoveryReady] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const [complete, setComplete] = useState(false);

  useEffect(() => {
    const recoveryLink = new URLSearchParams(window.location.hash.slice(1)).get("type") === "recovery";
    setRecoveryReady(recoveryLink);
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY" && session) setRecoveryReady(true);
    });
    return () => subscription.unsubscribe();
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (!recoveryReady) {
      setError("Open this page from the recovery link sent to your email.");
      return;
    }
    if (password.length < 8 || password !== confirmation) {
      setError(password !== confirmation ? "The passwords do not match." : "Use at least 8 characters.");
      return;
    }
    setWorking(true);
    const { error: updateError } = await supabase.auth.updateUser({ password });
    setWorking(false);
    if (updateError) {
      setError("The password could not be updated. Request a new recovery link and try again.");
      return;
    }
    setComplete(true);
    await router.invalidate();
  }

  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-8">
      <section className="w-full max-w-[440px] rounded-md border border-border bg-card p-6 shadow-2xl sm:p-8">
        <div className="mb-7 flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <ShieldCheck className="size-5" aria-hidden="true" />
          </div>
          <div>
            <p className="font-semibold">MeetShield</p>
            <p className="mt-1 font-mono text-[10px] uppercase text-muted-foreground">Account recovery</p>
          </div>
        </div>
        <h1 className="text-2xl font-semibold">Choose a new password</h1>
        {complete ? (
          <div className="mt-5 rounded-md border border-chart-1/30 bg-chart-1/10 p-4 text-sm" role="status">
            Your password has been updated. <Link to="/dashboard" className="font-medium text-primary underline">Continue to your workspace</Link>.
          </div>
        ) : recoveryReady ? (
          <form className="mt-6 space-y-4" onSubmit={(event) => void handleSubmit(event)}>
            <div className="space-y-2">
              <Label htmlFor="new-password">New password</Label>
              <Input id="new-password" type="password" autoComplete="new-password" minLength={8} required value={password} onChange={(event) => setPassword(event.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="confirm-password">Confirm new password</Label>
              <Input id="confirm-password" type="password" autoComplete="new-password" minLength={8} required value={confirmation} onChange={(event) => setConfirmation(event.target.value)} />
            </div>
            {error && <p className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm" role="alert">{error}</p>}
            <Button className="h-11 w-full" type="submit" disabled={working}>
              {working && <LoaderCircle className="animate-spin" aria-hidden="true" />}
              Update password
            </Button>
          </form>
        ) : (
          <p className="mt-4 rounded-md border border-chart-3/30 bg-chart-3/10 p-4 text-sm" role="alert">
            This recovery link is missing or expired. Request a new one to continue.
          </p>
        )}
        <Link to="/auth" className="mt-6 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" aria-hidden="true" /> Back to sign in
        </Link>
      </section>
    </main>
  );
}