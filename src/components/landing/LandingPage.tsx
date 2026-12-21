import { memo, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import type { User } from "@supabase/supabase-js";
import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  Clock3,
  Eye,
  FileSpreadsheet,
  FileText,
  Fingerprint,
  HardDrive,
  Lock,
  Menu,
  Scale,
  ScanFace,
  ShieldCheck,
  UserCheck,
  Waves,
  X,
} from "lucide-react";

import { HeroConsolePreview } from "@/components/landing/HeroConsolePreview";
import { ThemeToggle } from "@/components/ThemeToggle";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { authUserQueryOptions } from "@/lib/auth-profile";
import { usePublicLanguage } from "@/hooks/use-public-language";
import { extractExtendedProfile, type SupportedLanguage } from "@/lib/preferences";
import { PublicLanguageToggle } from "@/components/PublicLanguageToggle";
import { workspaceText, type WorkspaceCopyKey } from "@/lib/workspace-copy";

const PILLARS = ["Tamper-Evident Records", "Protected Meetings", "Trusted Evidence Vault"] as const;

const SERVICES = [
  {
    icon: ScanFace,
    title: "Local media sampling",
    description:
      "Supported meeting video is sampled in the browser. Raw recordings are not uploaded for analysis, and the sampler does not issue an authenticity verdict.",
  },
  {
    icon: HardDrive,
    title: "Private case custody",
    description:
      "Case records stay in the signed-in investigator's workspace. Review and retention writes remain disabled until trusted Cloud controls are deployed.",
  },
  {
    icon: ShieldCheck,
    title: "Human review boundary",
    description:
      "Measurements, hashes, and case summaries support a person making the call. MeetShield does not verify identity or prove manipulation.",
  },
];

const FEATURES = [
  {
    icon: ScanFace,
    title: "Browser-Native Forensic Engine",
    description:
      "Run bounded, browser-local technical sampling on supported meeting video. This analysis flow does not upload raw media and does not issue authenticity verdicts.",
  },
  {
    icon: Waves,
    title: "Exploratory Signal Measurements",
    description:
      "Review sampled audio energy, frame pixel changes, luminance, and correlation. Measurements are unvalidated and do not determine authenticity.",
  },
  {
    icon: HardDrive,
    title: "Retention Metadata Preview",
    description:
      "Inspect legacy owner-scoped retention metadata. Policy updates, media uploads, purge, and scheduled expiry are disabled until trusted Cloud controls are deployed.",
  },
  {
    icon: UserCheck,
    title: "Review Disposition Preview",
    description:
      "Review the proposed Approve, Reject, Flag, and Escalate workflow. Submissions and authoritative decision history remain unavailable pending trusted relational persistence.",
  },
  {
    icon: FileText,
    title: "Branded PDF Case Reports",
    description:
      "Generate client-side case summaries with SHA-256 integrity checks and explicitly unvalidated measurements. Legacy workflow snapshots are labeled unverified.",
  },
  {
    icon: Lock,
    title: "Session-scoped access",
    description:
      "The vault opens only after Supabase authentication. Google and email sign-in return you here, then into your own case workspace.",
  },
];

const WORKFLOW_STEPS = [
  {
    step: "01",
    title: "Create Case & Ingest Locally",
    description:
      "Open a case and select supported local video. File size, signature, duration, and resolution limits are checked before media hashing and sampling.",
  },
  {
    step: "02",
    title: "On-Device Signal Sampling",
    description:
      "Review exploratory pixel and audio measurements in a time-indexed sample view. The sampler does not generate an authenticity verdict.",
  },
  {
    step: "03",
    title: "Review Workflow (Unavailable)",
    description:
      "Review legacy owner-scoped retention metadata. Review decisions and retention changes remain disabled until relational Cloud policies are deployed.",
  },
  {
    step: "04",
    title: "Export a Case Summary",
    description:
      "Download a client-generated summary with measurement limitations. Legacy Storage activity is an unverified snapshot, not an audit or chain-of-custody record.",
  },
];

