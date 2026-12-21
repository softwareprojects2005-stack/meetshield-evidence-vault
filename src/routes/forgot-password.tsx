import { useEffect, useState, type FormEvent } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, LoaderCircle } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { PublicLanguageToggle } from "@/components/PublicLanguageToggle";
import { usePublicLanguage } from "@/hooks/use-public-language";
import { workspaceText, type WorkspaceCopyKey } from "@/lib/workspace-copy";

export const Route = createFileRoute("/forgot-password")({
  head: () => ({
    meta: [
      { title: "Forgot Password | MeetShield" },
      { name: "description", content: "Request a secure password reset link for MeetShield." },
      { property: "og:title", content: "Reset access | MeetShield" },
      {
        property: "og:description",
        content: "Request a secure password reset link for MeetShield.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ForgotPasswordPage,
});

function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const [language, setLanguage] = usePublicLanguage();
  const text = (key: WorkspaceCopyKey) => workspaceText(language, key);

  useEffect(() => {
    document.title = `${workspaceText(language, "Reset Password")} | MeetShield`;
  }, [language]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setWorking(true);
    setError("");
    const { error: requestError } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    setWorking(false);
    if (requestError) {
      setError(text("The reset link could not be sent. Check the email address and try again."));
      return;
    }
    setSent(true);
  }

  return (
    <main className="auth-screen flex min-h-screen items-center justify-center bg-background px-4 py-8 text-foreground">
      <div className="fixed right-4 top-4">
        <PublicLanguageToggle language={language} onLanguageChange={setLanguage} />
      </div>
      <section className="w-full max-w-[440px] rounded-md border border-border bg-card p-6 shadow-2xl sm:p-8">
        <div className="mb-7 flex items-center gap-3">
          <img
            src="/meetshield-logo.png"
            alt=""
            className="size-10 shrink-0 rounded-md object-cover"
          />
          <div>
            <p className="font-semibold">MeetShield</p>
            <p className="mt-1 font-mono text-[10px] uppercase text-muted-foreground">
              {text("Account recovery")}
            </p>
          </div>
        </div>
        <h1 className="text-2xl font-semibold">{text("Reset your password")}</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          {text("A secure recovery link will be sent to your account email.")}
        </p>
        {error && (
          <p
            className="mt-4 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm"
            role="alert"
          >
            {error}
          </p>
        )}
        {sent ? (
          <div
            className="mt-6 rounded-md border border-primary/35 bg-primary/10 p-4 text-sm"
            role="status"
          >
            {text("If the address is registered, a recovery link is on its way.")}
          </div>
        ) : (
          <form className="mt-6 space-y-4" onSubmit={(event) => void handleSubmit(event)}>
            <div className="space-y-2">
              <Label htmlFor="recovery-email">{text("Email address")}</Label>
              <Input
                id="recovery-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </div>
            <Button className="h-11 w-full" type="submit" disabled={working}>
              {working && <LoaderCircle className="animate-spin" aria-hidden="true" />}
              {text("Send recovery link")}
            </Button>
          </form>
        )}
        <Link
          to="/auth"
          className="mt-6 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden="true" /> {text("Back to sign in")}
        </Link>
      </section>
    </main>
  );
}
