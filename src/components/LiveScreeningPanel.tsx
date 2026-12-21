import { useEffect, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Camera,
  Cpu,
  Monitor,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Square,
  Video,
  XCircle,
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

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  inspectLiveCaptureCapabilities,
  LiveStreamingController,
  type LiveCaptureCapabilities,
  type LiveCaptureSourceKind,
  type LiveCompletedAnalysis,
  type LiveStreamMetricsSnapshot,
} from "@/lib/forensic/live-streaming";
import { createPretrainedModelScreeningProvider } from "@/lib/forensic/model-screening";
import type { SupportedLanguage } from "@/lib/preferences";
import { workspaceText, type WorkspaceCopyKey } from "@/lib/workspace-copy";

function createInitialSnapshot(sourceKind: LiveCaptureSourceKind): LiveStreamMetricsSnapshot {
  return {
    state: "IDLE",
    sourceKind,
    sessionStartedAtIso: null,
    elapsedSec: 0,
    cameraLabel: null,
    microphoneLabel: null,
    displayLabel: null,
    hasVideoTrack: false,
    hasAudioTrack: false,
    videoWidth: null,
    videoHeight: null,
    sampledFrames: 0,
    droppedFramesBackpressure: 0,
    timestampGapsCount: 0,
    discontinuityCount: 0,
    lastLatencyMs: null,
    averageLatencyMs: null,
    throughputFps: null,
    faceFramesAvailable: 0,
    faceNoFaceCount: 0,
    faceMultiFaceCount: 0,
    points: [],
    modelScreening: createPretrainedModelScreeningProvider().inspectAvailability(),
    errorCode: null,
    errorMessage: null,
    warnings: [],
  };
}