const USE_CASES = [
  {
    icon: Building2,
    tag: "Finance & Executive Security",
    title: "Executive Impersonation Defense",
    description:
      "Support human review of suspicious treasury or wire-transfer video briefings without uploading raw recordings for analysis.",
  },
  {
    icon: Scale,
    tag: "Legal & Compliance",
    title: "Counsel Case Summaries",
    description:
      "Export exploratory case summaries for counsel's independent review. This build does not provide authoritative Legal Hold or retention auditing.",
  },
  {
    icon: Fingerprint,
    tag: "Talent & HR Trust",
    title: "Remote Candidate Review",
    description:
      "Organize suspected proxy-interview or video-overlay concerns for qualified human reviewers; measurements are not identity verification.",
  },
  {
    icon: FileSpreadsheet,
    tag: "SOC & Trust Teams",
    title: "On-device Signal Triage",
    description:
      "Review on-device signal samples. Cross-user review decisions and workflow audit history are not enabled in this build.",
  },
];

const TRUST_GUARANTEES = [
  "Media sampling runs in the browser; raw meeting video is not uploaded for analysis",
  "Repository policies scope case records and Storage paths by owner; deployed Cloud policies are unverified",
  "Roles come from trusted Supabase app_metadata; role-protected workflow writes are disabled pending Cloud policies",
  "File signature and SHA-256 checks are structural checks, not malware scanning",
  "Case create/update events have a Postgres trigger; Storage workflow records are mutable snapshots",
  "No scheduled server-side retention deletion is configured in this build",
];

const TRUST_METRICS = [
  { label: "Media processing", value: "100% on-device" },
  { label: "Integrity check", value: "SHA-256" },
  { label: "Phase 1 reports", value: "Inconclusive" },
  { label: "Identity matching", value: "Not performed" },
];

type Viewer = { name: string; email: string; avatar: string };

function viewerFromUser(user: User | null): Viewer | null {
  if (!user) return null;
  const meta = user.user_metadata ?? {};
  const displayNameRaw = meta["display_name"];
  const fullNameRaw = meta["full_name"];
  const avatarRaw = meta["avatar_url"];
  const displayName = typeof displayNameRaw === "string" ? displayNameRaw.trim() : "";
  const fullName = typeof fullNameRaw === "string" ? fullNameRaw.trim() : "";
  const name = displayName || fullName || user.email?.split("@")[0] || "Investigator";
  const avatar = typeof avatarRaw === "string" ? avatarRaw : "";
  return { name, email: user.email ?? "", avatar };
}

function initialsFor(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");
}

function useTypedPillar(pillars: readonly string[] = PILLARS) {
  const [phrase, setPhrase] = useState<string>(pillars[0] ?? "MeetShield");
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => setReduced(media.matches);
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, []);

  useEffect(() => {
    if (reduced) {
      setPhrase(pillars.join(" · "));
      return;
    }
    let pillar = 0;
    let length = 0;
    let deleting = false;
    let timer = 0;

    const tick = () => {
      const full = pillars[pillar] ?? pillars[0] ?? "Tamper-Evident Records";
      if (!deleting) {
        length += 1;
        setPhrase(full.slice(0, length));
        if (length >= full.length) {
          deleting = true;
          timer = window.setTimeout(tick, 1400);
          return;
        }
        timer = window.setTimeout(tick, 46);
        return;
      }
      length -= 1;
      setPhrase(full.slice(0, Math.max(length, 0)));
      if (length <= 0) {
        deleting = false;
        pillar = (pillar + 1) % pillars.length;
        timer = window.setTimeout(tick, 220);
        return;
      }
      timer = window.setTimeout(tick, 28);
    };

    timer = window.setTimeout(tick, 360);
    return () => window.clearTimeout(timer);
  }, [reduced, pillars]);

  return phrase;
}

