import { useEffect, useRef, useState, type ChangeEvent } from "react";
import {
  Activity,
  Cpu,
  FileVideo2,
  LoaderCircle,
  Play,
  ShieldAlert,
  ShieldCheck,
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
  runBrowserForensicAnalysis,
  type ForensicAnalysisReport,
  type ForensicProgressStage,
} from "@/lib/forensic-engine";
import type { FaceSamplingResult } from "@/lib/forensic/face-observation";
import { formatTimestamp, type SupportedLanguage } from "@/lib/preferences";
import { hasPermission, type UserRole } from "@/lib/rbac";
import {
  RELATIONAL_WORKFLOW_WRITES_AVAILABLE,
  WORKFLOW_PERSISTENCE_BLOCKED_MESSAGE,
} from "@/lib/workflow-persistence";

const STAGE_LABELS: Record<ForensicProgressStage, string> = {
  INSPECTING_FILE: "Checking file size, type, and signature...",
  CHECKING_MEDIA_LIMITS: "Checking media duration and resolution...",
  DECODING_MEDIA: "Sampling media locally in this browser...",
  QUALITY_ASSESSMENT: "Assessing technical signal quality...",
  FACE_QUALITY_ASSESSMENT: "Assessing local face-sampling coverage...",
  EVIDENCE_MAPPING: "Mapping samples to media timestamps...",
  FINALIZING: "Finalizing an inconclusive, explainable report...",
};

