import { useState, type ChangeEvent } from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  FileVideo2,
  LoaderCircle,
  Play,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Upload,
  Waves,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import {
  generateSyntheticSampleClip,
  runBrowserForensicAnalysis,
  type ForensicAnalysisReport,
  type ForensicProgressStage,
  type RiskLevel,
  type TimelineSeverity,
} from "@/lib/forensic-engine";
import { formatTimestamp, type SupportedLanguage } from "@/lib/preferences";
import { hasPermission, type UserRole } from "@/lib/rbac";

const STAGE_LABELS: Record<ForensicProgressStage, string> = {
  INSPECTING_FILE: "Running SHA-256 hash & magic-byte virus scan...",
  DECODING_MEDIA: "Decoding audio & sampling video frames locally...",
  QUALITY_GATE: "Evaluating luminance, sharpness, and audio SNR...",
  AV_SYNC: "Measuring AV-sync & lip-motion cross-correlation...",
  RPPG_COHERENCE: "Extracting facial rPPG green-channel periodicity...",
  FUSION_RULES: "Computing explainable fusion confidence score...",
};

function riskBadgeStyle(risk: RiskLevel): string {
  switch (risk) {
    case "LOW_RISK":
      return "border-chart-1/35 bg-chart-1/10 text-chart-1";
    case "MODERATE_RISK":
      return "border-chart-2/35 bg-chart-2/10 text-chart-2";
    case "HIGH_RISK":
      return "border-destructive/35 bg-destructive/10 text-destructive";
    case "INCONCLUSIVE":
      return "border-muted-foreground/30 bg-muted text-muted-foreground";
  }
}

function severityDotStyle(severity: TimelineSeverity): string {
  switch (severity) {
    case "PASS":
      return "bg-chart-1";
    case "INFO":
      return "bg-primary";
    case "WARN":
      return "bg-chart-2";
    case "CRITICAL":
      return "bg-destructive";
  }
}