const ScrollProgressBar = memo(function ScrollProgressBar() {
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    let rafId = 0;
    const update = () => {
      rafId = 0;
      const doc = document.documentElement;
      const maxScroll = doc.scrollHeight - window.innerHeight;
      const ratio = maxScroll > 0 ? Math.min(1, Math.max(0, window.scrollY / maxScroll)) : 0;
      setProgress(ratio);
    };

    const onScroll = () => {
      if (rafId !== 0) return;
      rafId = window.requestAnimationFrame(update);
    };

    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (rafId !== 0) window.cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <div
      aria-hidden="true"
      className="scroll-progress-bar pointer-events-none h-[2px] w-full bg-gradient-to-r from-primary via-chart-4 to-chart-5"
      style={{ transform: `scaleX(${progress})` }}
    />
  );
});

const TypedHeadlinePillar = memo(function TypedHeadlinePillar({
  pillars,
}: {
  pillars: readonly string[];
}) {
  const phrase = useTypedPillar(pillars);
  return (
    <span aria-hidden="true">
      {phrase}
      <span className="typing-caret" />
    </span>
  );
});

function Reveal({
  children,
  className = "",
  stagger = false,
  delayMs = 0,
}: {
  children: ReactNode;
  className?: string;
  stagger?: boolean;
  delayMs?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setVisible(true);
      return;
    }

    const rect = node.getBoundingClientRect();
    if (rect.top <= window.innerHeight * 0.9 && rect.bottom >= 0) {
      setVisible(true);
      return;
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        setVisible(true);
        observer.unobserve(node);
        observer.disconnect();
      },
      { threshold: 0.12, rootMargin: "8% 0px 8% 0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const motionClass = stagger ? "reveal-stagger" : "reveal-section";
  const style: CSSProperties | undefined =
    !stagger && delayMs > 0 ? { transitionDelay: `${delayMs}ms` } : undefined;

  return (
    <div
      ref={ref}
      style={style}
      className={`${motionClass} ${visible ? "is-visible" : ""} ${className}`}
    >
      {children}
    </div>
  );
}

export function LandingPage() {
  const authUser = useQuery(authUserQueryOptions());
  const [viewer, setViewer] = useState<Viewer | null>(viewerFromUser(authUser.data ?? null));
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [language, setLanguage] = usePublicLanguage();
  const signedIn = viewer !== null;
  const text = (key: WorkspaceCopyKey, values?: Record<string, string | number>) =>
    workspaceText(language, key, values);
  const pillars: readonly string[] = [
    text("Tamper-Evident Records"),
    text("Protected Meetings"),
    text("Trusted Evidence Vault"),
  ];

  useEffect(() => {
    document.title = "MeetShield";
  }, [language]);

  useEffect(() => {
    if (authUser.data) {
      const profileLanguage = extractExtendedProfile(authUser.data).preferences.language;
      setLanguage(profileLanguage);
    }
  }, [authUser.data, setLanguage]);

  function changeLanguage(nextLanguage: SupportedLanguage) {
    setLanguage(nextLanguage);
  }

  useEffect(() => {
    if (authUser.data) setViewer(viewerFromUser(authUser.data));
  }, [authUser.data]);

  useEffect(() => {
    let active = true;
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (active) setViewer(viewerFromUser(session?.user ?? null));
    });
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-40 border-b border-border/80 bg-background/90 backdrop-blur-md">
        <ScrollProgressBar />
        <div className="mx-auto flex h-[72px] max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <Link to="/" className="flex items-center gap-2.5">
            <img
              src="/meetshield-logo.png"
              alt=""
              className="size-10 rounded-lg object-cover shadow-sm"
            />
            <div>
              <span className="text-base font-semibold tracking-tight text-foreground">
                MeetShield
              </span>
              <span className="ml-2 hidden rounded-full border border-border px-2 py-0.5 font-mono text-[11px] uppercase text-muted-foreground sm:inline-block">
                Evidence Vault
              </span>
            </div>
          </Link>

          <nav
            className="hidden items-center gap-7 text-base text-muted-foreground lg:flex"
            aria-label={text("Landing navigation")}
          >
            <a href="#security" className="transition-colors hover:text-foreground">
              {text("Trust")}
            </a>
            <a href="#services" className="transition-colors hover:text-foreground">
              {text("Services")}
            </a>
            <a href="#features" className="transition-colors hover:text-foreground">
              {text("Features")}
            </a>
            <a href="#how-it-works" className="transition-colors hover:text-foreground">
              {text("How it works")}
            </a>
            <a href="#use-cases" className="transition-colors hover:text-foreground">
              {text("Why MeetShield")}
            </a>
          </nav>

          <div className="hidden items-center gap-3 md:flex">
            <PublicLanguageToggle language={language} onLanguageChange={changeLanguage} />
            <ThemeToggle language={language} />
            {signedIn && viewer ? (
              <>
                <span className="inline-flex max-w-52 items-center gap-2 rounded-full border border-border bg-card px-2 py-1">
                  <Avatar className="size-8">
                    {viewer.avatar ? <AvatarImage src={viewer.avatar} alt="" /> : null}
                    <AvatarFallback className="text-xs">
                      {initialsFor(viewer.name) || "MS"}
                    </AvatarFallback>
                  </Avatar>
                  <span className="truncate text-sm font-medium">{viewer.name}</span>
                </span>
                <Button asChild>
                  <Link to="/dashboard">
                    {text("Open Vault")}
                    <ArrowRight className="size-4" aria-hidden="true" />
                  </Link>
                </Button>
              </>
            ) : (
              <>
                <Button asChild variant="ghost">
                  <Link to="/auth">{text("Log in")}</Link>
                </Button>
                <Button asChild>
                  <Link to="/auth" search={{ mode: "signup" }}>
                    {text("Sign up")}
                    <ArrowRight className="size-4" aria-hidden="true" />
                  </Link>
                </Button>
              </>
            )}
          </div>

          <div className="flex items-center gap-1.5 lg:hidden">
            <div className="md:hidden">
              <ThemeToggle />
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={
                mobileMenuOpen ? text("Close navigation menu") : text("Open navigation menu")
              }
              aria-expanded={mobileMenuOpen}
              onClick={() => setMobileMenuOpen((prev) => !prev)}
            >
              {mobileMenuOpen ? <X className="size-5" /> : <Menu className="size-5" />}
            </Button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="border-t border-border bg-background px-4 py-4 lg:hidden">
            <nav
              className="flex flex-col gap-3 text-base"
              aria-label={text("Mobile landing navigation")}
            >
              <a
                href="#security"
                onClick={() => setMobileMenuOpen(false)}
                className="py-1 text-muted-foreground hover:text-foreground"
              >
                {text("Trust")}
              </a>
              <a
                href="#services"
                onClick={() => setMobileMenuOpen(false)}
                className="py-1 text-muted-foreground hover:text-foreground"
              >
                {text("Services")}
              </a>
              <a
                href="#features"
                onClick={() => setMobileMenuOpen(false)}
                className="py-1 text-muted-foreground hover:text-foreground"
              >
                {text("Features")}
              </a>
              <a
                href="#how-it-works"
                onClick={() => setMobileMenuOpen(false)}
                className="py-1 text-muted-foreground hover:text-foreground"
              >
                {text("How it works")}
              </a>
              <a
                href="#use-cases"
                onClick={() => setMobileMenuOpen(false)}
                className="py-1 text-muted-foreground hover:text-foreground"
              >
                {text("Why MeetShield")}
              </a>
              <div className="mt-2 flex flex-col gap-2 border-t border-border pt-3">
                {signedIn && viewer ? (
                  <>
                    <p className="text-sm text-muted-foreground">
                      {text("Signed in as {name}", { name: viewer.name })}
                    </p>
                    <Button asChild className="w-full">
                      <Link to="/dashboard">{text("Open Vault")}</Link>
                    </Button>
                  </>
                ) : (
                  <>
                    <Button asChild variant="outline" className="w-full">
                      <Link to="/auth">{text("Log in")}</Link>
                    </Button>
                    <Button asChild className="w-full">
                      <Link to="/auth" search={{ mode: "signup" }}>
                        {text("Sign up")}
                      </Link>
                    </Button>
                  </>
                )}
              </div>
            </nav>
          </div>
        )}
      </header>

      <main>
        <section className="relative overflow-hidden border-b border-border bg-forensic-grid">
          <div
            className="pointer-events-none absolute inset-0 bg-gradient-to-b from-background/30 via-background/80 to-background"
            aria-hidden="true"
          />
          <div className="relative mx-auto grid max-w-7xl items-center gap-14 px-4 py-16 sm:px-6 sm:py-24 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:px-8 lg:py-28">
            <Reveal>
              <div className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-3 py-1.5 font-mono text-xs uppercase tracking-wider text-primary">
                <Lock className="size-3.5" aria-hidden="true" />
                {text("On-device media sampling")}
              </div>
              <h1 className="mt-6 max-w-xl text-4xl font-bold tracking-tight text-balance text-foreground sm:text-5xl lg:text-6xl lg:leading-[1.08]">
                {text("Custody for")}
                <span className="mt-2 block min-h-[1.15em] max-w-full break-words text-[1.65rem] leading-tight text-primary sm:text-5xl lg:text-6xl">
                  <TypedHeadlinePillar pillars={pillars} />
                  <span className="sr-only">{pillars.join(", ")}</span>
                </span>
              </h1>
              <p className="mt-5 max-w-xl text-lg leading-8 text-muted-foreground">
                {text(
                  "MeetShield keeps meeting-media sampling in the browser and organizes private case records. Hashes and summaries support review. They do not prove authenticity, fraud, or manipulation.",
                )}
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3">
                {signedIn ? (
                  <Button asChild size="lg">
                    <Link to="/dashboard">
                      {text("Go to Dashboard")}
                      <ArrowRight className="size-4" aria-hidden="true" />
                    </Link>
                  </Button>
                ) : (
                  <Button asChild size="lg">
                    <Link to="/auth">
                      {text("Start Investigation")}
                      <ArrowRight className="size-4" aria-hidden="true" />
                    </Link>
                  </Button>
                )}
                <Button asChild variant="outline" size="lg">
                  <a href="#how-it-works">
                    <Eye className="size-4" aria-hidden="true" />
                    {text("See how it works")}
                  </a>
                </Button>
              </div>
            </Reveal>

            <Reveal className="min-w-0" delayMs={100}>
              <HeroConsolePreview language={language} />
            </Reveal>
          </div>
        </section>

        <section id="security" className="border-b border-border bg-sidebar">
          <Reveal className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
            <div className="max-w-2xl">
              <p className="font-mono text-xs uppercase tracking-widest text-primary">
                {text("Trust & security")}
              </p>
              <h2 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">
                {text("Privacy by architecture, accountability by design")}
              </h2>
              <p className="mt-4 text-lg leading-8 text-muted-foreground">
                {text(
                  "Raw media sampling stays in the browser. Case records use the configured cloud workspace. Confirm server-side access and retention before relying on them for an investigation.",
                )}
              </p>
            </div>
            <dl className="mt-10 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {TRUST_METRICS.map((metric) => (
                <div
                  key={metric.label}
                  className="rounded-2xl border border-border bg-card p-5 shadow-sm transition-shadow duration-200 hover:shadow-md"
                >
                  <dt className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
                    {text(metric.label as WorkspaceCopyKey)}
                  </dt>
                  <dd className="mt-3 text-2xl font-semibold tracking-tight">{metric.value}</dd>
                </div>
              ))}
            </dl>
            <ul className="mt-8 grid gap-3 md:grid-cols-2">
              {TRUST_GUARANTEES.map((guarantee) => (
                <li
                  key={guarantee}
                  className="flex items-start gap-3 text-base text-muted-foreground"
                >
                  <CheckCircle2 className="mt-1 size-4 shrink-0 text-chart-1" aria-hidden="true" />
                  <span>{text(guarantee as WorkspaceCopyKey)}</span>
                </li>
              ))}
            </ul>
          </Reveal>
        </section>

        <section id="services" className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
          <Reveal>
            <div className="max-w-2xl">
              <p className="font-mono text-xs uppercase tracking-widest text-primary">
                {text("Core services")}
              </p>
              <h2 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">
                {text("Three jobs, kept separate on purpose")}
              </h2>
            </div>
          </Reveal>
          <div className="mt-12 grid gap-6 lg:grid-cols-3">
            {SERVICES.map((service, index) => {
              const Icon = service.icon;
              return (
                <Reveal key={service.title} delayMs={index * 60}>
                  <article className="h-full rounded-2xl border border-border bg-card p-7 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-lg">
                    <div className="flex size-12 items-center justify-center rounded-xl bg-primary/10 text-primary">
                      <Icon className="size-5" aria-hidden="true" />
                    </div>
                    <h3 className="mt-5 text-xl font-semibold">
                      {text(service.title as WorkspaceCopyKey)}
                    </h3>
                    <p className="mt-3 text-base leading-7 text-muted-foreground">
                      {text(service.description as WorkspaceCopyKey)}
                    </p>
                  </article>
                </Reveal>
              );
            })}
          </div>
        </section>

        <section id="features" className="border-y border-border bg-muted/30">
          <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
            <Reveal>
              <div className="max-w-2xl">
                <p className="font-mono text-xs uppercase tracking-widest text-primary">
                  {text("Key features")}
                </p>
                <h2 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">
                  {text("Built for accountable case review")}
                </h2>
                <p className="mt-3 text-lg leading-8 text-muted-foreground">
                  {text(
                    "Media measurements run locally. Case records use the configured workspace. Review and retention workflow writes are currently disabled.",
                  )}
                </p>
              </div>
            </Reveal>
            <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {FEATURES.map((feature, index) => {
                const Icon = feature.icon;
                return (
                  <Reveal key={feature.title} delayMs={(index % 3) * 60}>
                    <article className="group h-full rounded-2xl border border-border bg-card p-6 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-lg">
                      <div className="flex size-11 items-center justify-center rounded-lg border border-border bg-muted/60 text-primary transition-colors duration-200 group-hover:bg-primary group-hover:text-primary-foreground">
                        <Icon className="size-5" aria-hidden="true" />
                      </div>
                      <h3 className="mt-5 text-lg font-semibold text-foreground">
                        {text(feature.title as WorkspaceCopyKey)}
                      </h3>
                      <p className="mt-2 text-base leading-7 text-muted-foreground">
                        {text(feature.description as WorkspaceCopyKey)}
                      </p>
                    </article>
                  </Reveal>
                );
              })}
            </div>
          </div>
        </section>

        <section id="how-it-works">
          <Reveal className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
              <div className="max-w-2xl">
                <p className="font-mono text-xs uppercase tracking-widest text-primary">
                  {text("How it works")}
                </p>
                <h2 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">
                  {text("From local media sampling to a human review packet")}
                </h2>
              </div>
              <span className="inline-flex items-center gap-2 font-mono text-xs uppercase text-muted-foreground">
                <Clock3 className="size-4 text-primary" aria-hidden="true" />{" "}
                {text("Four bounded steps")}
              </span>
            </div>
            <Reveal stagger className="mt-12 grid gap-6 md:grid-cols-2 lg:grid-cols-4">
              {WORKFLOW_STEPS.map((item) => (
                <div
                  key={item.step}
                  className="rounded-2xl border border-border bg-card p-6 shadow-sm transition-shadow duration-200 hover:shadow-md"
                >
                  <span className="font-mono text-2xl font-semibold text-primary/80">
                    {item.step}
                  </span>
                  <h3 className="mt-4 text-lg font-semibold text-foreground">
                    {text(item.title as WorkspaceCopyKey)}
                  </h3>
                  <p className="mt-2 text-base leading-7 text-muted-foreground">
                    {text(item.description as WorkspaceCopyKey)}
                  </p>
                </div>
              ))}
            </Reveal>
          </Reveal>
        </section>

        <section id="use-cases" className="border-y border-border bg-muted/25">
          <Reveal className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
            <div className="max-w-2xl">
              <p className="font-mono text-xs uppercase tracking-widest text-primary">
                {text("Why MeetShield")}
              </p>
              <h2 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">
                {text("A vault for teams that cannot upload the recording")}
              </h2>
            </div>
            <Reveal stagger className="mt-12 grid gap-6 md:grid-cols-2">
              {USE_CASES.map((useCase) => {
                const Icon = useCase.icon;
                return (
                  <div
                    key={useCase.title}
                    className="flex gap-4 rounded-2xl border border-border bg-card p-6 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md"
                  >
                    <div className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                      <Icon className="size-5" aria-hidden="true" />
                    </div>
                    <div>
                      <p className="font-mono text-xs uppercase tracking-wider text-primary">
                        {text(useCase.tag as WorkspaceCopyKey)}
                      </p>
                      <h3 className="mt-1 text-xl font-semibold text-foreground">
                        {text(useCase.title as WorkspaceCopyKey)}
                      </h3>
                      <p className="mt-2 text-base leading-7 text-muted-foreground">
                        {text(useCase.description as WorkspaceCopyKey)}
                      </p>
                    </div>
                  </div>
                );
              })}
            </Reveal>
          </Reveal>
        </section>

        <section>
          <Reveal className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
            <div className="relative overflow-hidden rounded-3xl border border-primary/30 bg-card px-6 py-14 text-center shadow-xl sm:px-12 sm:py-16">
              <p className="font-mono text-xs uppercase tracking-widest text-primary">
                {text("Final step")}
              </p>
              <h2 className="mx-auto mt-3 max-w-2xl text-3xl font-semibold tracking-tight sm:text-4xl">
                {signedIn
                  ? text("Your vault is ready.")
                  : text("Open a private investigation workspace.")}
              </h2>
              <p className="mx-auto mt-4 max-w-xl text-base leading-7 text-muted-foreground sm:text-lg">
                {signedIn
                  ? text(
                      "Continue into the dashboard to review case files. Sampling still runs on this device.",
                    )
                  : text(
                      "Create an investigator account, run browser-local exploratory sampling, and export a client-generated case summary.",
                    )}
              </p>
              <div className="mt-8 flex flex-wrap justify-center gap-3">
                <Button asChild size="lg">
                  <Link to={signedIn ? "/dashboard" : "/auth"}>
                    {signedIn ? text("Open Vault") : text("Start Investigation")}
                    <ArrowRight className="size-4" aria-hidden="true" />
                  </Link>
                </Button>
              </div>
            </div>
          </Reveal>
        </section>
      </main>

      <footer className="border-t border-border bg-background">
        <div className="mx-auto flex max-w-7xl flex-col justify-between gap-6 px-4 py-10 sm:flex-row sm:items-center sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <div className="flex size-8 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <ShieldCheck className="size-4" aria-hidden="true" />
            </div>
            <div>
              <p className="text-base font-semibold">{text("MeetShield Evidence Vault")}</p>
              <p className="font-mono text-[11px] uppercase text-muted-foreground">
                {text("On-device sampling · Private case records")}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-6 text-sm text-muted-foreground">
            <a href="#features" className="hover:text-foreground">
              {text("Features")}
            </a>
            <a href="#how-it-works" className="hover:text-foreground">
              {text("How it works")}
            </a>
            <a href="#security" className="hover:text-foreground">
              {text("Trust")}
            </a>
            <Link to="/auth" className="hover:text-foreground">
              {text("Investigator sign-in")}
            </Link>
          </div>
          <p className="font-mono text-xs text-muted-foreground">
            © {new Date().getFullYear()} MeetShield · {text("Human judgment always")}
          </p>
        </div>
      </footer>
    </div>
  );
}