export function LiveScreeningPanel({
  language,
  canAnalyze,
  onCompletedLiveAnalysis,
  onResetSession,
}: {
  language: SupportedLanguage;
  canAnalyze: boolean;
  onCompletedLiveAnalysis: (result: LiveCompletedAnalysis) => void;
  onResetSession: () => void;
}) {
  const text = (key: WorkspaceCopyKey, values?: Record<string, string | number>) =>
    workspaceText(language, key, values);

  const [sourceKind, setSourceKind] = useState<LiveCaptureSourceKind>("CAMERA_MICROPHONE");
  const [capabilities, setCapabilities] = useState<LiveCaptureCapabilities | null>(null);
  const [videoDeviceId, setVideoDeviceId] = useState<string>("DEFAULT");
  const [audioDeviceId, setAudioDeviceId] = useState<string>("DEFAULT");
  const [includeAudio, setIncludeAudio] = useState(true);
  const [enableFaceSampling, setEnableFaceSampling] = useState(true);
  const [consentConfirmed, setConsentConfirmed] = useState(false);
  const [snapshot, setSnapshot] = useState<LiveStreamMetricsSnapshot>(() =>
    createInitialSnapshot("CAMERA_MICROPHONE"),
  );

  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const controllerRef = useRef<LiveStreamingController | null>(null);

  useEffect(() => {
    void inspectLiveCaptureCapabilities().then(setCapabilities);
    return () => {
      controllerRef.current?.dispose();
      controllerRef.current = null;
    };
  }, []);

  async function refreshDevices() {
    const next = await inspectLiveCaptureCapabilities();
    setCapabilities(next);
  }

  function ensureController(): LiveStreamingController {
    if (!controllerRef.current) {
      controllerRef.current = new LiveStreamingController({
        sourceKind,
        consentConfirmed,
        includeAudio,
        enableFaceSampling,
        videoDeviceId: videoDeviceId === "DEFAULT" ? undefined : videoDeviceId,
        audioDeviceId: audioDeviceId === "DEFAULT" ? undefined : audioDeviceId,
        previewVideoElement: previewVideoRef.current,
        onUpdate: (next) => setSnapshot(next),
        onCompleted: (result) => {
          onCompletedLiveAnalysis(result);
        },
        onCancelled: (next) => {
          setSnapshot(next);
        },
        onError: (next) => {
          setSnapshot(next);
        },
      });
    } else {
      controllerRef.current.updateOptions({
        sourceKind,
        consentConfirmed,
        includeAudio,
        enableFaceSampling,
        videoDeviceId: videoDeviceId === "DEFAULT" ? undefined : videoDeviceId,
        audioDeviceId: audioDeviceId === "DEFAULT" ? undefined : audioDeviceId,
        previewVideoElement: previewVideoRef.current,
        onUpdate: (next) => setSnapshot(next),
        onCompleted: (result) => {
          onCompletedLiveAnalysis(result);
        },
        onCancelled: (next) => {
          setSnapshot(next);
        },
        onError: (next) => {
          setSnapshot(next);
        },
      });
    }
    return controllerRef.current;
  }

  async function handleStartOrRestart() {
    onResetSession();
    const controller = ensureController();
    await controller.start({
      sourceKind,
      consentConfirmed,
      includeAudio,
      enableFaceSampling,
      videoDeviceId: videoDeviceId === "DEFAULT" ? undefined : videoDeviceId,
      audioDeviceId: audioDeviceId === "DEFAULT" ? undefined : audioDeviceId,
      previewVideoElement: previewVideoRef.current,
    });
    // Re-enumerate devices once permission is granted so hardware labels populate.
    void refreshDevices();
  }

  function handlePauseOrResume() {
    const controller = controllerRef.current;
    if (!controller) return;
    if (snapshot.state === "STREAMING") controller.pause();
    else if (snapshot.state === "PAUSED") controller.resume();
  }

  async function handleStopAndFinalize() {
    const controller = controllerRef.current;
    if (!controller) return;
    await controller.stopAndFinalize();
  }

  function handleCancelAndDiscard() {
    controllerRef.current?.cancelAndDiscard();
    onResetSession();
  }

  const isStreamingOrPaused = snapshot.state === "STREAMING" || snapshot.state === "PAUSED";
  const isBusy = snapshot.state === "REQUESTING_PERMISSION" || snapshot.state === "FINALIZING";

  const chartData = snapshot.points.slice(-40).map((point) => ({
    sample: `#${point.sequence + 1}`,
    timeSec: point.timestampSec,
    audioRms: point.audioRms !== null ? Number((point.audioRms * 100).toFixed(2)) : 0,
    motionDelta: point.motionDelta !== null ? Number((point.motionDelta * 100).toFixed(2)) : 0,
  }));

  const recentRows = snapshot.points.slice(-6).reverse();

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-border bg-card p-5 sm:p-6">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Video className="size-4 text-primary" aria-hidden="true" />
              <h2 className="text-base font-semibold">{text("Live browser media screening")}</h2>
              <Badge variant="outline" className="font-mono text-[10px] uppercase">
                {text("Browser-local media")}
              </Badge>
              <Badge variant="secondary" className="font-mono text-[10px] uppercase">
                {snapshot.state}
              </Badge>
            </div>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              {text(
                "Acquire live camera/microphone or user-authorized browser tab/screen capture strictly inside this browser. No live video, audio, or face observations leave your device.",
              )}
            </p>
          </div>
          {capabilities && !capabilities.secureContext && (
            <Badge variant="destructive" className="text-[11px]">
              HTTPS / localhost required
            </Badge>
          )}
        </div>

        {/* Source mode selector */}
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <button
            type="button"
            disabled={isStreamingOrPaused || isBusy}
            onClick={() => setSourceKind("CAMERA_MICROPHONE")}
            className={`rounded-lg border p-3.5 text-left transition-colors ${
              sourceKind === "CAMERA_MICROPHONE"
                ? "border-primary bg-primary/8"
                : "border-border bg-muted/20 hover:bg-muted/40"
            }`}
          >
            <div className="flex items-center gap-2 text-sm font-medium">
              <Camera className="size-4 text-primary" aria-hidden="true" />
              {text("Camera & microphone")}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {text(
                "Camera & microphone uses navigator.mediaDevices.getUserMedia with explicit permission and optional device selection.",
              )}
            </p>
          </button>

          <button
            type="button"
            disabled={isStreamingOrPaused || isBusy}
            onClick={() => setSourceKind("SCREEN_OR_TAB")}
            className={`rounded-lg border p-3.5 text-left transition-colors ${
              sourceKind === "SCREEN_OR_TAB"
                ? "border-primary bg-primary/8"
                : "border-border bg-muted/20 hover:bg-muted/40"
            }`}
          >
            <div className="flex items-center gap-2 text-sm font-medium">
              <Monitor className="size-4 text-primary" aria-hidden="true" />
              {text("Browser tab / screen")}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {text(
                "Tab or screen capture uses navigator.mediaDevices.getDisplayMedia. Audio depends on browser and sharing permissions. Native Zoom, Teams, or Meet bots are not integrated.",
              )}
            </p>
          </button>
        </div>

        {/* Hardware device selectors for camera/mic */}
        {sourceKind === "CAMERA_MICROPHONE" && (
          <div className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
            <div className="space-y-1.5">
              <Label htmlFor="live-camera-select" className="text-xs">
                {text("Camera device")}
              </Label>
              <Select
                value={videoDeviceId}
                onValueChange={setVideoDeviceId}
                disabled={isStreamingOrPaused || isBusy}
              >
                <SelectTrigger id="live-camera-select" aria-label={text("Camera device")}>
                  <SelectValue placeholder={text("Default system device")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="DEFAULT">{text("Default system device")}</SelectItem>
                  {(capabilities?.videoInputs ?? []).map((device) => (
                    <SelectItem key={device.deviceId} value={device.deviceId}>
                      {device.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="live-mic-select" className="text-xs">
                {text("Microphone device")}
              </Label>
              <Select
                value={audioDeviceId}
                onValueChange={setAudioDeviceId}
                disabled={isStreamingOrPaused || isBusy || !includeAudio}
              >
                <SelectTrigger id="live-mic-select" aria-label={text("Microphone device")}>
                  <SelectValue placeholder={text("Default system device")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="DEFAULT">{text("Default system device")}</SelectItem>
                  {(capabilities?.audioInputs ?? []).map((device) => (
                    <SelectItem key={device.deviceId} value={device.deviceId}>
                      {device.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isStreamingOrPaused || isBusy}
              onClick={() => void refreshDevices()}
            >
              <RefreshCw className="size-3.5" aria-hidden="true" />
              {text("Refresh devices")}
            </Button>
          </div>
        )}

        {/* Options & explicit consent */}
        <div className="mt-4 space-y-2.5 rounded-lg border border-border bg-muted/20 p-3.5">
          <div className="flex items-start gap-2.5">
            <Checkbox
              id="live-include-audio"
              checked={includeAudio}
              disabled={isStreamingOrPaused || isBusy}
              onCheckedChange={(checked) => setIncludeAudio(checked === true)}
            />
            <Label htmlFor="live-include-audio" className="text-xs leading-5">
              {text("Include live audio monitoring when permitted")}
            </Label>
          </div>

          <div className="flex items-start gap-2.5">
            <Checkbox
              id="live-enable-face-sampler"
              checked={enableFaceSampling}
              disabled={isStreamingOrPaused || isBusy}
              onCheckedChange={(checked) => setEnableFaceSampling(checked === true)}
            />
            <Label htmlFor="live-enable-face-sampler" className="text-xs leading-5">
              {text("Run local MediaPipe face geometry sampler on live video frames")}
            </Label>
          </div>

          <div className="flex items-start gap-2.5 border-t border-border pt-2.5">
            <Checkbox
              id="live-capture-consent"
              checked={consentConfirmed}
              disabled={isStreamingOrPaused || isBusy}
              onCheckedChange={(checked) => setConsentConfirmed(checked === true)}
            />
            <Label htmlFor="live-capture-consent" className="text-xs font-medium leading-5">
              {text(
                "I authorize on-device browser media capture; raw frames and audio stay in local browser RAM and are never uploaded.",
              )}
            </Label>
          </div>
        </div>

        {/* Action controls */}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {!isStreamingOrPaused && (
            <Button
              type="button"
              disabled={!canAnalyze || !consentConfirmed || isBusy}
              onClick={() => void handleStartOrRestart()}
            >
              <Play className="size-4" aria-hidden="true" />
              {snapshot.state === "COMPLETED" ||
              snapshot.state === "CANCELLED" ||
              snapshot.state === "ERROR"
                ? text("Restart session")
                : text("Start live screening")}
            </Button>
          )}

          {isStreamingOrPaused && (
            <>
              <Button type="button" variant="outline" onClick={handlePauseOrResume}>
                {snapshot.state === "PAUSED" ? (
                  <>
                    <Play className="size-4" aria-hidden="true" />
                    {text("Resume")}
                  </>
                ) : (
                  <>
                    <Pause className="size-4" aria-hidden="true" />
                    {text("Pause")}
                  </>
                )}
              </Button>
              <Button type="button" onClick={() => void handleStopAndFinalize()}>
                <Square className="size-4" aria-hidden="true" />
                {text("Stop & finalize report")}
              </Button>
              <Button type="button" variant="outline" onClick={handleCancelAndDiscard}>
                <XCircle className="size-4" aria-hidden="true" />
                {text("Cancel & discard")}
              </Button>
              <Button type="button" variant="ghost" onClick={() => void handleStartOrRestart()}>
                <RotateCcw className="size-4" aria-hidden="true" />
                {text("Restart session")}
              </Button>
            </>
          )}

          {snapshot.state === "REQUESTING_PERMISSION" && (
            <span className="text-xs text-muted-foreground" role="status">
              {text("Requesting browser permission...")}
            </span>
          )}
        </div>

        {snapshot.errorMessage && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2.5 rounded-lg border border-destructive/35 bg-destructive/10 p-3.5 text-xs"
          >
            <ShieldAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
            <div>
              <p className="font-semibold">{snapshot.errorCode ?? "ERROR"}</p>
              <p className="mt-0.5 text-muted-foreground">{snapshot.errorMessage}</p>
            </div>
          </div>
        )}

        {snapshot.warnings.length > 0 && (
          <div
            role="status"
            className="mt-3 space-y-1 rounded-lg border border-chart-2/35 bg-chart-2/10 p-3 text-xs"
          >
            {snapshot.warnings.slice(-3).map((warning, index) => (
              <p key={index} className="flex items-start gap-2">
                <AlertTriangle
                  className="mt-0.5 size-3.5 shrink-0 text-chart-2"
                  aria-hidden="true"
                />
                <span>{warning}</span>
              </p>
            ))}
          </div>
        )}

        {/* Live local preview element (kept mounted with zero network outbound) */}
        <div
          className={`mt-4 overflow-hidden rounded-lg border border-border bg-black ${
            isStreamingOrPaused ? "block" : "hidden"
          }`}
        >
          <video
            ref={previewVideoRef}
            muted
            playsInline
            className="mx-auto max-h-72 w-full"
            aria-label={text("Local live preview — never uploaded")}
          />
          <p className="px-3 py-1.5 text-[11px] text-white/80">
            {text("Local live preview — never uploaded")} ·{" "}
            {snapshot.sourceKind === "SCREEN_OR_TAB"
              ? (snapshot.displayLabel ?? text("Browser tab / screen"))
              : (snapshot.cameraLabel ?? text("Camera & microphone"))}
          </p>
        </div>
      </div>

      {/* Live Monitoring & Telemetry Dashboard */}
      <section
        className="space-y-4 rounded-xl border border-border bg-card p-5 sm:p-6"
        aria-labelledby="live-monitoring-heading"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Activity className="size-4 text-primary" aria-hidden="true" />
            <h3 id="live-monitoring-heading" className="text-base font-semibold">
              {text("Live monitoring status")}
            </h3>
          </div>
          <span className="font-mono text-xs text-muted-foreground">
            {snapshot.sourceKind === "SCREEN_OR_TAB"
              ? text("Browser tab / screen")
              : text("Camera & microphone")}
            {" · "}
            {snapshot.hasAudioTrack ? "Audio ON" : text("Audio track unavailable in live stream")}
          </span>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-border p-3 text-xs">
            <span className="text-muted-foreground">{text("Elapsed duration")}</span>
            <strong className="mt-1 block font-mono text-base">{snapshot.elapsedSec}s</strong>
          </div>
          <div className="rounded-lg border border-border p-3 text-xs">
            <span className="text-muted-foreground">{text("Sampled frames")}</span>
            <strong className="mt-1 block font-mono text-base">{snapshot.sampledFrames}</strong>
          </div>
          <div className="rounded-lg border border-border p-3 text-xs">
            <span className="text-muted-foreground">{text("Processing latency")}</span>
            <strong className="mt-1 block font-mono text-base">
              {snapshot.lastLatencyMs !== null ? `${snapshot.lastLatencyMs} ms` : "—"}
            </strong>
            <span className="text-[11px] text-muted-foreground">
              {text("Throughput")}:{" "}
              {snapshot.throughputFps !== null ? `${snapshot.throughputFps} fps` : "—"}
            </span>
          </div>
          <div className="rounded-lg border border-border p-3 text-xs">
            <span className="text-muted-foreground">{text("Dropped (backpressure)")}</span>
            <strong className="mt-1 block font-mono text-base">
              {snapshot.droppedFramesBackpressure}
            </strong>
            <span className="text-[11px] text-muted-foreground">
              {text("Timestamp gaps")}: {snapshot.timestampGapsCount}
            </span>
          </div>
        </div>

        {/* Pretrained model availability cards */}
        <div className="rounded-lg border border-border bg-muted/20 p-3.5 text-xs">
          <div className="flex items-center gap-2 font-semibold">
            <Cpu className="size-4 text-primary" aria-hidden="true" />
            {text("Pretrained screening models")}
          </div>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <div className="rounded-md border border-border bg-card p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium">{text("Visual deepfake classifier")}</span>
                <Badge variant="outline">{snapshot.modelScreening.visual.status}</Badge>
              </div>
              {snapshot.modelScreening.visual.status === "AVAILABLE" &&
              snapshot.modelScreening.visual.score !== null ? (
                <p className="mt-1 font-mono text-[11px] text-foreground">
                  score: {snapshot.modelScreening.visual.score.toFixed(4)} ·{" "}
                  {snapshot.modelScreening.visual.label} (
                  {snapshot.modelScreening.visual.inferenceMs ?? "—"} ms) · uncalibrated
                </p>
              ) : (
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {snapshot.modelScreening.visual.failureReason}
                </p>
              )}
            </div>
            <div className="rounded-md border border-border bg-card p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium">{text("Audio spoof classifier")}</span>
                <Badge variant="outline">{snapshot.modelScreening.audio.status}</Badge>
              </div>
              {snapshot.modelScreening.audio.status === "AVAILABLE" &&
              snapshot.modelScreening.audio.score !== null ? (
                <p className="mt-1 font-mono text-[11px] text-foreground">
                  spoof ratio: {snapshot.modelScreening.audio.score.toFixed(4)} ·{" "}
                  {snapshot.modelScreening.audio.label} (
                  {snapshot.modelScreening.audio.inferenceMs ?? "—"} ms) · uncalibrated
                </p>
              ) : (
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {snapshot.modelScreening.audio.failureReason}
                </p>
              )}
            </div>
          </div>
          {snapshot.clockMetadata && (
            <p className="mt-2.5 border-t border-border pt-2 text-[11px] text-muted-foreground">
              Clock domains: Video={snapshot.clockMetadata.videoClockOrigin} (rVFC=
              {snapshot.clockMetadata.videoFrameCallbackSupported ? "yes" : "no"}) · Audio=
              {snapshot.clockMetadata.audioClockOrigin} (outputTimestamp=
              {snapshot.clockMetadata.audioOutputTimestampSupported ? "yes" : "no"}) · AV-Sync=
              ABSTAINED
            </p>
          )}
        </div>

        {/* Live Telemetry Chart + Accessible Table */}
        <div>
          <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {text("Live signal telemetry (Audio RMS vs Visual Motion)")}
          </h4>
          {chartData.length > 0 ? (
            <div className="space-y-4">
              <div className="h-44 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartData} margin={{ top: 6, right: 10, left: -18, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" opacity={0.18} />
                    <XAxis dataKey="sample" tick={{ fontSize: 10 }} />
                    <YAxis tick={{ fontSize: 10 }} />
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
                      dataKey="audioRms"
                      name="Audio RMS (%)"
                      stroke="var(--chart-1)"
                      fill="var(--chart-1)"
                      fillOpacity={0.16}
                    />
                    <Area
                      type="monotone"
                      dataKey="motionDelta"
                      name="Visual Motion (%)"
                      stroke="var(--chart-2)"
                      fill="var(--chart-2)"
                      fillOpacity={0.14}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>

              <div className="overflow-x-auto rounded-lg border border-border">
                <table
                  className="w-full text-left text-xs"
                  aria-label={text("Recent live stream readings")}
                >
                  <thead className="border-b border-border bg-muted/40 font-mono text-[11px]">
                    <tr>
                      <th className="px-3 py-2">#</th>
                      <th className="px-3 py-2">Time (s)</th>
                      <th className="px-3 py-2">Audio RMS</th>
                      <th className="px-3 py-2">Motion</th>
                      <th className="px-3 py-2">Face Status</th>
                      <th className="px-3 py-2">Latency</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border font-mono text-[11px]">
                    {recentRows.map((point) => (
                      <tr key={point.sequence}>
                        <td className="px-3 py-1.5">{point.sequence + 1}</td>
                        <td className="px-3 py-1.5">{point.timestampSec.toFixed(2)}s</td>
                        <td className="px-3 py-1.5">
                          {point.audioRms !== null ? point.audioRms.toFixed(3) : "—"}
                        </td>
                        <td className="px-3 py-1.5">
                          {point.motionDelta !== null ? point.motionDelta.toFixed(3) : "—"}
                        </td>
                        <td className="px-3 py-1.5">{point.faceStatus}</td>
                        <td className="px-3 py-1.5">{point.processingLatencyMs} ms</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <p className="rounded-md border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
              {text("Streaming telemetry waiting for initial frames...")}
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
