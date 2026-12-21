import { Suspense, lazy, useEffect, useRef, useState, type ChangeEvent } from "react";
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
import { CaseAnalysisResultsSummary } from "@/components/CaseAnalysisResultsSummary";
import { Skeleton } from "@/components/ui/skeleton";
import { Progress } from "@/components/ui/progress";

const loadEvidenceReviewPanel = () =>
  import("@/components/EvidenceReviewPanel").then((m) => ({ default: m.EvidenceReviewPanel }));
const loadLiveScreeningPanel = () =>
  import("@/components/LiveScreeningPanel").then((m) => ({ default: m.LiveScreeningPanel }));

const EvidenceReviewPanel = lazy(loadEvidenceReviewPanel);
const LiveScreeningPanel = lazy(loadLiveScreeningPanel);
import type { LiveCompletedAnalysis } from "@/lib/forensic/live-streaming";
import {
  runBrowserForensicAnalysis,
  type ForensicAnalysisReport,
  type ForensicProgressStage,
} from "@/lib/forensic-engine";
import type { EvidenceBundle } from "@/lib/forensic/evidence-schema";
import type { RppgAcquisitionResult } from "@/lib/forensic/rppg-observation";
import type { RppgProcessingResult } from "@/lib/forensic/rppg-processing";
import type { FaceSamplingResult } from "@/lib/forensic/face-observation";
import { formatNumber, formatTimestamp, type SupportedLanguage } from "@/lib/preferences";
import { hasPermission, type UserRole } from "@/lib/rbac";
import {
  RELATIONAL_WORKFLOW_WRITES_AVAILABLE,
  WORKFLOW_PERSISTENCE_BLOCKED_MESSAGE,
} from "@/lib/workflow-persistence";
import { workspaceText, type WorkspaceCopyKey } from "@/lib/workspace-copy";

