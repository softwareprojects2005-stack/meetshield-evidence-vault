import { useEffect, useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate, useRouter } from "@tanstack/react-router";
import { ArrowLeft, ArrowRight, LoaderCircle, ShieldCheck } from "lucide-react";
import { LovableMark } from "@lovable.dev/cloud-auth-js/react";

import { ThemeToggle } from "@/components/ThemeToggle";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { lovable } from "@/integrations/lovable/index";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Sign in | MeetShield" },
      { name: "description", content: "Secure sign-in for the MeetShield investigation workspace." },
      { property: "og:title", content: "Sign in | MeetShield" },
      { property: "og:description", content: "Secure sign-in for the MeetShield investigation workspace." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: AuthPage,
});

type AuthMode = "signin" | "signup";
type SocialProvider = "google" | "lovable";

function AuthPage() {
  const navigate = useNavigate();
  const router = useRouter();
  const [mode, setMode] = useState<AuthMode>("signin");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [working, setWorking] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [confirmationSent, setConfirmationSent] = useState(false);
  const [message, setMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");

  useEffect(() => {
    let active = true;
    void supabase.auth.getUser().then(({ data }) => {
      if (!active) return;
      if (data.user) {
        void navigate({ to: "/dashboard", replace: true });
      } else {
        setCheckingSession(false);
      }
    });
    return () => {
      active = false;
    };
  }, [navigate]);

  function switchMode(nextMode: AuthMode) {
    setMode(nextMode);
    setErrorMessage("");
    setMessage("");
    setConfirmationSent(false);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setWorking(true);
    setErrorMessage("");
    setMessage("");

    try {
      if (mode === "signup") {
        if (password.length < 8) {
          setErrorMessage("Choose a password with at least 8 characters.");
          return;
        }
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            emailRedirectTo: window.location.origin,
            data: { display_name: displayName.trim() },
          },
        });
        if (error) {
          setErrorMessage("We couldn't create your account. Check your details and try again.");
          return;
        }
        if (!data.session) {
          setConfirmationSent(true);
          setMessage(`A confirmation link was sent to ${email.trim()}. Open it before signing in.`);
          return;
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (error) {
          setErrorMessage("That email and password combination could not be verified.");
          return;
        }
      }
      await router.invalidate();
      await navigate({ to: "/dashboard", replace: true });
    } catch {
      setErrorMessage("Sign-in is temporarily unavailable. Please try again.");
    } finally {
      setWorking(false);
    }
  }

  async function handleSocialSignIn(provider: SocialProvider) {
    setWorking(true);
    setErrorMessage("");
    try {
      const result = await lovable.auth.signInWithOAuth(provider, {
        redirect_uri: window.location.origin,
      });
      if (result.error) {
        setErrorMessage("That sign-in method could not be completed. Try again or use email.");
        return;
      }
      if (result.redirected) return;
      await router.invalidate();
      await navigate({ to: "/dashboard", replace: true });
    } catch {
      setErrorMessage("That sign-in method could not be completed. Try again or use email.");
    } finally {
      setWorking(false);
    }
  }

  if (checkingSession) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <LoaderCircle className="size-5 animate-spin text-primary" aria-label="Checking secure session" />
      </div>
    );
  }

  return (
    <main className="grid min-h-screen lg:grid-cols-[minmax(0,1.05fr)_minmax(420px,0.95fr)]">
      <section className="relative hidden overflow-hidden border-r border-border bg-sidebar px-10 py-12 lg:flex lg:flex-col lg:justify-between xl:px-16">
        <div className="absolute inset-y-0 right-0 w-px bg-gradient-to-b from-transparent via-primary/35 to-transparent" aria-hidden="true" />
        <div className="flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <ShieldCheck className="size-5" aria-hidden="true" />
          </div>
          <div>
            <p className="font-semibold tracking-wide">MeetShield</p>
            <p className="mt-1 font-mono text-[10px] uppercase text-muted-foreground">Forensic review workspace</p>
          </div>
        </div>
        <div className="max-w-xl py-20">
          <p className="mb-5 flex items-center gap-3 font-mono text-xs uppercase text-primary">
            <span className="h-px w-8 bg-primary" /> Secure investigator access
          </p>
          <h1 className="max-w-lg text-4xl font-semibold leading-tight xl:text-5xl">Evidence first. Human judgment always.</h1>
          <p className="mt-6 max-w-md text-base leading-7 text-muted-foreground">
            A private workspace for meeting-evidence investigations and accountable case records.
          </p>
        </div>
        <div className="flex items-center gap-2 font-mono text-[10px] uppercase text-muted-foreground">
          <span className="size-1.5 rounded-full bg-chart-1" />
          Protected workspace <span className="mx-2 text-border">/</span> 01.00
        </div>
      </section>

      <section className="relative flex min-h-screen items-center justify-center px-4 py-8 sm:px-8">
        <div className="absolute right-4 top-4 flex items-center gap-2 sm:right-8 sm:top-6">
          <Link to="/" className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-3.5" aria-hidden="true" /> Home
          </Link>
          <ThemeToggle />
        </div>
        <div className="w-full max-w-[440px]">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <div className="flex size-9 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <ShieldCheck className="size-5" aria-hidden="true" />
            </div>
            <span className="font-semibold">MeetShield</span>
          </div>

          <div className="rounded-md border border-border bg-card p-6 shadow-2xl sm:p-8">
            <div className="mb-7">
              <p className="font-mono text-[10px] uppercase text-primary">Access control</p>
              <h2 className="mt-2 text-2xl font-semibold">{mode === "signup" ? "Create your account" : "Sign in"}</h2>
              <p className="mt-2 text-sm text-muted-foreground">
                {mode === "signup" ? "Set up your investigator profile." : "Enter the private case workspace."}
              </p>
            </div>

            {message && (
              <div className="mb-5 rounded-md border border-chart-1/30 bg-chart-1/10 px-3 py-3 text-sm text-foreground" role="status">
                {message}
              </div>
            )}
            {errorMessage && (
              <div className="mb-5 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-3 text-sm text-foreground" role="alert">
                {errorMessage}
              </div>
            )}

            {!confirmationSent && (
              <form className="space-y-4" onSubmit={(event) => void handleSubmit(event)}>
                {mode === "signup" && (
                  <div className="space-y-2">
                    <Label htmlFor="display-name">Display name</Label>
                    <Input
                      id="display-name"
                      autoComplete="name"
                      maxLength={80}
                      required
                      value={displayName}
                      onChange={(event) => setDisplayName(event.target.value)}
                      placeholder="Your name"
                    />
                  </div>
                )}
                <div className="space-y-2">
                  <Label htmlFor="email">Email address</Label>
                  <Input
                    id="email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="name@organization.com"
                  />
                </div>
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <Label htmlFor="password">Password</Label>
                    {mode === "signin" && (
                      <Link to="/forgot-password" className="text-xs text-primary hover:underline">Forgot password?</Link>
                    )}
                  </div>
                  <Input
                    id="password"
                    type="password"
                    autoComplete={mode === "signup" ? "new-password" : "current-password"}
                    minLength={mode === "signup" ? 8 : undefined}
                    required
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder="••••••••••••"
                  />
                </div>
                <Button type="submit" className="h-11 w-full" disabled={working}>
                  {working ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : null}
                  {mode === "signup" ? "Create account" : "Sign in securely"}
                  {!working && <ArrowRight className="ml-auto" aria-hidden="true" />}
                </Button>
              </form>
            )}

            {confirmationSent && (
              <Button type="button" variant="outline" className="w-full" onClick={() => switchMode("signin")}>
                Return to sign in
              </Button>
            )}

            <div className="my-6 flex items-center gap-3">
              <span className="h-px flex-1 bg-border" />
              <span className="font-mono text-[10px] uppercase text-muted-foreground">Or continue with</span>
              <span className="h-px flex-1 bg-border" />
            </div>

            <div className="grid gap-3">
              <Button
                type="button"
                variant="outline"
                className="h-11 w-full border-google-border bg-google-surface text-google-foreground hover:bg-google-surface/90"
                disabled={working}
                onClick={() => void handleSocialSignIn("google")}
              >
                <GoogleGlyph />
                Continue with Google
              </Button>
              <Button
                type="button"
                variant="outline"
                className="h-11 w-full"
                disabled={working}
                onClick={() => void handleSocialSignIn("lovable")}
              >
                <LovableMark className="size-[18px]" />
                Continue with Lovable
              </Button>
            </div>

            <p className="mt-6 text-center text-sm text-muted-foreground">
              {mode === "signup" ? "Already have an account?" : "Need an account?"}{" "}
              <button
                type="button"
                className="font-medium text-primary underline-offset-4 hover:underline"
                onClick={() => switchMode(mode === "signup" ? "signin" : "signup")}
              >
                {mode === "signup" ? "Sign in" : "Create one"}
              </button>
            </p>
          </div>

          <p className="mt-5 text-center font-mono text-[10px] uppercase text-muted-foreground">
            Account verification is required before access
          </p>
        </div>
      </section>
    </main>
  );
}

function GoogleGlyph() {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24">
      <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z" />
      <path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z" />
      <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z" />
    </svg>
  );
}