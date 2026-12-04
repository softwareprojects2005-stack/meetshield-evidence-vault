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
      "Analyze meeting recordings locally via Web Audio and frame-level canvas signal processing. Raw video never leaves your device unless you opt in.",
  },
  {
    icon: Waves,
    title: "AV-Sync & Lip-Motion Correlation",
    description:
      "Measure audio speech energy against lower-face motion dynamics across sliding time windows to detect dubbed or lip-synced manipulation.",
  },
  {
    icon: Activity,
    title: "rPPG Vital-Signal Coherence",
    description:
      "Extract remote photoplethysmography (rPPG) green-channel periodicity and quality-gate metrics to surface synthetic face-swap artifacts.",
  },
  {
    icon: HardDrive,
    title: "Policy-Driven Retention Vault",
    description:
      "Enforce Zero-Retention, 30/90/365-day auto-expiry, or Legal Hold per case with manual purge controls and virus-scan-ready upload checks.",
  },
  {
    icon: UserCheck,
    title: "Accountable Review Dispositions",
    description:
      "Role-gated Approve, Reject, Flag, and Escalate workflows with mandatory rationale notes, full decision history, and status tracking.",
  },
  {
    icon: FileText,
    title: "Signed PDF Forensic Dossiers",
    description:
      "Generate branded, audit-ready PDF reports containing SHA-256 digests, confidence telemetry, evidence timelines, and reviewer sign-off.",
  },
];

const WORKFLOW_STEPS = [
  {
    step: "01",
    title: "Create Case & Ingest Locally",
    description:
      "Open a private investigation record and load meeting video or audio directly in your browser. A SHA-256 media digest is computed immediately on-device.",
  },
  {
    step: "02",
    title: "Multi-Signal Forensic Pipeline",
    description:
      "Run Quality Gate, AV-Sync cross-correlation, rPPG pulse coherence, and fusion scoring to build an explainable timestamped evidence timeline.",
  },
  {
    step: "03",
    title: "Retention & Human Disposition",
    description:
      "Select whether raw media stays purely local or enters private owner-scoped storage with auto-expiry, then record an Approve, Reject, Flag, or Escalate decision.",
  },
  {
    step: "04",
    title: "Export PDF & Append-Only Audit",
    description:
      "Download a court- and compliance-ready PDF report backed by immutable database triggers and a complete chain-of-custody activity trail.",
  },
];

const USE_CASES = [
  {
    icon: Building2,
    tag: "Finance & Executive Security",
    title: "Executive Impersonation Defense",
    description:
      "Verify suspect treasury or wire-transfer video briefings before releasing funds, without exposing confidential board recordings to third-party clouds.",
  },
  {
    icon: Scale,
    tag: "Legal & Compliance",
    title: "E-Discovery & Legal Hold Audits",
    description:
      "Maintain defensible SHA-256 chains of custody, enforce legal-hold retention windows, and export standardized PDF forensic summaries for counsel.",
  },
  {
    icon: Fingerprint,
    tag: "Talent & HR Trust",
    title: "Remote Candidate Verification",
    description:
      "Investigate suspected proxy interviews or real-time deepfake overlays with objective AV-sync lag and signal-coherence diagnostics.",
  },
  {
    icon: FileSpreadsheet,
    tag: "SOC & Trust Teams",
    title: "Incident Escalation Triage",
    description:
      "Standardize how analysts flag anomalous calls, escalate high-risk cases to lead reviewers, and audit every decision across teams.",
  },
];

const TRUST_GUARANTEES = [
  "Zero-egress media analysis: raw meeting video stays in browser memory unless explicitly retained",
  "Row-Level Security (RLS) & private case-owner-scoped storage bucket isolation",
  "Role-Based Access Control (Admin, Lead Investigator, Reviewer, Analyst)",
  "Virus-scan-ready file validation with magic-byte checks, MIME allowlists, and SHA-256 integrity",
  "Append-only Postgres & vault audit logging for every case, retention, and review action",
  "GDPR & enterprise data-minimization aligned retention auto-expiry policies",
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
                Zero-egress meeting forensics
              </div>
              <h1 className="mt-6 text-4xl font-bold tracking-tight text-foreground sm:text-5xl lg:text-[3.25rem] lg:leading-[1.12]">
                Verify high-stakes meetings without exposing raw video.
              </h1>
              <p className="mt-5 max-w-xl text-base leading-7 text-muted-foreground sm:text-lg">
                MeetShield combines browser-native AV-sync, rPPG vital-signal coherence, policy-driven evidence retention, and human-in-the-loop review workflows inside a private investigation vault.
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
                  <dt className="font-mono text-[10px] uppercase text-muted-foreground">Custody integrity</dt>
                  <dd className="mt-1 text-lg font-semibold tabular-nums">SHA-256 + RLS</dd>
                </div>
                <div>
                  <dt className="font-mono text-[10px] uppercase text-muted-foreground">Disposition output</dt>
                  <dd className="mt-1 text-lg font-semibold tabular-nums">Signed PDF</dd>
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
              Built for accountable forensic investigation teams
            </h2>
            <p className="mt-3 text-base leading-7 text-muted-foreground">
              Every module separates sensitive local media inspection from tamper-evident cloud case records and compliance reporting.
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
                  From raw recording to defensible verdict in four steps
                </h2>
              </div>
              <span className="inline-flex items-center gap-2 font-mono text-xs uppercase text-muted-foreground">
                <Clock3 className="size-4 text-primary" aria-hidden="true" /> Sub-second case sync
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
                MeetShield eliminates unnecessary media egress. Investigators analyze recordings in their local browser runtime while Postgres RLS, private storage policies, and append-only audit trails protect every disposition.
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
              Bring explainable forensics and verifiable custody to every review.
            </h2>
            <p className="mx-auto mt-4 max-w-xl text-sm leading-6 text-muted-foreground sm:text-base">
              Create your investigator account, run browser-native signal diagnostics on meeting media, and export compliant PDF evidence dossiers in minutes.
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
                Zero-egress forensics · Private case custody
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