export function ForensicAnalyzerPanel({
  savedReport,
  role,
  language,
  timezone,
  onSaveReport,
  onSelectedLocalFile,
}: {
  savedReport: ForensicAnalysisReport | null;
  role: UserRole;
  language: SupportedLanguage;
  timezone: string;
  onSaveReport: (report: ForensicAnalysisReport) => Promise<void>;
  onSelectedLocalFile?: (file: File) => void;
}) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [activeReport, setActiveReport] = useState<ForensicAnalysisReport | null>(savedReport);
  const [running, setRunning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [stage, setStage] = useState<ForensicProgressStage>("INSPECTING_FILE");
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");

  const displayReport = activeReport ?? savedReport;
  const canAnalyze = hasPermission(role, "analysis:run");

  async function executeScan(file: File) {
    if (!canAnalyze) {
      toast.error("Your role does not allow running forensic analysis.");
      return;
    }
    setError("");
    setSelectedFile(file);
    onSelectedLocalFile?.(file);
    setRunning(true);
    setProgress(5);
    try {
      const result = await runBrowserForensicAnalysis(file, (nextStage, pct) => {
        setStage(nextStage);
        setProgress(pct);
      });
      setActiveReport(result);
      toast.success(`On-device scan complete: ${result.overallConfidence}% confidence.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Forensic scan could not complete.";
      setError(msg);
      toast.error(msg);
    } finally {
      setRunning(false);
    }
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (file) void executeScan(file);
  }

  async function handleRunSynthetic(variant: "authentic" | "tampered") {
    if (!canAnalyze) return;
    setError("");
    setRunning(true);
    setProgress(5);
    setStage("INSPECTING_FILE");
    try {
      const sampleFile = await generateSyntheticSampleClip(variant);
      await executeScan(sampleFile);
    } catch (err) {
      setRunning(false);
      toast.error(err instanceof Error ? err.message : "Could not generate synthetic sample.");
    }
  }

  async function handleSaveToCase() {
    if (!displayReport) return;
    setSaving(true);
    try {
      await onSaveReport(displayReport);
      toast.success("Forensic report saved to case vault (raw media kept on-device).");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save forensic report.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Ingestion & Trigger Card */}
      <div className="rounded-xl border border-border bg-card p-5 sm:p-6">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div>
            <div className="flex items-center gap-2">
              <Cpu className="size-4 text-primary" aria-hidden="true" />
              <h2 className="text-base font-semibold">Browser-Native Forensic Analyzer</h2>
              <Badge variant="outline" className="font-mono text-[10px] uppercase">
                Zero-egress
              </Badge>
            </div>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              Select a meeting video or audio file (.mp4, .webm, .mov, .wav, .mp3) to run Quality Gate, AV-Sync, rPPG, and fusion diagnostics locally.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90">
              <Upload className="size-4" aria-hidden="true" />
              <span>Analyze local media</span>
              <input
                type="file"
                accept="video/mp4,video/webm,video/quicktime,audio/wav,audio/mpeg,audio/webm"
                className="sr-only"
                disabled={running || !canAnalyze}
                onChange={handleFileChange}
              />
            </label>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={running || !canAnalyze}
              onClick={() => void handleRunSynthetic("authentic")}
            >
              <Sparkles className="size-3.5 text-chart-1" aria-hidden="true" />
              Sample (Authentic)
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={running || !canAnalyze}
              onClick={() => void handleRunSynthetic("tampered")}
            >
              <AlertTriangle className="size-3.5 text-chart-3" aria-hidden="true" />
              Sample (Anomaly)
            </Button>
          </div>
        </div>

        {selectedFile && !running && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-muted/30 px-4 py-2.5 text-xs">
            <span className="flex items-center gap-2 font-medium">
              <FileVideo2 className="size-4 text-primary" aria-hidden="true" />
              {selectedFile.name} ({(selectedFile.size / 1024).toFixed(1)} KB)
            </span>
            <Button type="button" variant="ghost" size="sm" onClick={() => void executeScan(selectedFile)}>
              <Play className="size-3.5" aria-hidden="true" /> Re-run scan
            </Button>
          </div>
        )}

        {running && (
          <div className="mt-5 space-y-2.5 rounded-lg border border-primary/25 bg-primary/5 p-4" role="status">
            <div className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-2 font-medium text-foreground">
                <LoaderCircle className="size-4 animate-spin text-primary" aria-hidden="true" />
                {STAGE_LABELS[stage]}
              </span>
              <span className="font-mono text-primary tabular-nums">{progress}%</span>
            </div>
            <Progress value={progress} aria-label="Forensic analysis progress" />
          </div>
        )}

        {error && (
          <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-destructive/35 bg-destructive/10 p-3.5 text-xs text-foreground" role="alert">
            <ShieldAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}
      </div>

      {/* Results View */}
      {displayReport ? (
        <div className="space-y-6">
          <div className="flex flex-col justify-between gap-4 rounded-xl border border-border bg-card p-6 lg:flex-row lg:items-center">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="font-mono text-xs text-muted-foreground">{displayReport.reportId}</span>
                <Badge variant="outline" className={riskBadgeStyle(displayReport.riskLevel)}>
                  {displayReport.riskLevel.replace("_", " ")}
                </Badge>
                <span className="inline-flex items-center gap-1 font-mono text-[10px] uppercase text-chart-1">
                  <CheckCircle2 className="size-3" aria-hidden="true" />
                  Scan: {displayReport.scanResult.status}
                </span>
              </div>
              <h3 className="text-2xl font-semibold tabular-nums">
                Overall Authenticity Confidence: {displayReport.overallConfidence}%
              </h3>
              <p className="max-w-3xl text-sm leading-6 text-muted-foreground">{displayReport.verdictSummary}</p>
              <p className="font-mono text-[11px] text-muted-foreground">
                SHA-256: {displayReport.sha256} · Analyzed {formatTimestamp(displayReport.analyzedAt, { language, timezone })}
              </p>
            </div>

            {activeReport && (
              <Button type="button" disabled={saving} onClick={() => void handleSaveToCase()} className="shrink-0">
                {saving ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : <ShieldCheck aria-hidden="true" />}
                Save report to case
              </Button>
            )}
          </div>

          {/* Signal Breakdown Cards */}
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-xl border border-border bg-card p-5">
              <p className="font-mono text-[10px] uppercase text-muted-foreground">Quality Gate</p>
              <p className="mt-2 font-mono text-2xl font-semibold tabular-nums">
                {displayReport.qualityGate.passed ? "PASS" : "WARN"}
              </p>
              <p className="mt-2 text-xs text-muted-foreground">
                Luminance {displayReport.qualityGate.luminanceScore}/100 · Sharpness{" "}
                {displayReport.qualityGate.sharpnessScore}/100 · Audio SNR {displayReport.qualityGate.audioSnrDb} dB
              </p>
            </div>

            <div className="rounded-xl border border-border bg-card p-5">
              <p className="font-mono text-[10px] uppercase text-muted-foreground">AV-Sync & Lip Motion</p>
              <p className="mt-2 font-mono text-2xl font-semibold tabular-nums">
                {displayReport.avSync.score}%{" "}
                <span className="text-xs font-normal text-muted-foreground">
                  ({displayReport.avSync.estimatedLagMs >= 0 ? "+" : ""}
                  {displayReport.avSync.estimatedLagMs}ms)
                </span>
              </p>
              <p className="mt-2 text-xs text-muted-foreground">
                Status: {displayReport.avSync.status} · Cross-correlation {displayReport.avSync.correlation}
              </p>
            </div>

            <div className="rounded-xl border border-border bg-card p-5">
              <p className="font-mono text-[10px] uppercase text-muted-foreground">rPPG Vital Coherence</p>
              <p className="mt-2 font-mono text-2xl font-semibold tabular-nums">
                {displayReport.rppg.coherenceScore}%{" "}
                <span className="text-xs font-normal text-muted-foreground">
                  (~{displayReport.rppg.pulseBpm} BPM)
                </span>
              </p>
              <p className="mt-2 text-xs text-muted-foreground">
                Status: {displayReport.rppg.status} · Chrominance SNR {displayReport.rppg.snrDb} dB
              </p>
            </div>
          </div>

          {/* Telemetry Chart */}
          <div className="rounded-xl border border-border bg-card p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-4">
              <div className="flex items-center gap-2">
                <Waves className="size-4 text-primary" aria-hidden="true" />
                <h3 className="text-sm font-semibold">Temporal Confidence & AV-Motion Telemetry</h3>
              </div>
              <span className="font-mono text-[10px] uppercase text-muted-foreground">
                {displayReport.mediaSpecs.durationSec}s · {displayReport.mediaSpecs.width}x{displayReport.mediaSpecs.height}
              </span>
            </div>
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={displayReport.timeline} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                  <XAxis dataKey="timestampSec" tickFormatter={(v) => `${v}s`} tick={{ fontSize: 11 }} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                  <RechartsTooltip
                    contentStyle={{
                      backgroundColor: "var(--popover)",
                      borderColor: "var(--border)",
                      borderRadius: "8px",
                      fontSize: "12px",
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="confidence"
                    name="Confidence %"
                    stroke="var(--chart-1)"
                    fill="var(--chart-1)"
                    fillOpacity={0.18}
                    strokeWidth={2}
                  />
                  <Area
                    type="monotone"
                    dataKey="rppgScore"
                    name="rPPG Coherence %"
                    stroke="var(--chart-4)"
                    fill="var(--chart-4)"
                    fillOpacity={0.1}
                    strokeWidth={1.5}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Evidence Timeline */}
          <div className="rounded-xl border border-border bg-card p-5 sm:p-6">
            <div className="flex items-center gap-2 border-b border-border pb-4">
              <Activity className="size-4 text-primary" aria-hidden="true" />
              <h3 className="text-sm font-semibold">Evidence Timeline ({displayReport.timeline.length} windows)</h3>
            </div>
            <ol className="divide-y divide-border">
              {displayReport.timeline.map((evt) => (
                <li key={evt.id} className="flex items-start gap-3.5 py-3.5">
                  <span className={`mt-1.5 size-2 shrink-0 rounded-full ${severityDotStyle(evt.severity)}`} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-medium">
                        <span className="mr-2 font-mono text-xs text-primary">@{evt.timestampSec}s</span>
                        {evt.label}
                      </p>
                      <span className="font-mono text-[10px] uppercase text-muted-foreground">
                        {evt.severity} · {evt.confidence}% · {evt.avLagMs}ms lag
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">{evt.detail}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      ) : (
        <div className="flex flex-col items-center rounded-xl border border-dashed border-border bg-card/40 px-6 py-14 text-center">
          <FileVideo2 className="size-8 text-primary" aria-hidden="true" />
          <h3 className="mt-4 text-base font-semibold">No forensic scan recorded yet</h3>
          <p className="mt-1 max-w-md text-xs leading-5 text-muted-foreground">
            Upload a local meeting recording or run one of the synthetic sample clips above to inspect quality gate, AV-sync, rPPG, and evidence timeline metrics.
          </p>
        </div>
      )}
    </div>
  );
}
