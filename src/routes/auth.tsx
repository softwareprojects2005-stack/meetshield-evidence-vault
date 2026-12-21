import { useEffect, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, LoaderCircle } from "lucide-react";
import { ThemeToggle } from "@/components/ThemeToggle";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { AUTH_USER_QUERY_KEY, ensureAuthProfile } from "@/lib/auth-profile";
import { authErrorMessage } from "@/lib/auth-errors";
import { usePublicLanguage } from "@/hooks/use-public-language";
import { PublicLanguageToggle } from "@/components/PublicLanguageToggle";
import { workspaceText, type WorkspaceCopyKey } from "@/lib/workspace-copy";

export const Route = createFileRoute("/auth")({
  validateSearch: (search: Record<string, unknown>): { mode?: "signin" | "signup" } => {
    const raw = search["mode"];
    if (raw === "signup" || raw === "signin") return { mode: raw };
    return {};
  },
  head: ({ match }) => {
    const title = match.search.mode === "signup" ? "Sign Up | MeetShield" : "Login | MeetShield";
    return {
      meta: [
        { title },
        {
          name: "description",
          content: "Secure sign-in for the MeetShield investigation workspace.",
        },
        { property: "og:title", content: title },
        {
          property: "og:description",
          content: "Secure sign-in for the MeetShield investigation workspace.",
        },
        { property: "og:type", content: "website" },
        { name: "twitter:card", content: "summary_large_image" },
      ],
    };
  },
  component: AuthPage,
});

type AuthMode = "signin" | "signup";

const ONBOARDING_STEP_KEYS: WorkspaceCopyKey[] = [
  "Sign up your account",
  "Set up your workspace",
  "Set up your profile",
];

function AuthPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const search = Route.useSearch();
  const [mode, setMode] = useState<AuthMode>(search.mode ?? "signin");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [working, setWorking] = useState(false);
  const [confirmationSent, setConfirmationSent] = useState(false);
  const [message, setMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [language, setLanguage] = usePublicLanguage();
  const text = (key: WorkspaceCopyKey, values?: Record<string, string | number>) =>
    workspaceText(language, key, values);

  useEffect(() => {
    if (search.mode) setMode(search.mode);
  }, [search.mode]);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const { data, error } = await supabase.auth.getUser();
        if (!active || error || !data.user) return;
        queryClient.setQueryData(AUTH_USER_QUERY_KEY, data.user);
        void navigate({ to: "/", replace: true });
      } catch {
        // Fall back to the sign-in form if session verification fails.
      }
    })();
    return () => {
      active = false;
    };
  }, [navigate, queryClient]);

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
          setErrorMessage(text("Choose a password with at least 8 characters."));
          return;
        }
        const displayName = `${firstName.trim()} ${lastName.trim()}`.trim();
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            emailRedirectTo: `${window.location.origin}/auth/callback`,
            data: { display_name: displayName },
          },
        });
        if (error) {
          setErrorMessage(
            authErrorMessage(
              error,
              text("We couldn't create your account. Check your details and try again."),
              language,
            ),
          );
          return;
        }
        if (!data.session?.user) {
          setConfirmationSent(true);
          setMessage(
            text("A confirmation link was sent to {email}. Open it before signing in.", {
              email: email.trim(),
            }),
          );
          return;
        }
        queryClient.setQueryData(AUTH_USER_QUERY_KEY, data.session.user);
        void ensureAuthProfile(data.session.user).catch(() => undefined);
      } else {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) {
          setErrorMessage(
            authErrorMessage(
              error,
              text("That email and password combination could not be verified."),
              language,
            ),
          );
          return;
        }
        if (data.user) {
          queryClient.setQueryData(AUTH_USER_QUERY_KEY, data.user);
          void ensureAuthProfile(data.user).catch(() => undefined);
        }
      }
      void navigate({ to: "/", replace: true });
    } catch (error) {
      setErrorMessage(
        authErrorMessage(
          error,
          text("Sign-in is temporarily unavailable. Please try again."),
          language,
        ),
      );
    } finally {
      setWorking(false);
    }
  }

  async function handleGoogleSignIn() {
    setWorking(true);
    setErrorMessage("");
    try {
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: `${window.location.origin}/auth/callback`,
          queryParams: { prompt: "select_account" },
        },
      });
      if (error) {
        setErrorMessage(
          authErrorMessage(
            error,
            text("Google sign-in could not be started. Try again or use email."),
            language,
          ),
        );
        return;
      }
      if (!data.url) {
        setErrorMessage(text("Google sign-in did not provide an authorization page."));
      }
    } catch (error) {
      setErrorMessage(
        authErrorMessage(error, text("Google sign-in could not be completed."), language),
      );
    } finally {
      setWorking(false);
    }
  }

  const isSignup = mode === "signup";

  useEffect(() => {
    document.title = isSignup
      ? `${workspaceText(language, "Sign Up")} | MeetShield`
      : `${workspaceText(language, "Log In")} | MeetShield`;
  }, [isSignup, language]);

  return (
    <main className="auth-screen min-h-screen bg-background px-3 py-3 text-foreground sm:px-5 sm:py-5 lg:grid lg:grid-cols-[minmax(280px,0.9fr)_minmax(420px,1.05fr)] lg:items-stretch lg:gap-6 lg:px-6 lg:py-6">
      <section className="auth-brand-panel relative mb-3 overflow-hidden rounded-3xl px-5 py-5 text-foreground shadow-xl sm:px-7 lg:mb-0 lg:flex lg:min-h-[calc(100vh-3rem)] lg:flex-col lg:justify-between lg:px-10 lg:py-10">
        <div
          className="pointer-events-none absolute -left-16 top-10 size-56 rounded-full bg-primary/10 blur-3xl"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute bottom-0 right-0 size-64 rounded-full bg-chart-5/10 blur-3xl"
          aria-hidden="true"
        />
        <div className="relative flex items-center gap-3">
          <img
            src="/meetshield-logo.png"
            alt=""
            className="size-10 shrink-0 rounded-xl object-cover shadow-lg"
          />
          <p className="text-lg font-semibold tracking-tight">MeetShield</p>
        </div>
        <div className="relative mt-6 max-w-md lg:mt-0 lg:py-10">
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl lg:text-5xl">
            {isSignup ? text("Get Started with Us") : text("Welcome Back")}
          </h1>
          <p className="mt-3 max-w-sm text-base leading-7 text-muted-foreground">
            {isSignup
              ? text("Complete these easy steps to register your account.")
              : text("Login to access your secure evidence vault.")}
          </p>
          <ol className="mt-8 hidden space-y-3 md:block">
            {ONBOARDING_STEP_KEYS.map((step, index) => (
              <li
                key={step}
                className="flex items-center gap-4 rounded-2xl border border-border bg-card px-4 py-3.5 shadow-sm"
              >
                <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">
                  {index + 1}
                </span>
                <span className="text-base font-medium text-card-foreground">{text(step)}</span>
              </li>
            ))}
          </ol>
        </div>
        <p className="relative mt-6 hidden font-mono text-xs uppercase tracking-[0.18em] text-white/60 lg:block">
          {text("Private vault · Browser-local analysis")}
        </p>
      </section>

      <section className="relative flex items-center justify-center px-1 py-4 sm:px-4 lg:px-8">
        <div className="absolute right-1 top-1 flex items-center gap-2 sm:right-2 sm:top-2">
          <PublicLanguageToggle
            language={language}
            onLanguageChange={(nextLanguage) => setLanguage(nextLanguage)}
          />
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
          >
            <ArrowLeft className="size-4" aria-hidden="true" /> {text("Home")}
          </Link>
          <ThemeToggle language={language} />
        </div>
        <div className="w-full max-w-[460px] pt-10">
          <div className="mb-7">
            <h2 className="text-3xl font-semibold tracking-tight">
              {isSignup ? text("Sign Up Account") : text("Log In to Your Account")}
            </h2>
            <p className="mt-2 text-base text-muted-foreground">
              {isSignup
                ? text("Enter your personal data to create your account.")
                : text("Enter your credentials to continue.")}
            </p>
          </div>

          {message && (
            <div
              className="mb-5 rounded-xl border border-primary/35 bg-primary/10 px-3 py-3 text-base text-foreground"
              role="status"
            >
              {message}
            </div>
          )}
          {errorMessage && (
            <div
              className="mb-5 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-3 text-base text-foreground"
              role="alert"
            >
              {errorMessage}
            </div>
          )}

          <Button
            type="button"
            variant="outline"
            className="auth-google-btn h-12 w-full text-base"
            disabled={working}
            onClick={() => void handleGoogleSignIn()}
          >
            <GoogleGlyph />
            {text("Continue with Google")}
          </Button>

          <div className="my-6 flex items-center gap-3">
            <span className="h-px flex-1 bg-border" />
            <span className="text-sm text-muted-foreground">{text("Or")}</span>
            <span className="h-px flex-1 bg-border" />
          </div>

          {!confirmationSent && (
            <form className="space-y-4" onSubmit={(event) => void handleSubmit(event)}>
              {isSignup && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="first-name">{text("First Name")}</Label>
                    <Input
                      id="first-name"
                      autoComplete="given-name"
                      maxLength={40}
                      required
                      value={firstName}
                      onChange={(event) => setFirstName(event.target.value)}
                      placeholder={text("First name")}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="last-name">{text("Last Name")}</Label>
                    <Input
                      id="last-name"
                      autoComplete="family-name"
                      maxLength={40}
                      required
                      value={lastName}
                      onChange={(event) => setLastName(event.target.value)}
                      placeholder={text("Last name")}
                    />
                  </div>
                </div>
              )}
              <div className="space-y-2">
                <Label htmlFor="email">{text("Email address")}</Label>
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
                  <Label htmlFor="password">{text("Password")}</Label>
                  {!isSignup && (
                    <Link
                      to="/forgot-password"
                      className="text-sm font-medium text-[var(--auth-link)] hover:underline"
                    >
                      {text("Forgot Password")}
                    </Link>
                  )}
                </div>
                <Input
                  id="password"
                  type="password"
                  autoComplete={isSignup ? "new-password" : "current-password"}
                  minLength={isSignup ? 8 : undefined}
                  required
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="••••••••"
                />
                {isSignup && (
                  <p className="text-sm text-muted-foreground">
                    {text("Must be at least 8 characters.")}
                  </p>
                )}
              </div>
              <Button type="submit" className="h-12 w-full text-base" disabled={working}>
                {working ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : null}
                {isSignup ? text("Sign Up") : text("Log In")}
              </Button>
            </form>
          )}

          {confirmationSent && (
            <Button
              type="button"
              variant="outline"
              className="h-12 w-full"
              onClick={() => switchMode("signin")}
            >
              {text("Return to sign in")}
            </Button>
          )}

          <p className="mt-6 text-center text-base text-muted-foreground">
            {isSignup ? text("Already have an account?") : text("Don't have an account?")}{" "}
            <button
              type="button"
              className="font-medium text-[var(--auth-link)] underline-offset-4 hover:underline"
              onClick={() => switchMode(isSignup ? "signin" : "signup")}
            >
              {isSignup ? text("Log in") : text("Sign up")}
            </button>
          </p>
        </div>
      </section>
    </main>
  );
}

function GoogleGlyph() {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
      />
    </svg>
  );
}
