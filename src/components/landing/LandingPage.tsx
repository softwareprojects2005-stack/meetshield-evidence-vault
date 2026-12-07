import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  Activity,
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
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";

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

export function LandingPage() {
  const [signedIn, setSignedIn] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    let active = true;
    void supabase.auth.getSession().then(({ data }) => {
      if (active && data.session) setSignedIn(true);
    });
    return () => {
      active = false;
    };
  }, []);

  const primaryHref = signedIn ? "/dashboard" : "/auth";
  const primaryLabel = signedIn ? "Open Workspace" : "Start Investigation";

  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* Top navigation */}
      <header className="sticky top-0 z-40 border-b border-border/80 bg-background/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <Link to="/" className="flex items-center gap-2.5">
            <div className="flex size-9 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm">
              <ShieldCheck className="size-5" aria-hidden="true" />
            </div>
            <div>
              <span className="font-semibold tracking-tight text-foreground">MeetShield</span>
              <span className="ml-2 hidden rounded border border-border px-1.5 py-0.5 font-mono text-[10px] uppercase text-muted-foreground sm:inline-block">
                Evidence Vault
              </span>
            </div>
          </Link>

          <nav className="hidden items-center gap-7 text-sm text-muted-foreground md:flex" aria-label="Landing navigation">
            <a href="#features" className="transition-colors hover:text-foreground">Features</a>
            <a href="#how-it-works" className="transition-colors hover:text-foreground">How it works</a>
            <a href="#use-cases" className="transition-colors hover:text-foreground">Use cases</a>
            <a href="#security" className="transition-colors hover:text-foreground">Security</a>
          </nav>

          <div className="hidden items-center gap-2.5 md:flex">
            <ThemeToggle />
            {!signedIn && (
              <Button asChild variant="ghost" size="sm">
                <Link to="/auth">Sign in</Link>
              </Button>
            )}
            <Button asChild size="sm">
              <Link to={primaryHref}>
                {primaryLabel}
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
            </Button>
          </div>

          <div className="flex items-center gap-1.5 md:hidden">
            <ThemeToggle />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={mobileMenuOpen ? "Close navigation menu" : "Open navigation menu"}
              aria-expanded={mobileMenuOpen}
              onClick={() => setMobileMenuOpen((prev) => !prev)}
            >
              {mobileMenuOpen ? <X className="size-5" /> : <Menu className="size-5" />}
            </Button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="border-t border-border bg-background px-4 py-4 md:hidden">
            <nav className="flex flex-col gap-3 text-sm" aria-label="Mobile landing navigation">
              <a href="#features" onClick={() => setMobileMenuOpen(false)} className="py-1 text-muted-foreground hover:text-foreground">Features</a>
              <a href="#how-it-works" onClick={() => setMobileMenuOpen(false)} className="py-1 text-muted-foreground hover:text-foreground">How it works</a>
              <a href="#use-cases" onClick={() => setMobileMenuOpen(false)} className="py-1 text-muted-foreground hover:text-foreground">Use cases</a>
              <a href="#security" onClick={() => setMobileMenuOpen(false)} className="py-1 text-muted-foreground hover:text-foreground">Security</a>
              <div className="mt-2 flex flex-col gap-2 border-t border-border pt-3">
                {!signedIn && (
                  <Button asChild variant="outline" className="w-full">
                    <Link to="/auth">Sign in</Link>
                  </Button>
                )}
                <Button asChild className="w-full">
                  <Link to={primaryHref}>{primaryLabel}</Link>
                </Button>
              </div>
            </nav>
          </div>
        )}
      </header>

      <main>
        {/* Hero */}
        <section className="relative overflow-hidden border-b border-border bg-forensic-grid">
          <div
            className="pointer-events-none absolute inset-0 bg-gradient-to-b from-background/40 via-background/85 to-background"
            aria-hidden="true"
          />
          <div className="relative mx-auto grid max-w-7xl items-center gap-12 px-4 py-16 sm:px-6 sm:py-24 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:px-8 lg:py-28">
            <div>
              <div className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 font-mono text-[11px] uppercase tracking-wider text-primary">
                <Lock className="size-3" aria-hidden="true" />
                On-device media sampling
              </div>
              <h1 className="mt-6 text-4xl font-bold tracking-tight text-foreground sm:text-5xl lg:text-[3.25rem] lg:leading-[1.12]">
                Review high-stakes meeting media without uploading raw recordings for analysis.
              </h1>
              <p className="mt-5 max-w-xl text-base leading-7 text-muted-foreground sm:text-lg">
                MeetShield samples supported media locally and organizes case records and client-generated summaries. Review and retention writes remain disabled until trusted Cloud controls are available.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3">
                <Button asChild size="lg" className="h-11 px-6">
                  <Link to={primaryHref}>
                    {primaryLabel}
                    <ArrowRight className="size-4" aria-hidden="true" />
                  </Link>
                </Button>
                <Button asChild variant="outline" size="lg" className="h-11 px-6">
                  <a href="#how-it-works">
                    <Eye className="size-4" aria-hidden="true" />
                    See how it works
                  </a>
                </Button>
              </div>

              <dl className="mt-10 grid grid-cols-3 gap-4 border-t border-border pt-6">
                <div>
                  <dt className="font-mono text-[10px] uppercase text-muted-foreground">Media processing</dt>
                  <dd className="mt-1 text-lg font-semibold tabular-nums">100% On-Device</dd>
                </div>
                <div>
                  <dt className="font-mono text-[10px] uppercase text-muted-foreground">Media integrity</dt>
                  <dd className="mt-1 text-lg font-semibold tabular-nums">SHA-256 check</dd>
                </div>
                <div>
                  <dt className="font-mono text-[10px] uppercase text-muted-foreground">Disposition output</dt>
                  <dd className="mt-1 text-lg font-semibold tabular-nums">Branded PDF</dd>
                </div>
              </dl>
            </div>

            <div className="min-w-0">
              <HeroConsolePreview />
            </div>
          </div>
        </section>

        {/* Features */}
        <section id="features" className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
          <div className="max-w-2xl">
            <p className="font-mono text-xs uppercase tracking-widest text-primary">Core capabilities</p>
            <h2 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">
              Built for accountable case review teams
            </h2>
            <p className="mt-3 text-base leading-7 text-muted-foreground">
              Media measurements run locally. Case records use the configured Lovable Cloud workspace; review and retention workflow writes are currently disabled.
            </p>
          </div>

          <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((feature) => {
              const Icon = feature.icon;
              return (
                <article
                  key={feature.title}
                  className="group rounded-xl border border-border bg-card p-6 transition-all hover:border-primary/40 hover:shadow-lg hover:shadow-primary/5"
                >
                  <div className="flex size-11 items-center justify-center rounded-lg border border-border bg-muted/60 text-primary transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
                    <Icon className="size-5" aria-hidden="true" />
                  </div>
                  <h3 className="mt-5 text-base font-semibold text-foreground">{feature.title}</h3>
                  <p className="mt-2 text-sm leading-6 text-muted-foreground">{feature.description}</p>
                </article>
              );
            })}
          </div>
        </section>

        {/* How it works */}
        <section id="how-it-works" className="border-y border-border bg-muted/25">
          <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
              <div className="max-w-2xl">
                <p className="font-mono text-xs uppercase tracking-widest text-primary">Architecture & workflow</p>
                <h2 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">
                  From local media sampling to human review in four steps
                </h2>
              </div>
              <span className="inline-flex items-center gap-2 font-mono text-xs uppercase text-muted-foreground">
                <Clock3 className="size-4 text-primary" aria-hidden="true" /> Cloud case sync
              </span>
            </div>

            <div className="mt-12 grid gap-6 md:grid-cols-2 lg:grid-cols-4">
              {WORKFLOW_STEPS.map((item) => (
                <div key={item.step} className="relative rounded-xl border border-border bg-card p-6">
                  <span className="font-mono text-2xl font-semibold text-primary/80">{item.step}</span>
                  <h3 className="mt-4 text-base font-semibold text-foreground">{item.title}</h3>
                  <p className="mt-2 text-sm leading-6 text-muted-foreground">{item.description}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Use cases */}
        <section id="use-cases" className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
          <div className="max-w-2xl">
            <p className="font-mono text-xs uppercase tracking-widest text-primary">Enterprise use cases</p>
            <h2 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">
              Designed for teams where meeting authenticity matters
            </h2>
          </div>

          <div className="mt-12 grid gap-6 md:grid-cols-2">
            {USE_CASES.map((useCase) => {
              const Icon = useCase.icon;
              return (
                <div key={useCase.title} className="flex gap-4 rounded-xl border border-border bg-card p-6">
                  <div className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <Icon className="size-5" aria-hidden="true" />
                  </div>
                  <div>
                    <p className="font-mono text-[10px] uppercase tracking-wider text-primary">{useCase.tag}</p>
                    <h3 className="mt-1 text-lg font-semibold text-foreground">{useCase.title}</h3>
                    <p className="mt-2 text-sm leading-6 text-muted-foreground">{useCase.description}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Trust & Security */}
        <section id="security" className="border-y border-border bg-sidebar">
          <div className="mx-auto grid max-w-7xl items-center gap-12 px-4 py-20 sm:px-6 lg:grid-cols-2 lg:px-8">
            <div>
              <p className="font-mono text-xs uppercase tracking-widest text-primary">Trust & security posture</p>
              <h2 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">
                Privacy by architecture, accountability by design
              </h2>
              <p className="mt-4 text-base leading-7 text-muted-foreground">
                Raw media sampling stays in the browser. Case records and review data use Lovable Cloud; workspace owners must configure and verify server-side access and retention policies before relying on them for investigations.
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Button asChild>
                  <Link to={primaryHref}>Launch Secure Workspace</Link>
                </Button>
                <Button asChild variant="outline">
                  <Link to="/auth">Sign in with SSO / Email</Link>
                </Button>
              </div>
            </div>

            <div className="rounded-xl border border-border bg-card p-6 sm:p-8">
              <div className="flex items-center gap-3 border-b border-border pb-4">
                <ShieldCheck className="size-5 text-chart-1" aria-hidden="true" />
                <h3 className="text-sm font-semibold uppercase tracking-wider">Security Controls Matrix</h3>
              </div>
              <ul className="mt-5 space-y-3.5">
                {TRUST_GUARANTEES.map((guarantee) => (
                  <li key={guarantee} className="flex items-start gap-3 text-sm text-muted-foreground">
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-chart-1" aria-hidden="true" />
                    <span>{guarantee}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* Final CTA */}
        <section className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
          <div className="relative overflow-hidden rounded-2xl border border-primary/30 bg-card px-6 py-12 text-center shadow-xl sm:px-12 sm:py-16">
            <p className="font-mono text-xs uppercase tracking-widest text-primary">Ready to investigate</p>
            <h2 className="mx-auto mt-3 max-w-2xl text-3xl font-semibold tracking-tight sm:text-4xl">
              Bring organized media review and clear case documentation to every investigation.
            </h2>
            <p className="mx-auto mt-4 max-w-xl text-sm leading-6 text-muted-foreground sm:text-base">
              Create an investigator account, run browser-local exploratory signal sampling, and export a client-generated case summary.
            </p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <Button asChild size="lg" className="h-11 px-7">
                <Link to={primaryHref}>
                  {primaryLabel}
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Link>
              </Button>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-border bg-background">
        <div className="mx-auto flex max-w-7xl flex-col justify-between gap-6 px-4 py-10 sm:flex-row sm:items-center sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <div className="flex size-8 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <ShieldCheck className="size-4" aria-hidden="true" />
            </div>
            <div>
              <p className="text-sm font-semibold">MeetShield Evidence Vault</p>
              <p className="font-mono text-[10px] uppercase text-muted-foreground">
                On-device sampling · Private case records
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-6 text-xs text-muted-foreground">
            <a href="#features" className="hover:text-foreground">Features</a>
            <a href="#how-it-works" className="hover:text-foreground">Architecture</a>
            <a href="#security" className="hover:text-foreground">Security</a>
            <Link to="/auth" className="hover:text-foreground">Investigator Sign-In</Link>
          </div>
          <p className="font-mono text-[11px] text-muted-foreground">
            © {new Date().getFullYear()} MeetShield · Human judgment always
          </p>
        </div>
      </footer>
    </div>
  );
}