const STAGE_LABEL_KEYS: Record<ForensicProgressStage, WorkspaceCopyKey> = {
  INSPECTING_FILE: "Checking file size, type, and signature...",
  CHECKING_MEDIA_LIMITS: "Checking media duration and resolution...",
  DECODING_MEDIA: "Sampling media locally in this browser...",
  QUALITY_ASSESSMENT: "Assessing technical signal quality...",
  FACE_QUALITY_ASSESSMENT: "Assessing local face-sampling coverage...",
  RPPG_ACQUISITION: "Acquiring experimental facial RGB observations...",
  RPPG_PROCESSING: "Processing the experimental optical signal...",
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
  onSessionAnalysisChange,
}: {
  savedReport: ForensicAnalysisReport | null;
  legacyReportNeedsReview: boolean;
  role: UserRole;
  language: SupportedLanguage;
  timezone: string;
  onSaveReport: (report: ForensicAnalysisReport) => Promise<void>;
  onSelectedLocalFile?: (file: File | null) => void;
  onSessionAnalysisChange?: (session: {
    report: ForensicAnalysisReport | null;
    evidenceBundle: EvidenceBundle | null;
    faceSampling: FaceSamplingResult | null;
    rppgAcquisition: RppgAcquisitionResult | null;
    rppgProcessing: RppgProcessingResult | null;
  }) => void;
}) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [captureMode, setCaptureMode] = useState<"UPLOAD" | "LIVE">("UPLOAD");
  const [activeReport, setActiveReport] = useState<ForensicAnalysisReport | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [stage, setStage] = useState<ForensicProgressStage>("INSPECTING_FILE");
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const [faceSampling, setFaceSampling] = useState<FaceSamplingResult | null>(null);
  const [faceEvidenceBundle, setFaceEvidenceBundle] = useState<EvidenceBundle | null>(null);
  const [rppgAcquisition, setRppgAcquisition] = useState<RppgAcquisitionResult | null>(null);
  const [rppgProcessing, setRppgProcessing] = useState<RppgProcessingResult | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const mountedRef = useRef(true);
  const runIdRef = useRef(0);
  const text = (key: WorkspaceCopyKey, values?: Record<string, string | number>) =>
    workspaceText(language, key, values);

  const displayReport = activeReport ?? (selectedFile ? null : savedReport);
  const canAnalyze = hasPermission(role, "analysis:run");

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      runIdRef.current += 1;
      const controller = abortControllerRef.current;
      abortControllerRef.current = null;
      controller?.abort();
    };
  }, []);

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

  async function executeScan(file: File) {
    if (!canAnalyze) {
      toast.error(text("Your role does not allow running forensic analysis."));
      return;
    }
    abortControllerRef.current?.abort();
    const runId = ++runIdRef.current;
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const isCurrentRun = () =>
      mountedRef.current && runIdRef.current === runId && !controller.signal.aborted;

    setError("");
    setSelectedFile(file);
    setActiveReport(null);
    setFaceSampling(null);
    setFaceEvidenceBundle(null);
    setRppgAcquisition(null);
    setRppgProcessing(null);
    onSelectedLocalFile?.(file);
    onSessionAnalysisChange?.({
      report: null,
      evidenceBundle: null,
      faceSampling: null,
      rppgAcquisition: null,
      rppgProcessing: null,
    });
    setRunning(true);
    setStage("INSPECTING_FILE");
    setProgress(5);
    void loadEvidenceReviewPanel();

    let latestFaceSampling: FaceSamplingResult | null = null;
    let latestEvidenceBundle: EvidenceBundle | null = null;
    let latestRppgAcquisition: RppgAcquisitionResult | null = null;
    let latestRppgProcessing: RppgProcessingResult | null = null;

    try {
      const result = await runBrowserForensicAnalysis(
        file,
        (nextStage, pct) => {
          if (!isCurrentRun()) return;
          setStage(nextStage);
          setProgress(pct);
        },
        controller.signal,
        (nextFaceSampling) => {
          if (!isCurrentRun()) return;
          latestFaceSampling = nextFaceSampling;
          setFaceSampling(nextFaceSampling);
        },
        (nextBundle) => {
          if (!isCurrentRun()) return;
          latestEvidenceBundle = nextBundle;
          setFaceEvidenceBundle(nextBundle);
        },
        (nextBundle) => {
          if (!isCurrentRun()) return;
          latestEvidenceBundle = nextBundle;
          setFaceEvidenceBundle(nextBundle);
        },
        (nextRppg) => {
          if (!isCurrentRun()) return;
          latestRppgAcquisition = nextRppg;
          setRppgAcquisition(nextRppg);
        },
        (nextProcessing) => {
          if (!isCurrentRun()) return;
          latestRppgProcessing = nextProcessing;
          setRppgProcessing(nextProcessing);
        },
      );
      if (!isCurrentRun()) return;
      setActiveReport(result);
      onSessionAnalysisChange?.({
        report: result,
        evidenceBundle: latestEvidenceBundle,
        faceSampling: latestFaceSampling,
        rppgAcquisition: latestRppgAcquisition,
        rppgProcessing: latestRppgProcessing,
      });
      toast.success(text("Browser-local sampling complete. The outcome remains inconclusive."));
    } catch (err) {
      if ((err instanceof Error && err.name === "AbortError") || controller.signal.aborted) {
        return;
      }
      if (!mountedRef.current || runIdRef.current !== runId) return;
      const msg = err instanceof Error ? err.message : text("Forensic scan could not complete.");
      setActiveReport(null);
      setFaceSampling(null);
      setFaceEvidenceBundle(null);
      setRppgAcquisition(null);
      setRppgProcessing(null);
      onSessionAnalysisChange?.({
        report: null,
        evidenceBundle: null,
        faceSampling: null,
        rppgAcquisition: null,
        rppgProcessing: null,
      });
      setError(msg);
      toast.error(msg);
    } finally {
      if (mountedRef.current && runIdRef.current === runId) {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
        setRunning(false);
        if (controller.signal.aborted) {
          setProgress(0);
        }
      }
    }
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) void executeScan(file);
  }

  function releasePreviewFile() {
    setSelectedFile(null);
    onSelectedLocalFile?.(null);
    toast.info(
      text("Released local preview file and temporary object URL; session results remain."),
    );
  }

  function clearSelection() {
    runIdRef.current += 1;
    const controller = abortControllerRef.current;
    abortControllerRef.current = null;
    controller?.abort();
    setRunning(false);
    setSelectedFile(null);
    setActiveReport(null);
    setFaceSampling(null);
    setFaceEvidenceBundle(null);
    setRppgAcquisition(null);
    setRppgProcessing(null);
    setProgress(0);
    setError("");
    onSelectedLocalFile?.(null);
    onSessionAnalysisChange?.({
      report: null,
      evidenceBundle: null,
      faceSampling: null,
      rppgAcquisition: null,
      rppgProcessing: null,
    });
  }

  async function handleSaveToCase() {
    if (!displayReport) return;
    if (!RELATIONAL_WORKFLOW_WRITES_AVAILABLE) {
      toast.error(text(WORKFLOW_PERSISTENCE_BLOCKED_MESSAGE));
      return;
    }
    setSaving(true);
    try {
      await onSaveReport(displayReport);
      toast.success(text("Forensic report saved to case vault (raw media kept on-device)."));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : text("Could not save forensic report."));
    } finally {
      setSaving(false);
    }
  }

  function handleLiveCompleted(result: LiveCompletedAnalysis) {
    runIdRef.current += 1;
    const controller = abortControllerRef.current;
    abortControllerRef.current = null;
    controller?.abort();
    setRunning(false);
    setSelectedFile(null);
    onSelectedLocalFile?.(null);
    setActiveReport(result.report);
    setFaceSampling(result.faceSampling);
    setFaceEvidenceBundle(result.evidenceBundle);
    setRppgAcquisition(null);
    setRppgProcessing(null);
    setProgress(100);
    setError("");
    onSessionAnalysisChange?.({
      report: result.report,
      evidenceBundle: result.evidenceBundle,
      faceSampling: result.faceSampling,
      rppgAcquisition: null,
      rppgProcessing: null,
    });
    toast.success(text("Browser-local sampling complete. The outcome remains inconclusive."));
  }

  return (
    <div className="space-y-6">
      {/* Input Mode Switcher: Uploaded local media vs Live browser capture */}
      <div
        className="inline-flex rounded-lg border border-border bg-muted/30 p-1"
        role="group"
        aria-label={text("Forensic Analysis")}
      >
        <Button
          type="button"
          size="sm"
          variant={captureMode === "UPLOAD" ? "default" : "ghost"}
          onClick={() => setCaptureMode("UPLOAD")}
          disabled={running}
        >
          <Upload className="size-3.5" aria-hidden="true" />
          {text("Uploaded media")}
        </Button>
        <Button
          type="button"
          size="sm"
          variant={captureMode === "LIVE" ? "default" : "ghost"}
          onMouseEnter={() => void loadLiveScreeningPanel()}
          onFocus={() => void loadLiveScreeningPanel()}
          onClick={() => setCaptureMode("LIVE")}
          disabled={running}
        >
          <Activity className="size-3.5" aria-hidden="true" />
          {text("Live capture")}
        </Button>
      </div>

      {captureMode === "LIVE" ? (
        <Suspense fallback={<Skeleton className="h-64 w-full rounded-xl" aria-busy="true" />}>
          <LiveScreeningPanel
            language={language}
            canAnalyze={canAnalyze}
            onCompletedLiveAnalysis={handleLiveCompleted}
            onResetSession={clearSelection}
          />
        </Suspense>
      ) : (
        /* Ingestion & Trigger Card */
        <div className="rounded-xl border border-border bg-card p-5 sm:p-6">
          <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
            <div>
              <div className="flex items-center gap-2">
                <Cpu className="size-4 text-primary" aria-hidden="true" />
                <h2 className="text-base font-semibold">{text("On-Device Signal Sampler")}</h2>
                <Badge variant="outline" className="font-mono text-[10px] uppercase">
                  {text("Browser-local media")}
                </Badge>
              </div>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                {text(
                  "Raw media is processed locally by this workflow and is not uploaded. Structural checks are not malware scanning; results are exploratory and always inconclusive.",
                )}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90">
                <Upload className="size-4" aria-hidden="true" />
                <span>{text("Analyze local media")}</span>
                <input
                  type="file"
                  accept="video/mp4,video/webm,video/quicktime,audio/wav,audio/x-wav,audio/mpeg,audio/mp3,audio/ogg,.mp4,.mov,.webm,.wav,.mp3,.ogg"
                  className="sr-only"
                  disabled={running || !canAnalyze}
                  onChange={handleFileChange}
                />
              </label>
            </div>
          </div>

          {!running && (selectedFile || activeReport) && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-muted/30 px-4 py-2.5 text-xs">
              <span className="flex min-w-0 items-center gap-2 break-all font-medium">
                <FileVideo2 className="size-4 shrink-0 text-primary" aria-hidden="true" />
                {selectedFile
                  ? `${selectedFile.name} (${formatNumber(selectedFile.size / 1024, language, {
                      minimumFractionDigits: 1,
                      maximumFractionDigits: 1,
                    })} KB)`
                  : text(
                      "Temporary media preview released · session report preserved in browser memory",
                    )}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {selectedFile && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => void executeScan(selectedFile)}
                  >
                    <Play className="size-3.5" aria-hidden="true" /> {text("Re-run scan")}
                  </Button>
                )}
                {selectedFile && activeReport && (
                  <Button type="button" variant="outline" size="sm" onClick={releasePreviewFile}>
                    {text("Release preview file")}
                  </Button>
                )}
                <Button type="button" variant="outline" size="sm" onClick={clearSelection}>
                  {text("Clear local media")}
                </Button>
              </div>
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
                aria-label={text("Local media preview")}
              />
              <p className="px-3 py-2 text-[11px] text-white/80">
                {text(
                  "Local preview only. Closing or clearing this selection releases its temporary object URL.",
                )}
              </p>
            </div>
          )}

          {running && (
            <div className="mt-5 space-y-2.5 rounded-lg border border-primary/25 bg-primary/5 p-4">
              <div className="flex items-center justify-between gap-3 text-xs" role="status">
                <span className="flex items-center gap-2 font-medium text-foreground">
                  <LoaderCircle className="size-4 animate-spin text-primary" aria-hidden="true" />
                  {text(STAGE_LABEL_KEYS[stage])}
                </span>
                <span className="font-mono text-primary tabular-nums">{progress}%</span>
              </div>
              <Progress value={progress} aria-label={text("Forensic analysis progress")} />
              <Button type="button" size="sm" variant="outline" onClick={clearSelection}>
                {text("Cancel analysis")}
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
      )}

      {/* Results View */}
      {displayReport ? (
        <div className="space-y-6">
          <div className="flex flex-col justify-between gap-4 rounded-xl border border-border bg-card p-6 lg:flex-row lg:items-center">
            <div className="min-w-0 space-y-2">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="break-all font-mono text-xs text-muted-foreground">
                  {displayReport.reportId}
                </span>
                <Badge variant="outline" className="max-w-full whitespace-normal text-left">
                  {text("Structural check: {status} · not malware-scanned", {
                    status: displayReport.scanResult.status,
                  })}
                </Badge>
                <Badge variant="secondary">{displayReport.interpretation.outcome}</Badge>
              </div>
              <h3 className="text-2xl font-semibold">{text("Exploratory measurements only")}</h3>
              <p className="max-w-3xl text-sm leading-6 text-muted-foreground">
                {text(
                  "These browser-derived values are not validated forensic findings and must not be used to infer authenticity, identity, or physiological state. Human expert review and validated tools are required.",
                )}
              </p>
              <p className="break-all font-mono text-[11px] text-muted-foreground">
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
                {text("Save report to case")}
              </Button>
            )}
          </div>
          {!RELATIONAL_WORKFLOW_WRITES_AVAILABLE && activeReport && (
            <p
              className="rounded-md border border-chart-2/35 bg-chart-2/10 p-3 text-xs leading-5 text-foreground"
              role="status"
            >
              {text(WORKFLOW_PERSISTENCE_BLOCKED_MESSAGE)}{" "}
              {text(
                "Raw media previews and decoded frame/audio buffers stay browser-local and are released on clear, case switch, or unload; this completed report and evidence bundle exist in browser session memory only until downloaded as PDF or JSON (no retention duration or remote deletion schedule applies).",
              )}
            </p>
          )}

          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-xl border border-border bg-card p-5">
              <p className="font-mono text-[10px] uppercase text-muted-foreground">
                {text("Average video luminance")}
              </p>
              <p className="mt-2 font-mono text-2xl font-semibold tabular-nums">
                {displayReport.measurements.averageLuminance}
              </p>
              <p className="mt-2 text-xs text-muted-foreground">
                {text("Mean sampled pixel luminance (0–255).")}
              </p>
            </div>

            <div className="rounded-xl border border-border bg-card p-5">
              <p className="font-mono text-[10px] uppercase text-muted-foreground">
                {text("Average frame edge difference")}
              </p>
              <p className="mt-2 font-mono text-2xl font-semibold tabular-nums">
                {displayReport.measurements.averageFrameEdgeDifference}
              </p>
              <p className="mt-2 text-xs text-muted-foreground">
                {text("Mean sampled neighboring-pixel luminance difference.")}
              </p>
            </div>

            <div className="rounded-xl border border-border bg-card p-5">
              <p className="font-mono text-[10px] uppercase text-muted-foreground">
                {text("Normalized-window activity correlation")}
              </p>
              <p className="mt-2 font-mono text-2xl font-semibold tabular-nums">
                {displayReport.measurements.activityCorrelation ?? "N/A"}
              </p>
              <p className="mt-2 text-xs text-muted-foreground">
                {text(
                  "Pearson correlation by normalized window index only. Source timestamps and track offsets are not aligned; this is not an AV-sync test.",
                )}
              </p>
            </div>

            <div className="rounded-xl border border-border bg-card p-5">
              <p className="font-mono text-[10px] uppercase text-muted-foreground">
                {text("Sampled audio RMS range")}
              </p>
              <p className="mt-2 font-mono text-2xl font-semibold tabular-nums">
                {displayReport.measurements.sampledAudioDynamicRangeDb === null
                  ? "N/A"
                  : `${displayReport.measurements.sampledAudioDynamicRangeDb} dB`}
              </p>
              <p className="mt-2 text-xs text-muted-foreground">
                {text(
                  "Approximate max-to-min RMS ratio where audio decoding was available; not SNR.",
                )}
              </p>
            </div>
          </div>

          <section
            className="rounded-xl border border-border bg-card p-5 sm:p-6"
            aria-labelledby="quality-heading"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 id="quality-heading" className="text-sm font-semibold">
                {text("Technical quality gates")}
              </h3>
              <Badge variant={displayReport.quality.status === "LIMITED" ? "outline" : "secondary"}>
                {displayReport.quality.status.replaceAll("_", " ")}
              </Badge>
            </div>
            <p className="mt-2 text-xs leading-5 text-muted-foreground">
              {text(
                "Quality warnings describe input suitability only. Missing or weak signals are not evidence of manipulation. Native frame rate and source-clock alignment are unavailable; face sampling geometry and coverage are reported separately when available. Rule set: {rules}.",
                { rules: displayReport.quality.rulesVersion },
              )}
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
              <p>{text("AV synchronization: unavailable (not measured)")}</p>
              <p>
                {text(
                  "No validated physiological rPPG estimate is available; experimental optical evidence may be reported separately.",
                )}
              </p>
              <p>
                {text("Video brightness screen:")}{" "}
                {displayReport.quality.video.brightness.toLowerCase().replaceAll("_", " ")}
              </p>
              <p>
                {text("Mean sampled frame-to-frame pixel change:")}{" "}
                {displayReport.quality.video.averageSampledMotion === null
                  ? "unavailable"
                  : text("{percent}% normalized pixel change", {
                      percent: (displayReport.quality.video.averageSampledMotion * 100).toFixed(2),
                    })}
              </p>
              <p>
                {text("Audio decoded: {status}", {
                  status: displayReport.mediaSpecs.hasAudio
                    ? text("available")
                    : text("unavailable"),
                })}
              </p>
              <p>
                {text("Audio duration:")}{" "}
                {displayReport.quality.audio.durationSec === null
                  ? "unavailable"
                  : text("{seconds}s", {
                      seconds: displayReport.quality.audio.durationSec.toFixed(2),
                    })}
              </p>
              <p>
                {text("Audio clipping sample fraction:")}{" "}
                {displayReport.quality.audio.clippingSampleFraction === null
                  ? "unavailable"
                  : text("{percent}%", {
                      percent: (displayReport.quality.audio.clippingSampleFraction * 100).toFixed(
                        2,
                      ),
                    })}
              </p>
              <p>
                {text("Silent-window fraction:")}{" "}
                {displayReport.quality.audio.silentWindowFraction === null
                  ? "unavailable"
                  : text("{percent}%", {
                      percent: (displayReport.quality.audio.silentWindowFraction * 100).toFixed(1),
                    })}
              </p>
            </div>
          </section>

          <CaseAnalysisResultsSummary
            report={displayReport}
            evidenceBundle={faceEvidenceBundle}
            faceSampling={faceSampling}
            rppgAcquisition={rppgAcquisition}
            rppgProcessing={rppgProcessing}
            language={language}
          />

          {faceSampling && (
            <section
              className="rounded-xl border border-border bg-card p-5 sm:p-6"
              aria-labelledby="face-quality-heading"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 id="face-quality-heading" className="text-sm font-semibold">
                  {text("Browser face-sampling foundation")}
                </h3>
                <Badge variant="outline" className="font-mono text-[10px] uppercase">
                  {faceSampling.quality.status.replaceAll("_", " ")}
                </Badge>
              </div>
              <p className="mt-2 text-xs leading-5 text-muted-foreground">
                {text(
                  "MediaPipe face geometry is technical sampling only. It does not identify a person or indicate authenticity or manipulation.",
                )}
              </p>
              <div className="mt-4 grid gap-2 border-t border-border pt-3 text-xs text-muted-foreground sm:grid-cols-2">
                <p>
                  {text("Processor:")}{" "}
                  {faceSampling.quality.processorStatus.toLowerCase().replaceAll("_", " ")}
                </p>
                <p>
                  {text("Successful samples:")}{" "}
                  {faceSampling.quality.successfulSampleFraction === null
                    ? "unavailable"
                    : `${(faceSampling.quality.successfulSampleFraction * 100).toFixed(1)}%`}
                </p>
                <p>
                  {text("Visible-face samples:")}{" "}
                  {faceSampling.quality.faceVisibleSampleFraction === null
                    ? "unavailable"
                    : `${(faceSampling.quality.faceVisibleSampleFraction * 100).toFixed(1)}%`}
                </p>
                <p>
                  {text("Landmark coverage:")}{" "}
                  {faceSampling.quality.landmarkAvailableSampleFraction === null
                    ? "unavailable"
                    : `${(faceSampling.quality.landmarkAvailableSampleFraction * 100).toFixed(1)}%`}
                </p>
                <p>
                  {text("Timestamp gaps: {count}", {
                    count: faceSampling.quality.timestampGapCount,
                  })}
                </p>
                <p>
                  {text("Missing observations: {count}", {
                    count: faceSampling.quality.missingObservationCount,
                  })}
                </p>
              </div>
              {faceEvidenceBundle && (
                <div className="mt-4 space-y-2 border-t border-border pt-3 text-xs text-muted-foreground">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-[10px] uppercase text-foreground">
                      Evidence contract ({faceEvidenceBundle.schemaVersion})
                    </span>
                    <Badge variant="outline" className="font-mono text-[10px] uppercase">
                      Rule trace: {faceEvidenceBundle.ruleTraces[0]?.outcome ?? "NONE"}
                    </Badge>
                  </div>
                  <p>
                    Records: {faceEvidenceBundle.evidence.length} total (
                    {faceEvidenceBundle.evidence.filter((e) => e.status === "AVAILABLE").length}{" "}
                    available,{" "}
                    {faceEvidenceBundle.evidence.filter((e) => e.status === "INCONCLUSIVE").length}{" "}
                    inconclusive,{" "}
                    {
                      faceEvidenceBundle.evidence.filter((e) => e.status === "INSUFFICIENT_QUALITY")
                        .length
                    }{" "}
                    insufficient quality,{" "}
                    {faceEvidenceBundle.evidence.filter((e) => e.status === "UNAVAILABLE").length}{" "}
                    unavailable) · Model {faceSampling.modelVersion}
                  </p>
                  {faceEvidenceBundle.ruleTraces[0]?.abstentionReasons.length ? (
                    <p>
                      Abstention: {faceEvidenceBundle.ruleTraces[0].abstentionReasons.join(" ")}
                    </p>
                  ) : null}
                </div>
              )}
            </section>
          )}

          <div className="rounded-xl border border-border bg-card p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-4">
              <div className="flex items-center gap-2">
                <Waves className="size-4 text-primary" aria-hidden="true" />
                <h3 className="text-sm font-semibold">
                  {text("Normalized-window activity comparison")}
                </h3>
              </div>
              <span className="font-mono text-[10px] uppercase text-muted-foreground">
                {displayReport.sampling.sampleCount} windows · {displayReport.mediaSpecs.width}x
                {displayReport.mediaSpecs.height}
              </span>
            </div>
            <p className="mb-3 text-xs leading-5 text-muted-foreground">
              {text(
                "Series share normalized window indices only. Audio times are decoded-buffer-relative; the original audio offset and alignment with video timestamps are unknown. This is not synchronization evidence.",
              )}
            </p>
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
                    name={text("Audio energy (buffer-relative; original offset unknown)")}
                    stroke="var(--chart-1)"
                    fill="var(--chart-1)"
                    fillOpacity={0.18}
                    strokeWidth={2}
                  />
                  <Area
                    type="monotone"
                    dataKey="frameChange"
                    name={text("Video frame pixel difference")}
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
                {text("Sample timeline ({count} windows)", {
                  count: displayReport.timeline.length,
                })}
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
                            aria-label={text("Seek local media to {seconds} seconds", {
                              seconds: evt.timestampSec,
                            })}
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
                        {text("Audio {audio} · Pixel change {pixel}", {
                          audio: evt.audioEnergy === null ? "N/A" : `${evt.audioEnergy}/100`,
                          pixel: evt.frameChange === null ? "N/A" : `${evt.frameChange}/100`,
                        })}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      {text("Video source time {video}s · audio bucket time {audio}", {
                        video: evt.timestampSec,
                        audio:
                          evt.audioTimestampSec === null
                            ? text("unavailable")
                            : `${evt.audioTimestampSec}s`,
                      })}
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
          <h3 className="mt-4 text-base font-semibold">{text("No signal sample recorded yet")}</h3>
          <p className="mt-1 max-w-md text-xs leading-5 text-muted-foreground">
            {text(
              "Upload a local video with audio and video streams to inspect exploratory browser measurements.",
            )}
          </p>
          {legacyReportNeedsReview && (
            <p className="mt-3 max-w-md text-xs leading-5 text-chart-2" role="status">
              {text(
                "A previously saved report used unsupported authenticity metrics and is hidden. Re-run sampling to create a current report.",
              )}
            </p>
          )}
        </div>
      )}

      <Suspense fallback={<Skeleton className="h-48 w-full rounded-xl" aria-busy="true" />}>
        <EvidenceReviewPanel
          bundle={faceEvidenceBundle}
          faceSampling={faceSampling}
          rppgAcquisition={rppgAcquisition}
          rppgProcessing={rppgProcessing}
          loading={running}
          error={error}
          language={language}
        />
      </Suspense>
    </div>
  );
}