export function ForensicAnalyzerPanel({
  savedReport,
  legacyReportNeedsReview,
  role,
  language,
  timezone,
  onSaveReport,
  onSelectedLocalFile,
}: {
  savedReport: ForensicAnalysisReport | null;
  legacyReportNeedsReview: boolean;
  role: UserRole;
  language: SupportedLanguage;
  timezone: string;
  onSaveReport: (report: ForensicAnalysisReport) => Promise<void>;
  onSelectedLocalFile?: (file: File | null) => void;
}) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [activeReport, setActiveReport] = useState<ForensicAnalysisReport | null>(savedReport);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [stage, setStage] = useState<ForensicProgressStage>("INSPECTING_FILE");
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const [faceSampling, setFaceSampling] = useState<FaceSamplingResult | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);

  const displayReport = activeReport ?? savedReport;
  const canAnalyze = hasPermission(role, "analysis:run");

  useEffect(() => {
    if (!selectedFile) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(selectedFile);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [selectedFile]);

  useEffect(() => {
    const video = previewVideoRef.current;
    if (!video) return;
    return () => {
      video.pause();
      video.removeAttribute("src");
      video.load();
    };
  }, [previewUrl]);

  useEffect(
    () => () => {
      const controller = abortControllerRef.current;
      abortControllerRef.current = null;
      controller?.abort();
    },
    [],
  );

  async function executeScan(file: File) {
    if (!canAnalyze) {
      toast.error("Your role does not allow running forensic analysis.");
      return;
    }
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setError("");
    setSelectedFile(file);
    setFaceSampling(null);
    onSelectedLocalFile?.(file);
    setRunning(true);
    setProgress(5);
    try {
      const result = await runBrowserForensicAnalysis(
        file,
        (nextStage, pct) => {
          setStage(nextStage);
          setProgress(pct);
        },
        controller.signal,
        (nextFaceSampling) => setFaceSampling(nextFaceSampling),
      );
      if (controller.signal.aborted) return;
      setActiveReport(result);
      toast.success("Browser-local sampling complete. The outcome remains inconclusive.");
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return;
      const msg = err instanceof Error ? err.message : "Forensic scan could not complete.";
      setError(msg);
      toast.error(msg);
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
        setRunning(false);
      }
    }
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) void executeScan(file);
  }

  function clearSelection() {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setRunning(false);
    setSelectedFile(null);
    setActiveReport(null);
    setFaceSampling(null);
    setProgress(0);
    setError("");
    onSelectedLocalFile?.(null);
  }

  async function handleSaveToCase() {
    if (!displayReport) return;
    if (!RELATIONAL_WORKFLOW_WRITES_AVAILABLE) {
      toast.error(WORKFLOW_PERSISTENCE_BLOCKED_MESSAGE);
      return;
    }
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
              <h2 className="text-base font-semibold">On-Device Signal Sampler</h2>
              <Badge variant="outline" className="font-mono text-[10px] uppercase">
                Browser-local media
              </Badge>
            </div>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              Raw media is processed locally by this workflow and is not uploaded. Structural checks
              are not malware scanning; results are exploratory and always inconclusive.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90">
              <Upload className="size-4" aria-hidden="true" />
              <span>Analyze local media</span>
              <input
                type="file"
                accept="video/mp4,video/webm,video/quicktime"
                className="sr-only"
                disabled={running || !canAnalyze}
                onChange={handleFileChange}
              />
            </label>
          </div>
        </div>

        {selectedFile && !running && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-muted/30 px-4 py-2.5 text-xs">
            <span className="flex items-center gap-2 font-medium">
              <FileVideo2 className="size-4 text-primary" aria-hidden="true" />
              {selectedFile.name} ({(selectedFile.size / 1024).toFixed(1)} KB)
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => void executeScan(selectedFile)}
            >
              <Play className="size-3.5" aria-hidden="true" /> Re-run scan
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={clearSelection}>
              Clear local media
            </Button>
          </div>
        )}

        {previewUrl && (
          <div className="mt-4 overflow-hidden rounded-lg border border-border bg-black">
            <video
              ref={previewVideoRef}
              src={previewUrl}
              controls
              muted
              playsInline
              preload="metadata"
              className="mx-auto max-h-[28rem] w-full"
              aria-label="Local media preview"
            />
            <p className="px-3 py-2 text-[11px] text-white/80">
              Local preview only. Closing or clearing this selection releases its temporary object
              URL.
            </p>
          </div>
        )}

        {running && (
          <div className="mt-5 space-y-2.5 rounded-lg border border-primary/25 bg-primary/5 p-4">
            <div className="flex items-center justify-between gap-3 text-xs" role="status">
              <span className="flex items-center gap-2 font-medium text-foreground">
                <LoaderCircle className="size-4 animate-spin text-primary" aria-hidden="true" />
                {STAGE_LABELS[stage]}
              </span>
              <span className="font-mono text-primary tabular-nums">{progress}%</span>
            </div>
            <Progress value={progress} aria-label="Forensic analysis progress" />
            <Button type="button" size="sm" variant="outline" onClick={clearSelection}>
              Cancel analysis
            </Button>
          </div>
        )}

        {error && (
          <div
            className="mt-4 flex items-start gap-2.5 rounded-lg border border-destructive/35 bg-destructive/10 p-3.5 text-xs text-foreground"
            role="alert"
          >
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
                <span className="font-mono text-xs text-muted-foreground">
                  {displayReport.reportId}
                </span>
                <Badge variant="outline">
                  Structural check: {displayReport.scanResult.status} · not malware-scanned
                </Badge>
                <Badge variant="secondary">{displayReport.interpretation.outcome}</Badge>
              </div>
              <h3 className="text-2xl font-semibold">Exploratory measurements only</h3>
              <p className="max-w-3xl text-sm leading-6 text-muted-foreground">
                These browser-derived values are not validated forensic findings and must not be
                used to infer authenticity, identity, or physiological state. Human expert review
                and validated tools are required.
              </p>
              <p className="font-mono text-[11px] text-muted-foreground">
                SHA-256: {displayReport.sha256} · Analyzed{" "}
                {formatTimestamp(displayReport.analyzedAt, { language, timezone })}
              </p>
            </div>

            {activeReport && (
              <Button
                type="button"
                disabled={saving || !RELATIONAL_WORKFLOW_WRITES_AVAILABLE}
                onClick={() => void handleSaveToCase()}
                className="shrink-0"
              >
                {saving ? (
                  <LoaderCircle className="animate-spin" aria-hidden="true" />
                ) : (
                  <ShieldCheck aria-hidden="true" />
                )}
                Save report to case
              </Button>
            )}
          </div>
          {!RELATIONAL_WORKFLOW_WRITES_AVAILABLE && activeReport && (
            <p
              className="rounded-md border border-chart-2/35 bg-chart-2/10 p-3 text-xs leading-5 text-foreground"
              role="status"
            >
              {WORKFLOW_PERSISTENCE_BLOCKED_MESSAGE} The current analysis remains in this browser
              session only.
            </p>
          )}

          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-xl border border-border bg-card p-5">
              <p className="font-mono text-[10px] uppercase text-muted-foreground">
                Average video luminance
              </p>
              <p className="mt-2 font-mono text-2xl font-semibold tabular-nums">
                {displayReport.measurements.averageLuminance}
              </p>
              <p className="mt-2 text-xs text-muted-foreground">
                Mean sampled pixel luminance (0–255).
              </p>
            </div>

            <div className="rounded-xl border border-border bg-card p-5">
              <p className="font-mono text-[10px] uppercase text-muted-foreground">
                Average frame edge difference
              </p>
              <p className="mt-2 font-mono text-2xl font-semibold tabular-nums">
                {displayReport.measurements.averageFrameEdgeDifference}
              </p>
              <p className="mt-2 text-xs text-muted-foreground">
                Mean sampled neighboring-pixel luminance difference.
              </p>
            </div>

            <div className="rounded-xl border border-border bg-card p-5">
              <p className="font-mono text-[10px] uppercase text-muted-foreground">
                Normalized-window activity correlation
              </p>
              <p className="mt-2 font-mono text-2xl font-semibold tabular-nums">
                {displayReport.measurements.activityCorrelation ?? "N/A"}
              </p>
              <p className="mt-2 text-xs text-muted-foreground">
                Pearson correlation by normalized window index only. Source timestamps and track
                offsets are not aligned; this is not an AV-sync test.
              </p>
            </div>

            <div className="rounded-xl border border-border bg-card p-5">
              <p className="font-mono text-[10px] uppercase text-muted-foreground">
                Sampled audio RMS range
              </p>
              <p className="mt-2 font-mono text-2xl font-semibold tabular-nums">
                {displayReport.measurements.sampledAudioDynamicRangeDb === null
                  ? "N/A"
                  : `${displayReport.measurements.sampledAudioDynamicRangeDb} dB`}
              </p>
              <p className="mt-2 text-xs text-muted-foreground">
                Approximate max-to-min RMS ratio where audio decoding was available; not SNR.
              </p>
            </div>
          </div>

          <section
            className="rounded-xl border border-border bg-card p-5 sm:p-6"
            aria-labelledby="quality-heading"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 id="quality-heading" className="text-sm font-semibold">
                Technical quality gates
              </h3>
              <Badge variant={displayReport.quality.status === "LIMITED" ? "outline" : "secondary"}>
                {displayReport.quality.status.replaceAll("_", " ")}
              </Badge>
            </div>
            <p className="mt-2 text-xs leading-5 text-muted-foreground">
              Quality warnings describe input suitability only. Missing or weak signals are not
              evidence of manipulation. Native frame rate and face coverage are not measured. Rule
              set: {displayReport.quality.rulesVersion}.
            </p>
            <ul className="mt-3 space-y-2">
              {displayReport.quality.findings.map((finding) => (
                <li key={finding.code} className="flex items-start gap-2 text-xs">
                  <span
                    className={
                      finding.severity === "WARNING"
                        ? "mt-0.5 size-2 shrink-0 rounded-full bg-chart-2"
                        : "mt-0.5 size-2 shrink-0 rounded-full bg-primary"
                    }
                    aria-hidden="true"
                  />
                  <span>{finding.message}</span>
                </li>
              ))}
            </ul>
            <div className="mt-4 grid gap-2 border-t border-border pt-3 text-xs text-muted-foreground sm:grid-cols-2">
              <p>AV synchronization: unavailable (not measured)</p>
              <p>rPPG: unavailable (no face landmarks or validated signal pipeline)</p>
              <p>
                Video brightness screen:{" "}
                {displayReport.quality.video.brightness.toLowerCase().replaceAll("_", " ")}
              </p>
              <p>
                Mean sampled frame-to-frame pixel change:{" "}
                {displayReport.quality.video.averageSampledMotion === null
                  ? "unavailable"
                  : `${(displayReport.quality.video.averageSampledMotion * 100).toFixed(2)}% normalized pixel change`}
              </p>
              <p>
                Audio decoded: {displayReport.mediaSpecs.hasAudio ? "available" : "unavailable"}
              </p>
              <p>
                Audio duration:{" "}
                {displayReport.quality.audio.durationSec === null
                  ? "unavailable"
                  : `${displayReport.quality.audio.durationSec.toFixed(2)}s`}
              </p>
              <p>
                Audio clipping sample fraction:{" "}
                {displayReport.quality.audio.clippingSampleFraction === null
                  ? "unavailable"
                  : `${(displayReport.quality.audio.clippingSampleFraction * 100).toFixed(2)}%`}
              </p>
              <p>
                Silent-window fraction:{" "}
                {displayReport.quality.audio.silentWindowFraction === null
                  ? "unavailable"
                  : `${(displayReport.quality.audio.silentWindowFraction * 100).toFixed(1)}%`}
              </p>
            </div>
          </section>

          {faceSampling && (
            <section
              className="rounded-xl border border-border bg-card p-5 sm:p-6"
              aria-labelledby="face-quality-heading"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 id="face-quality-heading" className="text-sm font-semibold">
                  Browser face-sampling foundation
                </h3>
                <Badge variant="outline" className="font-mono text-[10px] uppercase">
                  {faceSampling.quality.status.replaceAll("_", " ")}
                </Badge>
              </div>
              <p className="mt-2 text-xs leading-5 text-muted-foreground">
                MediaPipe face geometry is technical sampling only. It does not identify a person or
                indicate authenticity or manipulation.
              </p>
              <div className="mt-4 grid gap-2 border-t border-border pt-3 text-xs text-muted-foreground sm:grid-cols-2">
                <p>
                  Processor:{" "}
                  {faceSampling.quality.processorStatus.toLowerCase().replaceAll("_", " ")}
                </p>
                <p>
                  Successful samples:{" "}
                  {faceSampling.quality.successfulSampleFraction === null
                    ? "unavailable"
                    : `${(faceSampling.quality.successfulSampleFraction * 100).toFixed(1)}%`}
                </p>
                <p>
                  Visible-face samples:{" "}
                  {faceSampling.quality.faceVisibleSampleFraction === null
                    ? "unavailable"
                    : `${(faceSampling.quality.faceVisibleSampleFraction * 100).toFixed(1)}%`}
                </p>
                <p>
                  Landmark coverage:{" "}
                  {faceSampling.quality.landmarkAvailableSampleFraction === null
                    ? "unavailable"
                    : `${(faceSampling.quality.landmarkAvailableSampleFraction * 100).toFixed(1)}%`}
                </p>
                <p>Timestamp gaps: {faceSampling.quality.timestampGapCount}</p>
                <p>Missing observations: {faceSampling.quality.missingObservationCount}</p>
              </div>
            </section>
          )}

          <div className="rounded-xl border border-border bg-card p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-4">
              <div className="flex items-center gap-2">
                <Waves className="size-4 text-primary" aria-hidden="true" />
                <h3 className="text-sm font-semibold">Normalized-window activity comparison</h3>
              </div>
              <span className="font-mono text-[10px] uppercase text-muted-foreground">
                {displayReport.sampling.sampleCount} windows · {displayReport.mediaSpecs.width}x
                {displayReport.mediaSpecs.height}
              </span>
            </div>
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={displayReport.timeline}
                  margin={{ top: 8, right: 12, left: -16, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                  <XAxis
                    dataKey="sampleIndex"
                    tickFormatter={(v) => `W${v}`}
                    tick={{ fontSize: 11 }}
                  />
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
                    dataKey="audioEnergy"
                    name="Audio energy (decoder-zero-origin bucket)"
                    stroke="var(--chart-1)"
                    fill="var(--chart-1)"
                    fillOpacity={0.18}
                    strokeWidth={2}
                  />
                  <Area
                    type="monotone"
                    dataKey="frameChange"
                    name="Video frame pixel difference"
                    stroke="var(--chart-4)"
                    fill="var(--chart-4)"
                    fillOpacity={0.1}
                    strokeWidth={1.5}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-card p-5 sm:p-6">
            <div className="flex items-center gap-2 border-b border-border pb-4">
              <Activity className="size-4 text-primary" aria-hidden="true" />
              <h3 className="text-sm font-semibold">
                Sample timeline ({displayReport.timeline.length} windows)
              </h3>
            </div>
            <ol className="divide-y divide-border">
              {displayReport.timeline.map((evt) => (
                <li key={evt.id} className="flex items-start gap-3.5 py-3.5">
                  <span
                    className="mt-1.5 size-2 shrink-0 rounded-full bg-primary"
                    aria-hidden="true"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-medium">
                        {previewVideoRef.current ? (
                          <button
                            type="button"
                            className="mr-2 font-mono text-xs text-primary underline-offset-2 hover:underline"
                            onClick={() => {
                              if (previewVideoRef.current) {
                                previewVideoRef.current.pause();
                                previewVideoRef.current.currentTime = evt.timestampSec;
                              }
                            }}
                            aria-label={`Seek local media to ${evt.timestampSec} seconds`}
                          >
                            @{evt.timestampSec}s
                          </button>
                        ) : (
                          <span className="mr-2 font-mono text-xs text-primary">
                            @{evt.timestampSec}s
                          </span>
                        )}
                        {evt.label}
                      </p>
                      <span className="font-mono text-[10px] uppercase text-muted-foreground">
                        Audio {evt.audioEnergy === null ? "N/A" : `${evt.audioEnergy}/100`} · Pixel
                        change {evt.frameChange === null ? "N/A" : `${evt.frameChange}/100`}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      Video source time {evt.timestampSec}s · audio bucket time{" "}
                      {evt.audioTimestampSec === null
                        ? "unavailable"
                        : `${evt.audioTimestampSec}s from decoded zero`}
                    </p>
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
          <h3 className="mt-4 text-base font-semibold">No signal sample recorded yet</h3>
          <p className="mt-1 max-w-md text-xs leading-5 text-muted-foreground">
            Upload a local video with audio and video streams to inspect exploratory browser
            measurements.
          </p>
          {legacyReportNeedsReview && (
            <p className="mt-3 max-w-md text-xs leading-5 text-chart-2" role="status">
              A previously saved report used unsupported authenticity metrics and is hidden. Re-run
              sampling to create a current report.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
