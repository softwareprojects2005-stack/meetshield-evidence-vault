import {
  FORENSIC_ENGINE_VERSION,
  QUALITY_RULES_VERSION,
  type ForensicAnalysisReport,
  type ForensicQualityFinding,
  type ForensicTimelineEvent,
} from "@/lib/forensic-engine";
import { createAudioEvidenceBundle } from "@/lib/forensic/audio-evidence-adapter";
import {
  AUDIO_TARGET_SAMPLE_RATE_HZ,
  createUnavailableAudioFeatureResult,
  type AudioFeatureResult,
} from "@/lib/forensic/audio-features";
import { addConservativeFusionOutcome } from "@/lib/forensic/evidence-fusion";
import { EvidenceBundleSchema, type EvidenceBundle } from "@/lib/forensic/evidence-schema";
import { createFaceEvidenceBundle } from "@/lib/forensic/face-evidence-adapter";
import type { FaceObservation, FaceSamplingResult } from "@/lib/forensic/face-observation";
import { FaceSampler } from "@/lib/forensic/face-sampler";
import {
  createFaceSamplingResult,
  createUnavailableFaceObservation,
} from "@/lib/forensic/face-sampling";
import {
  BrowserModelScreeningRunner,
  buildModelScreeningEvidenceRecords,
  createPretrainedModelScreeningProvider,
  downsampleMonoTo16k,
  type ModelScreeningSnapshot,
} from "@/lib/forensic/model-screening";
import {
  alignStreamMappings,
  normalizeTimestampTicks,
  rationalInterval,
  rationalTimeBase,
  type StreamTimelineMapping,
} from "@/lib/forensic/source-clock";
import { createSynchronizationEvidenceBundle } from "@/lib/forensic/source-clock-evidence-adapter";
import { calculateFaceFrameDimensions } from "@/lib/forensic/shared-frame-sampling";

export const LIVE_STREAMING_ENGINE_VERSION = "MeetShield Live Browser Streamer v1.0";
export const MAX_LIVE_TELEMETRY_POINTS = 120;
export const MAX_LIVE_FACE_OBSERVATIONS = 24;
export const MAX_LIVE_DURATION_SEC = 120;
export const DEFAULT_LIVE_SAMPLE_INTERVAL_MS = 250;

const QUALITY_CANVAS_WIDTH = 160;
const QUALITY_CANVAS_HEIGHT = 90;

export type LiveCaptureSourceKind = "CAMERA_MICROPHONE" | "SCREEN_OR_TAB";

export type LiveSessionState =
  | "IDLE"
  | "REQUESTING_PERMISSION"
  | "STREAMING"
  | "PAUSED"
  | "FINALIZING"
  | "COMPLETED"
  | "ERROR"
  | "CANCELLED";

export type LiveAcquisitionErrorCode =
  | "CONSENT_REQUIRED"
  | "UNSUPPORTED_BROWSER"
  | "INSECURE_CONTEXT"
  | "PERMISSION_DENIED"
  | "DEVICE_NOT_FOUND"
  | "DEVICE_IN_USE"
  | "SCREEN_CAPTURE_CANCELLED"
  | "TRACK_ENDED_UNEXPECTEDLY"
  | "PROCESSING_FAILED";

export interface MediaDeviceSummary {
  deviceId: string;
  kind: "videoinput" | "audioinput";
  label: string;
}

export interface LiveCaptureCapabilities {
  secureContext: boolean;
  cameraMicSupported: boolean;
  displayCaptureSupported: boolean;
  audioContextSupported: boolean;
  deviceEnumerationSupported: boolean;
  videoInputs: MediaDeviceSummary[];
  audioInputs: MediaDeviceSummary[];
}

export interface LiveTelemetryPoint {
  sequence: number;
  timestampSec: number;
  actualTimestampSec: number | null;
  clockOrigin: "HTML_MEDIA_TIMELINE" | "PERFORMANCE_CLOCK";
  videoLuma: number | null;
  motionDelta: number | null;
  audioRms: number | null;
  audioPeak: number | null;
  clippedSamples: number;
  faceStatus: FaceObservation["status"] | "SKIPPED";
  faceCount: number | null;
  faceCoverage: number | null;
  processingLatencyMs: number;
  droppedBackpressure: boolean;
}

export interface LiveClockMetadata {
  videoFrameCallbackSupported: boolean;
  audioOutputTimestampSupported: boolean;
  videoClockOrigin: "HTML_MEDIA_TIMELINE";
  audioClockOrigin: "AUDIO_CONTEXT_CLOCK" | "UNAVAILABLE";
  commonContainerClockAvailable: false;
  disclosure: string;
}

export interface LiveStreamMetricsSnapshot {
  state: LiveSessionState;
  sourceKind: LiveCaptureSourceKind;
  sessionStartedAtIso: string | null;
  elapsedSec: number;
  cameraLabel: string | null;
  microphoneLabel: string | null;
  displayLabel: string | null;
  hasVideoTrack: boolean;
  hasAudioTrack: boolean;
  videoWidth: number | null;
  videoHeight: number | null;
  sampledFrames: number;
  droppedFramesBackpressure: number;
  timestampGapsCount: number;
  discontinuityCount: number;
  lastLatencyMs: number | null;
  averageLatencyMs: number | null;
  throughputFps: number | null;
  faceFramesAvailable: number;
  faceNoFaceCount: number;
  faceMultiFaceCount: number;
  points: LiveTelemetryPoint[];
  modelScreening: ModelScreeningSnapshot;
  clockMetadata?: LiveClockMetadata | undefined;
  errorCode: LiveAcquisitionErrorCode | null;
  errorMessage: string | null;
  warnings: string[];
}

export interface LiveCompletedAnalysis {
  report: ForensicAnalysisReport;
  evidenceBundle: EvidenceBundle;
  faceSampling: FaceSamplingResult | null;
  metrics: LiveStreamMetricsSnapshot;
}

export interface LiveSessionOptions {
  sourceKind: LiveCaptureSourceKind;
  consentConfirmed: boolean;
  videoDeviceId?: string | undefined;
  audioDeviceId?: string | undefined;
  includeAudio?: boolean | undefined;
  enableFaceSampling?: boolean | undefined;
  enablePretrainedScreening?: boolean | undefined;
  sampleIntervalMs?: number | undefined;
  maxDurationSec?: number | undefined;
  previewVideoElement?: HTMLVideoElement | null | undefined;
  onUpdate?: (snapshot: LiveStreamMetricsSnapshot) => void;
  onCompleted?: (result: LiveCompletedAnalysis) => void;
  onCancelled?: (snapshot: LiveStreamMetricsSnapshot) => void;
  onError?: (snapshot: LiveStreamMetricsSnapshot) => void;
}

export class LiveCaptureError extends Error {
  readonly code: LiveAcquisitionErrorCode;

  constructor(code: LiveAcquisitionErrorCode, message: string) {
    super(message);
    this.name = "LiveCaptureError";
    this.code = code;
  }
}

export class BoundedRingBuffer<T> {
  private readonly items: T[] = [];

  constructor(private readonly capacity: number) {
    if (!Number.isInteger(capacity) || capacity <= 0) {
      throw new Error("BoundedRingBuffer capacity must be a positive integer.");
    }
  }

  push(item: T): void {
    if (this.items.length >= this.capacity) {
      this.items.shift();
    }
    this.items.push(item);
  }

  toArray(): T[] {
    return [...this.items];
  }

  get length(): number {
    return this.items.length;
  }

  clear(): void {
    this.items.length = 0;
  }
}

export function classifyLiveAcquisitionError(
  error: unknown,
  sourceKind: LiveCaptureSourceKind,
): { code: LiveAcquisitionErrorCode; message: string } {
  if (error instanceof LiveCaptureError) {
    return { code: error.code, message: error.message };
  }

  const domName =
    error instanceof Error || (typeof error === "object" && error !== null && "name" in error)
      ? String((error as { name?: unknown }).name ?? "")
      : "";
  const rawMessage = error instanceof Error ? error.message : String(error ?? "");

  if (domName === "NotAllowedError" || domName === "PermissionDeniedError") {
    return sourceKind === "SCREEN_OR_TAB"
      ? {
          code: "SCREEN_CAPTURE_CANCELLED",
          message:
            "Browser tab or screen capture permission was declined or cancelled before a stream started.",
        }
      : {
          code: "PERMISSION_DENIED",
          message:
            "Camera or microphone permission was denied. Allow browser device access when prompted to start live screening.",
        };
  }

  if (domName === "NotFoundError" || domName === "DevicesNotFoundError") {
    return {
      code: "DEVICE_NOT_FOUND",
      message:
        "No matching camera or microphone device was found. Connect a device or refresh the device list.",
    };
  }

  if (domName === "NotReadableError" || domName === "TrackStartError") {
    return {
      code: "DEVICE_IN_USE",
      message:
        "The selected camera or microphone could not be read because another application or driver holds exclusive access.",
    };
  }

  if (domName === "AbortError") {
    return {
      code: "SCREEN_CAPTURE_CANCELLED",
      message:
        sourceKind === "SCREEN_OR_TAB"
          ? "Tab or screen capture selection was cancelled."
          : "Live media initialization was cancelled before capture started.",
    };
  }

  if (domName === "OverconstrainedError") {
    return {
      code: "DEVICE_NOT_FOUND",
      message:
        "The requested camera or microphone constraints are unsupported by the selected device.",
    };
  }

  return {
    code: "PROCESSING_FAILED",
    message: rawMessage || "Live media capture failed due to a browser device or processing error.",
  };
}

export async function inspectLiveCaptureCapabilities(): Promise<LiveCaptureCapabilities> {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return {
      secureContext: false,
      cameraMicSupported: false,
      displayCaptureSupported: false,
      audioContextSupported: false,
      deviceEnumerationSupported: false,
      videoInputs: [],
      audioInputs: [],
    };
  }

  const secureContext = window.isSecureContext !== false;
  const mediaDevices = navigator.mediaDevices;
  const cameraMicSupported = typeof mediaDevices?.getUserMedia === "function";
  const displayCaptureSupported = typeof mediaDevices?.getDisplayMedia === "function";
  const audioContextSupported =
    typeof window.AudioContext === "function" ||
    typeof (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext ===
      "function";
  const deviceEnumerationSupported = typeof mediaDevices?.enumerateDevices === "function";

  let videoInputs: MediaDeviceSummary[] = [];
  let audioInputs: MediaDeviceSummary[] = [];

  if (deviceEnumerationSupported) {
    try {
      const devices = await mediaDevices.enumerateDevices();
      videoInputs = devices
        .filter((device) => device.kind === "videoinput")
        .map((device, index) => ({
          deviceId: device.deviceId || `video-${index}`,
          kind: "videoinput",
          label: device.label.trim() || `Camera ${index + 1}`,
        }));
      audioInputs = devices
        .filter((device) => device.kind === "audioinput")
        .map((device, index) => ({
          deviceId: device.deviceId || `audio-${index}`,
          kind: "audioinput",
          label: device.label.trim() || `Microphone ${index + 1}`,
        }));
    } catch {
      // Permission-restricted environments may deny enumeration cleanly.
    }
  }

  return {
    secureContext,
    cameraMicSupported,
    displayCaptureSupported,
    audioContextSupported,
    deviceEnumerationSupported,
    videoInputs,
    audioInputs,
  };
}

function lumaFromRgba(data: Uint8ClampedArray): Float32Array {
  const count = Math.floor(data.length / 4);
  const out = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const offset = i * 4;
    const r = data[offset] ?? 0;
    const g = data[offset + 1] ?? 0;
    const b = data[offset + 2] ?? 0;
    out[i] = 0.299 * r + 0.587 * g + 0.114 * b;
  }
  return out;
}

function averageLuma(luma: Float32Array): number {
  if (luma.length === 0) return 0;
  let total = 0;
  for (let i = 0; i < luma.length; i++) {
    total += luma[i] ?? 0;
  }
  return total / luma.length / 255;
}

function frameDifference(a: Float32Array, b: Float32Array): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let diff = 0;
  for (let i = 0; i < len; i++) {
    diff += Math.abs((a[i] ?? 0) - (b[i] ?? 0));
  }
  return diff / len / 255;
}

async function computeMetadataSha256Hex(payload: string): Promise<string> {
  if (typeof crypto !== "undefined" && crypto.subtle && typeof TextEncoder !== "undefined") {
    const encoded = new TextEncoder().encode(payload);
    const digest = await crypto.subtle.digest("SHA-256", encoded);
    return Array.from(new Uint8Array(digest))
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
  }
  // Deterministic non-crypto fallback only for environments without Web Crypto.
  return "0".repeat(64);
}

function buildLiveAudioResult(params: {
  hasAudioTrack: boolean;
  durationSec: number;
  points: LiveTelemetryPoint[];
  cancelled: boolean;
}): {
  audioResult: AudioFeatureResult;
  dynamicRangeDb: number | null;
  silentWindowFraction: number | null;
} {
  if (params.cancelled) {
    return {
      audioResult: createUnavailableAudioFeatureResult(
        "CANCELLED",
        "Live streaming session was cancelled before finalization.",
      ),
      dynamicRangeDb: null,
      silentWindowFraction: null,
    };
  }
  if (!params.hasAudioTrack) {
    return {
      audioResult: createUnavailableAudioFeatureResult(
        "NO_AUDIO_STREAM",
        "No live audio track was available during capture.",
      ),
      dynamicRangeDb: null,
      silentWindowFraction: null,
    };
  }

  const audioPoints = params.points.filter((point) => point.audioRms !== null);
  if (audioPoints.length < 3 || params.durationSec <= 0) {
    return {
      audioResult: createUnavailableAudioFeatureResult(
        "DECODE_FAILED",
        "Insufficient live audio telemetry windows were captured before stream end.",
        { sourceDurationSec: params.durationSec },
      ),
      dynamicRangeDb: null,
      silentWindowFraction: null,
    };
  }

  const rmsValues = audioPoints.map((point) => point.audioRms as number);
  const peakValues = audioPoints.map((point) => point.audioPeak ?? (point.audioRms as number));
  const logEnergies = rmsValues.map((rms) =>
    rms <= 1e-6 ? -120 : Math.max(-120, Math.min(0, 20 * Math.log10(rms))),
  );
  const minLog = Math.min(...logEnergies);
  const maxLog = Math.max(...logEnergies);
  const dynamicRangeDb = Number((maxLog - minLog).toFixed(2));
  const silentCount = rmsValues.filter((rms) => rms < 0.015).length;
  const silentWindowFraction = Number((silentCount / audioPoints.length).toFixed(4));
  const clippedSamples = audioPoints.reduce((acc, point) => acc + point.clippedSamples, 0);
  const totalAnalysedSamples = audioPoints.length * 2048;
  const clippedSampleFraction = Number(
    (totalAnalysedSamples > 0 ? clippedSamples / totalAnalysedSamples : 0).toFixed(6),
  );
  const hasQualityFailure = clippedSampleFraction > 0.02 || dynamicRangeDb < 3;

  const audioResult: AudioFeatureResult = {
    status: hasQualityFailure ? "INSUFFICIENT_QUALITY" : "AVAILABLE",
    reason: hasQualityFailure
      ? "Live audio windows showed limited dynamic range or elevated clipping."
      : null,
    sourceSampleRateHz: 48_000,
    targetSampleRateHz: AUDIO_TARGET_SAMPLE_RATE_HZ,
    channelCount: 1,
    sourceDurationSec: Number(params.durationSec.toFixed(3)),
    sampleCount: totalAnalysedSamples,
    validSampleCount: totalAnalysedSamples,
    invalidSampleCount: 0,
    frameCount: audioPoints.length,
    validFrameCount: audioPoints.length,
    frameCoverageFraction: 1,
    rmsAmplitude: Number((rmsValues.reduce((acc, v) => acc + v, 0) / rmsValues.length).toFixed(6)),
    peakAmplitude: Number(Math.max(...peakValues).toFixed(6)),
    clippedSampleFraction,
    frames: audioPoints.slice(0, 48).map((point, index) => ({
      frameIndex: index,
      startSec: Number(point.timestampSec.toFixed(3)),
      endSec: Number((point.timestampSec + DEFAULT_LIVE_SAMPLE_INTERVAL_MS / 1000).toFixed(3)),
      logEnergyDbfs: Number((logEnergies[index] ?? -120).toFixed(2)),
      rmsAmplitude: point.audioRms ?? 0,
      peakAmplitude: point.audioPeak ?? point.audioRms ?? 0,
      clippedSampleFraction: Number((point.clippedSamples / 2048).toFixed(6)),
      invalidSampleCount: 0,
      status: point.clippedSamples / 2048 > 0.02 ? "INSUFFICIENT_QUALITY" : "AVAILABLE",
    })),
  };

  return { audioResult, dynamicRangeDb, silentWindowFraction };
}

export async function buildCompletedLiveReportAndBundle(params: {
  metrics: LiveStreamMetricsSnapshot;
  faceObservations: FaceObservation[];
  faceProcessorStatus: "AVAILABLE" | "UNAVAILABLE" | "FAILED" | "CANCELLED";
  faceDisabledReason?: string | null;
}): Promise<{
  report: ForensicAnalysisReport;
  evidenceBundle: EvidenceBundle;
  faceSampling: FaceSamplingResult | null;
}> {
  const { metrics, faceObservations, faceProcessorStatus } = params;
  const durationSec = Number(Math.max(0, metrics.elapsedSec).toFixed(3));
  const width = metrics.videoWidth ?? 640;
  const height = metrics.videoHeight ?? 360;
  const analyzedAt = new Date().toISOString();

  const descriptorPayload = JSON.stringify({
    sourceKind: metrics.sourceKind,
    startedAt: metrics.sessionStartedAtIso,
    analyzedAt,
    durationSec,
    width,
    height,
    sampledFrames: metrics.sampledFrames,
    hasAudioTrack: metrics.hasAudioTrack,
    droppedFramesBackpressure: metrics.droppedFramesBackpressure,
  });
  const sha256 = await computeMetadataSha256Hex(descriptorPayload);

  const lumaPoints = metrics.points
    .map((p) => p.videoLuma)
    .filter((v): v is number => v !== null && Number.isFinite(v));
  const motionPoints = metrics.points
    .map((p) => p.motionDelta)
    .filter((v): v is number => v !== null && Number.isFinite(v));

  const averageLuminance =
    lumaPoints.length > 0
      ? Number((lumaPoints.reduce((acc, v) => acc + v, 0) / lumaPoints.length).toFixed(4))
      : 0;
  const averageFrameEdgeDifference =
    motionPoints.length > 0
      ? Number((motionPoints.reduce((acc, v) => acc + v, 0) / motionPoints.length).toFixed(4))
      : 0;
  const brightness =
    averageLuminance < 0.14 ? "LOW" : averageLuminance > 0.88 ? "HIGH" : "WITHIN_SCREENING_RANGE";

  const { audioResult, dynamicRangeDb, silentWindowFraction } = buildLiveAudioResult({
    hasAudioTrack: metrics.hasAudioTrack,
    durationSec,
    points: metrics.points,
    cancelled: metrics.state === "CANCELLED",
  });

  const resolvedFaceObservations =
    faceObservations.length > 0
      ? faceObservations
      : [
          createUnavailableFaceObservation({
            captureSequence: 0,
            requestedTimestampSec: 0,
            frameWidth: width,
            frameHeight: height,
            status:
              faceProcessorStatus === "CANCELLED"
                ? "CANCELLED"
                : faceProcessorStatus === "UNAVAILABLE"
                  ? "PROCESSING_UNAVAILABLE"
                  : "SAMPLING_FAILED",
            processorStatus: faceProcessorStatus === "AVAILABLE" ? "FAILED" : faceProcessorStatus,
            failureReason:
              params.faceDisabledReason ??
              "No completed live video frames were processed by the face sampler.",
          }),
        ];

  const faceSampling = createFaceSamplingResult(
    resolvedFaceObservations,
    faceObservations.length > 0 ? faceProcessorStatus : "UNAVAILABLE",
  );

  const faceEvidenceBundle = createFaceEvidenceBundle(faceSampling);
  const audioEvidenceBundle = createAudioEvidenceBundle(audioResult);
  const modelRecords = buildModelScreeningEvidenceRecords(metrics.modelScreening, durationSec);

  const millisecondTimeBase = rationalTimeBase(1, 1000);
  const videoCoverage =
    metrics.hasVideoTrack && durationSec > 0
      ? rationalInterval(
          normalizeTimestampTicks(0, millisecondTimeBase),
          normalizeTimestampTicks(Math.max(1, Math.round(durationSec * 1000)), millisecondTimeBase),
        )
      : null;
  const audioCoverage =
    metrics.hasAudioTrack && durationSec > 0
      ? rationalInterval(
          normalizeTimestampTicks(0, millisecondTimeBase),
          normalizeTimestampTicks(Math.max(1, Math.round(durationSec * 1000)), millisecondTimeBase),
        )
      : null;

  const syncAlignment = alignStreamMappings({
    analysisRunId: sha256,
    sourceMediaSha256: sha256,
    audio: {
      analysisRunId: sha256,
      sourceMediaSha256: sha256,
      stream: "AUDIO",
      timelineId: "live-webaudio-analyser-clock",
      origin: "UNSPECIFIED",
      mappingStatus: audioCoverage ? "INCOMPLETE" : "INVALID",
      mappingMethod: "Live browser Web Audio AnalyserNode sampling aligned only to wall clock",
      mappingVersion: "meetshield-live-audio-clock-v1",
      timeBase: millisecondTimeBase,
      coverage: audioCoverage,
      gaps: [],
      discontinuities: [],
      uncertainty: null,
      coverageComplete: false,
      verifiedCommonOriginId: null,
      decoderProvenance: "Browser AudioContext.createMediaStreamSource",
      container: null,
      codec: null,
      codecBoundaryTreatment: "UNVERIFIED",
      primingSamples: null,
      preSkipSamples: null,
      finalDiscardSamples: null,
      editListVerified: false,
      gapHandlingVerified: false,
    } satisfies StreamTimelineMapping,
    video: {
      analysisRunId: sha256,
      sourceMediaSha256: sha256,
      stream: "VIDEO",
      timelineId: "live-video-capture-timeline",
      origin: "HTML_MEDIA_TIMELINE",
      mappingStatus: videoCoverage ? "INCOMPLETE" : "INVALID",
      mappingMethod: "Live HTMLVideoElement / MediaStream capture timeline",
      mappingVersion: "meetshield-live-video-clock-v1",
      timeBase: millisecondTimeBase,
      coverage: videoCoverage,
      gaps: [],
      discontinuities: [],
      uncertainty: null,
      coverageComplete: false,
      verifiedCommonOriginId: null,
      decoderProvenance: "Browser MediaStream + HTMLVideoElement",
      container: null,
      codec: null,
      codecBoundaryTreatment: "UNVERIFIED",
      primingSamples: null,
      preSkipSamples: null,
      finalDiscardSamples: null,
      editListVerified: false,
      gapHandlingVerified: false,
    } satisfies StreamTimelineMapping,
  });
  const syncBundle = createSynchronizationEvidenceBundle(syncAlignment);

  const combinedBundle = EvidenceBundleSchema.parse({
    schemaVersion: audioEvidenceBundle.schemaVersion,
    evidence: [
      ...faceEvidenceBundle.evidence,
      ...audioEvidenceBundle.evidence,
      ...syncBundle.evidence,
      ...modelRecords,
    ],
    ruleTraces: [
      ...faceEvidenceBundle.ruleTraces,
      ...audioEvidenceBundle.ruleTraces,
      ...syncBundle.ruleTraces,
    ],
  });
  const evidenceBundle = addConservativeFusionOutcome(combinedBundle);

  const findings: ForensicQualityFinding[] = [];
  if (metrics.sourceKind === "SCREEN_OR_TAB") {
    findings.push({
      code: "LIVE_SCREEN_OR_TAB_SOURCE",
      severity: "INFO",
      message:
        "Media originated from browser tab/screen capture (not direct camera hardware or native Zoom/Teams platform APIs).",
    });
  } else {
    findings.push({
      code: "LIVE_CAMERA_MICROPHONE_SOURCE",
      severity: "INFO",
      message:
        "Media originated from browser-authorized camera/microphone hardware and remained strictly on-device.",
    });
  }
  if (!metrics.hasAudioTrack) {
    findings.push({
      code: "LIVE_NO_AUDIO_TRACK",
      severity: "WARNING",
      message: "Audio screening could not run because no live audio track was shared or permitted.",
    });
  }
  if (metrics.droppedFramesBackpressure > 0 || metrics.timestampGapsCount > 0) {
    findings.push({
      code: "LIVE_STREAM_GAPS_OBSERVED",
      severity: "WARNING",
      message: `${metrics.droppedFramesBackpressure} frame(s) were skipped cleanly under backpressure and ${metrics.timestampGapsCount} timestamp gap(s) were logged.`,
    });
  }
  if (metrics.errorCode === "TRACK_ENDED_UNEXPECTEDLY") {
    findings.push({
      code: "LIVE_TRACK_INTERRUPTED",
      severity: "WARNING",
      message: "Live media track ended or was revoked before manual stop.",
    });
  }

  const timeline: ForensicTimelineEvent[] = metrics.points.slice(0, 60).map((point, index) => ({
    id: `live-sample-${index + 1}`,
    sampleIndex: index + 1,
    timestampSec: Number(point.timestampSec.toFixed(3)),
    audioTimestampSec: point.audioRms !== null ? Number(point.timestampSec.toFixed(3)) : null,
    label: `Live #${point.sequence + 1}`,
    audioEnergy: point.audioRms !== null ? Number((point.audioRms * 100).toFixed(2)) : null,
    frameChange: point.motionDelta !== null ? Number((point.motionDelta * 100).toFixed(2)) : null,
    detail: `face=${point.faceStatus}${point.droppedBackpressure ? " · backpressure-drop" : ""}`,
  }));

  const report: ForensicAnalysisReport = {
    reportId: `FR-LIVE-${sha256.slice(0, 8).toUpperCase()}`,
    analyzedAt,
    engineVersion: `${FORENSIC_ENGINE_VERSION} (${LIVE_STREAMING_ENGINE_VERSION})`,
    processingMode: "ON_DEVICE_BROWSER",
    fileName:
      metrics.sourceKind === "SCREEN_OR_TAB"
        ? "live-screen-capture-session.stream"
        : "live-camera-mic-session.stream",
    fileSizeBytes: 0,
    mimeType:
      metrics.sourceKind === "SCREEN_OR_TAB"
        ? "video/x-meetshield-live-display"
        : "video/x-meetshield-live-camera",
    sha256,
    scanResult: {
      status: "CLEAN",
      sha256,
      detectedFormat:
        metrics.sourceKind === "SCREEN_OR_TAB" ? "LIVE_DISPLAY_STREAM" : "LIVE_CAMERA_MIC_STREAM",
      mimeType:
        metrics.sourceKind === "SCREEN_OR_TAB"
          ? "video/x-meetshield-live-display"
          : "video/x-meetshield-live-camera",
      sizeBytes: 0,
      checkedAt: analyzedAt,
      scannerEngine: "MeetShield Live Browser Stream Boundary v1",
    },
    mediaSpecs: {
      durationSec,
      width,
      height,
      hasAudio: metrics.hasAudioTrack,
      hasVideo: metrics.hasVideoTrack,
      frameRate: null,
    },
    quality: {
      status:
        !metrics.hasAudioTrack ||
        metrics.droppedFramesBackpressure > 0 ||
        brightness !== "WITHIN_SCREENING_RANGE"
          ? "LIMITED"
          : "BASIC_CHECKS_PASSED",
      rulesVersion: QUALITY_RULES_VERSION,
      findings,
      audio: {
        durationSec: audioResult.sourceDurationSec,
        clippingSampleFraction: audioResult.clippedSampleFraction,
        silentWindowFraction,
      },
      video: {
        brightness,
        averageSampledMotion: averageFrameEdgeDifference,
        faceCoverage: null,
        frameRate: null,
      },
    },
    interpretation: {
      outcome: "INCONCLUSIVE",
      rulesVersion: QUALITY_RULES_VERSION,
      audioVideoSynchronization: {
        status: "UNAVAILABLE",
        reason:
          "Live browser camera/audio and display-capture streams do not expose verified shared container clocks for scientific AV-sync scoring.",
      },
      rPPG: {
        status: "UNAVAILABLE",
        reason:
          "Experimental physiological inference and pulse estimation remain deferred without independent validation.",
      },
      limitations: [
        metrics.modelScreening.visual.status === "AVAILABLE" ||
        metrics.modelScreening.audio.status === "AVAILABLE"
          ? `Experimental browser-local ONNX screening ran (visual=${metrics.modelScreening.visual.score !== null ? metrics.modelScreening.visual.score.toFixed(4) : "UNAVAILABLE"}, audio=${metrics.modelScreening.audio.score !== null ? metrics.modelScreening.audio.score.toFixed(4) : "UNAVAILABLE"}); scores are uncalibrated signals, not proof of manipulation.`
          : "Pretrained visual deepfake and audio spoof classifiers did not execute on this live session.",
        "Live browser capture telemetry is technical signal monitoring only and does not prove identity, liveness, authenticity, or manipulation.",
        "Raw live video/audio frames remained in transient browser RAM and were released when streaming stopped.",
      ],
    },
    sampling: {
      sampleCount: metrics.sampledFrames,
      videoTimestampBasis:
        "Live capture wall-clock / HTMLVideoElement currentTime with dropped-frame tracking; not container PTS.",
      audioTimestampBasis:
        "Live Web Audio AnalyserNode PCM window RMS telemetry; not aligned to verified container clocks.",
      activityCorrelationBasis:
        "Unavailable for independent validity claims; visual motion and audio RMS are shown separately.",
    },
    measurements: {
      averageLuminance,
      averageFrameEdgeDifference,
      sampledAudioDynamicRangeDb: dynamicRangeDb,
      activityCorrelation: null,
    },
    timeline,
  };

  return { report, evidenceBundle, faceSampling };
}

export class LiveStreamingController {
  private runToken = 0;
  private state: LiveSessionState = "IDLE";
  private sourceKind: LiveCaptureSourceKind = "CAMERA_MICROPHONE";
  private stream: MediaStream | null = null;
  private videoElement: HTMLVideoElement | null = null;
  private ownsVideoElement = false;
  private audioContext: AudioContext | null = null;
  private audioSource: MediaStreamAudioSourceNode | null = null;
  private analyser: AnalyserNode | null = null;
  private audioTimeDomainBuffer: Float32Array<ArrayBuffer> | null = null;
  private qualityCanvas: HTMLCanvasElement | null = null;
  private faceCanvas: HTMLCanvasElement | null = null;
  private previousLuma: Float32Array | null = null;
  private timerId: number | null = null;
  private faceSampler: FaceSampler | null = null;
  private faceAbortController: AbortController | null = null;
  private faceSamplerReady = false;
  private faceSamplerDisabledReason: string | null = null;
  private inFlightFrameProcessing = false;
  private sessionStartedAtMs = 0;
  private pausedAccumulatedMs = 0;
  private pauseStartedAtMs: number | null = null;
  private sessionStartedAtIso: string | null = null;
  private sequence = 0;
  private sampledFrames = 0;
  private droppedFramesBackpressure = 0;
  private timestampGapsCount = 0;
  private discontinuityCount = 0;
  private lastSampleTimestampSec: number | null = null;
  private lastMediaCurrentTimeSec: number | null = null;
  private totalLatencyMs = 0;
  private lastLatencyMs: number | null = null;
  private faceFramesAvailable = 0;
  private faceNoFaceCount = 0;
  private faceMultiFaceCount = 0;
  private cameraLabel: string | null = null;
  private microphoneLabel: string | null = null;
  private displayLabel: string | null = null;
  private videoWidth: number | null = null;
  private videoHeight: number | null = null;
  private errorCode: LiveAcquisitionErrorCode | null = null;
  private errorMessage: string | null = null;
  private readonly warnings: string[] = [];
  private readonly telemetryBuffer = new BoundedRingBuffer<LiveTelemetryPoint>(
    MAX_LIVE_TELEMETRY_POINTS,
  );
  private readonly faceObservationsBuffer = new BoundedRingBuffer<FaceObservation>(
    MAX_LIVE_FACE_OBSERVATIONS,
  );
  private readonly modelProvider = createPretrainedModelScreeningProvider();
  private modelScreening: ModelScreeningSnapshot = this.modelProvider.inspectAvailability();
  private screeningRunner: BrowserModelScreeningRunner | null = null;
  private screeningAbortController: AbortController | null = null;
  private visualScreeningInFlight = false;
  private audioScreeningInFlight = false;
  private lastVisualScreeningAtMs = 0;
  private lastAudioScreeningAtMs = 0;
  private readonly liveAudioChunks = new BoundedRingBuffer<Float32Array>(36);
  private options: LiveSessionOptions;
  private trackCleanupCallbacks: Array<() => void> = [];
  private maxDurationSec = MAX_LIVE_DURATION_SEC;

  constructor(options: LiveSessionOptions) {
    this.options = options;
    this.sourceKind = options.sourceKind;
    this.maxDurationSec = Math.min(
      MAX_LIVE_DURATION_SEC,
      Math.max(1, options.maxDurationSec ?? MAX_LIVE_DURATION_SEC),
    );
  }

  updateOptions(next: Partial<LiveSessionOptions>): void {
    this.options = { ...this.options, ...next };
    if (next.previewVideoElement && this.stream && next.previewVideoElement !== this.videoElement) {
      this.attachPreviewElement(next.previewVideoElement, this.stream);
    }
  }

  getSnapshot(): LiveStreamMetricsSnapshot {
    const elapsedSec = this.computeElapsedSec();
    const videoTrack = this.stream?.getVideoTracks()[0] ?? null;
    const audioTrack = this.stream?.getAudioTracks()[0] ?? null;
    return {
      state: this.state,
      sourceKind: this.sourceKind,
      sessionStartedAtIso: this.sessionStartedAtIso,
      elapsedSec,
      cameraLabel: this.cameraLabel,
      microphoneLabel: this.microphoneLabel,
      displayLabel: this.displayLabel,
      hasVideoTrack:
        Boolean(videoTrack && videoTrack.readyState !== "ended") || this.sampledFrames > 0,
      hasAudioTrack:
        Boolean(audioTrack && audioTrack.readyState !== "ended") || this.hasCapturedAudio(),
      videoWidth: this.videoWidth,
      videoHeight: this.videoHeight,
      sampledFrames: this.sampledFrames,
      droppedFramesBackpressure: this.droppedFramesBackpressure,
      timestampGapsCount: this.timestampGapsCount,
      discontinuityCount: this.discontinuityCount,
      lastLatencyMs: this.lastLatencyMs,
      averageLatencyMs:
        this.sampledFrames > 0
          ? Number((this.totalLatencyMs / this.sampledFrames).toFixed(1))
          : null,
      throughputFps:
        elapsedSec > 0.25 ? Number((this.sampledFrames / elapsedSec).toFixed(2)) : null,
      faceFramesAvailable: this.faceFramesAvailable,
      faceNoFaceCount: this.faceNoFaceCount,
      faceMultiFaceCount: this.faceMultiFaceCount,
      points: this.telemetryBuffer.toArray(),
      modelScreening: this.modelScreening,
      clockMetadata: {
        videoFrameCallbackSupported:
          typeof HTMLVideoElement !== "undefined" &&
          typeof HTMLVideoElement.prototype.requestVideoFrameCallback === "function",
        audioOutputTimestampSupported:
          typeof AudioContext !== "undefined" &&
          typeof AudioContext.prototype.getOutputTimestamp === "function",
        videoClockOrigin: "HTML_MEDIA_TIMELINE",
        audioClockOrigin: this.audioContext ? "AUDIO_CONTEXT_CLOCK" : "UNAVAILABLE",
        commonContainerClockAvailable: false,
        disclosure:
          "Live browser streams expose independent HTMLMediaElement and AudioContext clocks without a verified hardware-common origin; AV synchronization offset remains abstained.",
      },
      errorCode: this.errorCode,
      errorMessage: this.errorMessage,
      warnings: [...this.warnings],
    };
  }

  private hasCapturedAudio(): boolean {
    return this.telemetryBuffer.toArray().some((point) => point.audioRms !== null);
  }

  private computeElapsedSec(): number {
    if (this.sessionStartedAtMs <= 0) return 0;
    const now = this.pauseStartedAtMs ?? performance.now();
    return Number(
      (Math.max(0, now - this.sessionStartedAtMs - this.pausedAccumulatedMs) / 1000).toFixed(2),
    );
  }

  private emitUpdate(): void {
    this.options.onUpdate?.(this.getSnapshot());
  }

  private resetMetricsForRun(sourceKind: LiveCaptureSourceKind): void {
    this.sourceKind = sourceKind;
    this.sequence = 0;
    this.sampledFrames = 0;
    this.droppedFramesBackpressure = 0;
    this.timestampGapsCount = 0;
    this.discontinuityCount = 0;
    this.lastSampleTimestampSec = null;
    this.lastMediaCurrentTimeSec = null;
    this.totalLatencyMs = 0;
    this.lastLatencyMs = null;
    this.faceFramesAvailable = 0;
    this.faceNoFaceCount = 0;
    this.faceMultiFaceCount = 0;
    this.cameraLabel = null;
    this.microphoneLabel = null;
    this.displayLabel = null;
    this.videoWidth = null;
    this.videoHeight = null;
    this.errorCode = null;
    this.errorMessage = null;
    this.warnings.length = 0;
    this.previousLuma = null;
    this.telemetryBuffer.clear();
    this.faceObservationsBuffer.clear();
    this.liveAudioChunks.clear();
    this.visualScreeningInFlight = false;
    this.audioScreeningInFlight = false;
    this.lastVisualScreeningAtMs = 0;
    this.lastAudioScreeningAtMs = 0;
    this.modelScreening = this.modelProvider.inspectAvailability();
    this.sessionStartedAtMs = 0;
    this.pausedAccumulatedMs = 0;
    this.pauseStartedAtMs = null;
    this.sessionStartedAtIso = null;
    this.faceSamplerDisabledReason = null;
  }

  private attachPreviewElement(element: HTMLVideoElement, stream: MediaStream): void {
    this.videoElement = element;
    this.ownsVideoElement = false;
    element.muted = true;
    element.playsInline = true;
    element.srcObject = stream;
    try {
      const playPromise = element.play?.();
      if (playPromise && typeof playPromise.catch === "function") {
        void playPromise.catch(() => {
          // Headless/autoplay policies may settle slightly later or be mocked.
        });
      }
    } catch {
      // JSDOM or headless browsers may not implement HTMLMediaElement.play.
    }
  }

  private releaseResources(): void {
    if (this.timerId !== null && typeof window !== "undefined") {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }

    for (const cleanup of this.trackCleanupCallbacks) {
      cleanup();
    }
    this.trackCleanupCallbacks = [];

    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore already stopped tracks.
        }
      }
      this.stream = null;
    }

    if (this.videoElement) {
      try {
        this.videoElement.pause();
        this.videoElement.srcObject = null;
      } catch {
        // Ignore teardown issues on detached nodes.
      }
      if (this.ownsVideoElement) {
        this.videoElement = null;
      }
    }

    if (this.audioSource) {
      try {
        this.audioSource.disconnect();
      } catch {
        // Ignore.
      }
      this.audioSource = null;
    }
    this.analyser = null;
    this.audioTimeDomainBuffer = null;

    if (this.audioContext) {
      const ctx = this.audioContext;
      this.audioContext = null;
      void ctx.close().catch(() => {
        // Ignore closed AudioContext.
      });
    }

    if (this.faceAbortController) {
      this.faceAbortController.abort();
      this.faceAbortController = null;
    }
    if (this.faceSampler) {
      this.faceSampler.close();
      this.faceSampler = null;
    }
    if (this.screeningAbortController) {
      this.screeningAbortController.abort();
      this.screeningAbortController = null;
    }
    if (this.screeningRunner) {
      this.screeningRunner.close();
      this.screeningRunner = null;
    }
    this.visualScreeningInFlight = false;
    this.audioScreeningInFlight = false;
    this.faceSamplerReady = false;
    this.inFlightFrameProcessing = false;
    this.previousLuma = null;
  }

  async start(override?: Partial<LiveSessionOptions>): Promise<void> {
    if (override) {
      this.options = { ...this.options, ...override };
    }
    const token = ++this.runToken;
    this.releaseResources();
    this.resetMetricsForRun(this.options.sourceKind);

    if (!this.options.consentConfirmed) {
      const error = new LiveCaptureError(
        "CONSENT_REQUIRED",
        "Explicitly confirm on-device live capture consent before requesting camera, microphone, or screen access.",
      );
      this.state = "ERROR";
      this.errorCode = error.code;
      this.errorMessage = error.message;
      const snap = this.getSnapshot();
      this.emitUpdate();
      this.options.onError?.(snap);
      return;
    }

    if (typeof window === "undefined" || typeof navigator === "undefined") {
      this.failSession(
        token,
        "UNSUPPORTED_BROWSER",
        "Live media APIs are only available inside an active browser session.",
      );
      return;
    }
    if (window.isSecureContext === false) {
      this.failSession(
        token,
        "INSECURE_CONTEXT",
        "Live camera, microphone, and screen capture require HTTPS or localhost (secure browser context).",
      );
      return;
    }

    const mediaDevices = navigator.mediaDevices;
    if (
      this.sourceKind === "CAMERA_MICROPHONE" &&
      typeof mediaDevices?.getUserMedia !== "function"
    ) {
      this.failSession(
        token,
        "UNSUPPORTED_BROWSER",
        "This browser does not support navigator.mediaDevices.getUserMedia for live camera/microphone input.",
      );
      return;
    }
    if (
      this.sourceKind === "SCREEN_OR_TAB" &&
      typeof mediaDevices?.getDisplayMedia !== "function"
    ) {
      this.failSession(
        token,
        "UNSUPPORTED_BROWSER",
        "This browser does not support navigator.mediaDevices.getDisplayMedia for tab or screen capture.",
      );
      return;
    }

    this.state = "REQUESTING_PERMISSION";
    this.emitUpdate();

    let stream: MediaStream;
    try {
      if (this.sourceKind === "CAMERA_MICROPHONE") {
        const videoConstraint: MediaTrackConstraints | boolean = this.options.videoDeviceId
          ? {
              deviceId: { exact: this.options.videoDeviceId },
              width: { ideal: 640 },
              height: { ideal: 360 },
            }
          : { width: { ideal: 640 }, height: { ideal: 360 } };
        const audioConstraint: MediaTrackConstraints | boolean =
          this.options.includeAudio === false
            ? false
            : this.options.audioDeviceId
              ? { deviceId: { exact: this.options.audioDeviceId } }
              : true;
        stream = await mediaDevices.getUserMedia({
          video: videoConstraint,
          audio: audioConstraint,
        });
      } else {
        stream = await mediaDevices.getDisplayMedia({
          video: true,
          audio: this.options.includeAudio !== false,
        });
      }
    } catch (error) {
      if (token !== this.runToken) return;
      const mapped = classifyLiveAcquisitionError(error, this.sourceKind);
      this.failSession(token, mapped.code, mapped.message);
      return;
    }

    if (token !== this.runToken) {
      for (const track of stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore.
        }
      }
      return;
    }

    this.stream = stream;
    const videoTracks = stream.getVideoTracks();
    const audioTracks = stream.getAudioTracks();
    const primaryVideo = videoTracks[0] ?? null;
    const primaryAudio = audioTracks[0] ?? null;

    if (this.sourceKind === "SCREEN_OR_TAB") {
      this.displayLabel = primaryVideo?.label?.trim() || "Authorized browser tab / screen";
      this.microphoneLabel = primaryAudio?.label?.trim() || null;
      if (this.options.includeAudio !== false && !primaryAudio) {
        this.warnings.push(
          "No audio track was shared with the selected tab/screen; audio screening remains unavailable for this session.",
        );
      }
    } else {
      this.cameraLabel = primaryVideo?.label?.trim() || "Browser camera";
      this.microphoneLabel = primaryAudio?.label?.trim() || null;
      if (this.options.includeAudio !== false && !primaryAudio) {
        this.warnings.push("No active microphone track was supplied by the browser.");
      }
    }

    const settings = primaryVideo?.getSettings?.();
    this.videoWidth =
      typeof settings?.width === "number" && settings.width > 0 ? settings.width : 640;
    this.videoHeight =
      typeof settings?.height === "number" && settings.height > 0 ? settings.height : 360;

    for (const track of stream.getTracks()) {
      const handleEnded = () => {
        if (token !== this.runToken || this.state !== "STREAMING") return;
        this.warnings.push(
          `Media track "${track.label || track.kind}" ended unexpectedly or sharing was stopped by the user.`,
        );
        this.errorCode = "TRACK_ENDED_UNEXPECTEDLY";
        this.errorMessage =
          "Live capture track ended unexpectedly (hardware disconnected, browser sharing stopped, or permission revoked).";
        void this.stopAndFinalize();
      };
      const handleMute = () => {
        if (token !== this.runToken) return;
        this.discontinuityCount += 1;
        this.warnings.push(`Track "${track.kind}" became muted mid-stream.`);
        this.emitUpdate();
      };
      track.addEventListener("ended", handleEnded);
      track.addEventListener("mute", handleMute);
      this.trackCleanupCallbacks.push(() => {
        track.removeEventListener("ended", handleEnded);
        track.removeEventListener("mute", handleMute);
      });
    }

    if (this.options.previewVideoElement) {
      this.attachPreviewElement(this.options.previewVideoElement, stream);
    } else if (typeof document !== "undefined") {
      const video = document.createElement("video");
      this.attachPreviewElement(video, stream);
      this.ownsVideoElement = true;
    }

    if (primaryAudio) {
      this.setupAudioAnalyser(stream);
    }

    if (this.options.enableFaceSampling !== false) {
      this.initializeFaceSamplerAsync(token);
    } else {
      this.faceSamplerDisabledReason = "Face detection disabled for this session.";
    }

    this.sessionStartedAtMs = performance.now();
    this.sessionStartedAtIso = new Date().toISOString();
    this.state = "STREAMING";
    this.emitUpdate();

    const intervalMs = Math.max(
      100,
      this.options.sampleIntervalMs ?? DEFAULT_LIVE_SAMPLE_INTERVAL_MS,
    );
    if (typeof window !== "undefined") {
      this.timerId = window.setInterval(() => {
        void this.processTick(token);
      }, intervalMs);
    }
  }

  private setupAudioAnalyser(stream: MediaStream): void {
    if (typeof window === "undefined") return;
    const AudioCtx =
      window.AudioContext ??
      (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      this.warnings.push("Web Audio AudioContext is unavailable; audio RMS telemetry skipped.");
      return;
    }
    try {
      const ctx = new AudioCtx();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      source.connect(analyser);
      this.audioContext = ctx;
      this.audioSource = source;
      this.analyser = analyser;
      this.audioTimeDomainBuffer = new Float32Array(new ArrayBuffer(analyser.fftSize * 4));
      if (ctx.state === "suspended") {
        void ctx.resume().catch(() => {
          // Ignore resume blocks.
        });
      }
    } catch {
      this.warnings.push("Could not attach Web Audio analyser to live microphone/tab audio.");
    }
  }

  private initializeFaceSamplerAsync(token: number): void {
    const controller = new AbortController();
    this.faceAbortController = controller;
    const sampler = new FaceSampler(controller.signal);
    this.faceSampler = sampler;
    void sampler
      .initialize()
      .then(() => {
        if (token !== this.runToken || controller.signal.aborted) {
          sampler.close();
          return;
        }
        const ready = sampler.getStatus() === "AVAILABLE";
        this.faceSamplerReady = ready;
        if (!ready) {
          this.faceSamplerDisabledReason =
            sampler.getFailureReason() ??
            "Face landmark worker failed to initialize for live frames.";
          this.warnings.push(this.faceSamplerDisabledReason);
        }
        this.emitUpdate();
      })
      .catch((error) => {
        if (token !== this.runToken) return;
        this.faceSamplerReady = false;
        this.faceSamplerDisabledReason =
          error instanceof Error ? error.message : "Face sampler initialization failed.";
        this.warnings.push(this.faceSamplerDisabledReason);
      });
  }

  private failSession(token: number, code: LiveAcquisitionErrorCode, message: string): void {
    if (token !== this.runToken) return;
    this.releaseResources();
    this.state = "ERROR";
    this.errorCode = code;
    this.errorMessage = message;
    const snap = this.getSnapshot();
    this.emitUpdate();
    this.options.onError?.(snap);
  }

  pause(): void {
    if (this.state !== "STREAMING") return;
    this.pauseStartedAtMs = performance.now();
    this.state = "PAUSED";
    this.emitUpdate();
  }

  resume(): void {
    if (this.state !== "PAUSED") return;
    if (this.pauseStartedAtMs !== null) {
      this.pausedAccumulatedMs += Math.max(0, performance.now() - this.pauseStartedAtMs);
      this.pauseStartedAtMs = null;
    }
    this.discontinuityCount += 1;
    this.state = "STREAMING";
    this.emitUpdate();
  }

  async stopAndFinalize(): Promise<LiveCompletedAnalysis> {
    const token = ++this.runToken;
    this.state = "FINALIZING";
    this.emitUpdate();

    const preStopSnapshot = this.getSnapshot();
    const faceProcessorStatus: "AVAILABLE" | "UNAVAILABLE" | "FAILED" | "CANCELLED" = this
      .faceSamplerReady
      ? "AVAILABLE"
      : this.faceObservationsBuffer.length > 0
        ? "FAILED"
        : "UNAVAILABLE";
    const capturedFaceObs = this.faceObservationsBuffer.toArray();
    const faceDisabledReason = this.faceSamplerDisabledReason;

    this.releaseResources();
    const completedSnapshot: LiveStreamMetricsSnapshot = {
      ...preStopSnapshot,
      state: "COMPLETED",
    };

    const result = await buildCompletedLiveReportAndBundle({
      metrics: completedSnapshot,
      faceObservations: capturedFaceObs,
      faceProcessorStatus,
      faceDisabledReason,
    });

    if (token === this.runToken) {
      this.state = "COMPLETED";
      const completed: LiveCompletedAnalysis = {
        ...result,
        metrics: completedSnapshot,
      };
      this.emitUpdate();
      this.options.onCompleted?.(completed);
      return completed;
    }

    return { ...result, metrics: completedSnapshot };
  }

  cancelAndDiscard(): void {
    ++this.runToken;
    this.releaseResources();
    this.resetMetricsForRun(this.sourceKind);
    this.state = "CANCELLED";
    const snap = this.getSnapshot();
    this.emitUpdate();
    this.options.onCancelled?.(snap);
  }

  dispose(): void {
    ++this.runToken;
    this.releaseResources();
    this.state = "IDLE";
  }

  private sampleAudioTelemetry(): {
    audioRms: number | null;
    audioPeak: number | null;
    clippedSamples: number;
  } {
    if (!this.analyser || !this.audioTimeDomainBuffer) {
      return { audioRms: null, audioPeak: null, clippedSamples: 0 };
    }
    this.analyser.getFloatTimeDomainData(this.audioTimeDomainBuffer);
    if (
      this.options.enablePretrainedScreening !== false &&
      typeof Worker !== "undefined" &&
      this.audioTimeDomainBuffer.length > 0
    ) {
      this.liveAudioChunks.push(new Float32Array(this.audioTimeDomainBuffer));
    }
    let sumSq = 0;
    let peak = 0;
    let clipped = 0;
    for (let i = 0; i < this.audioTimeDomainBuffer.length; i++) {
      const sample = this.audioTimeDomainBuffer[i] ?? 0;
      sumSq += sample * sample;
      const abs = Math.abs(sample);
      if (abs > peak) peak = abs;
      if (abs >= 0.995) clipped += 1;
    }
    const rms = Math.sqrt(sumSq / this.audioTimeDomainBuffer.length);
    return {
      audioRms: Number(rms.toFixed(4)),
      audioPeak: Number(peak.toFixed(4)),
      clippedSamples: clipped,
    };
  }

  private async processTick(token: number): Promise<void> {
    if (token !== this.runToken || this.state !== "STREAMING") return;

    const elapsedSec = this.computeElapsedSec();
    if (elapsedSec >= this.maxDurationSec) {
      this.warnings.push(`Reached bounded ${this.maxDurationSec}s session cap and finalized.`);
      await this.stopAndFinalize();
      return;
    }

    const tickStartMs = performance.now();
    const seq = this.sequence++;

    if (this.inFlightFrameProcessing) {
      this.droppedFramesBackpressure += 1;
      this.timestampGapsCount += 1;
      const audioMetrics = this.sampleAudioTelemetry();
      this.telemetryBuffer.push({
        sequence: seq,
        timestampSec: elapsedSec,
        actualTimestampSec: null,
        clockOrigin: "PERFORMANCE_CLOCK",
        videoLuma: null,
        motionDelta: null,
        ...audioMetrics,
        faceStatus: "SKIPPED",
        faceCount: null,
        faceCoverage: null,
        processingLatencyMs: Number((performance.now() - tickStartMs).toFixed(2)),
        droppedBackpressure: true,
      });
      this.emitUpdate();
      return;
    }

    this.inFlightFrameProcessing = true;
    let bitmap: ImageBitmap | null = null;
    try {
      const video = this.videoElement;
      const rawWidth = video && video.videoWidth > 0 ? video.videoWidth : (this.videoWidth ?? 640);
      const rawHeight =
        video && video.videoHeight > 0 ? video.videoHeight : (this.videoHeight ?? 360);
      this.videoWidth = rawWidth;
      this.videoHeight = rawHeight;

      const audioMetrics = this.sampleAudioTelemetry();
      let videoLuma: number | null = null;
      let motionDelta: number | null = null;
      let actualTimestampSec: number | null = null;
      let clockOrigin: "HTML_MEDIA_TIMELINE" | "PERFORMANCE_CLOCK" = "PERFORMANCE_CLOCK";

      if (
        video &&
        video.readyState >= 2 &&
        video.videoWidth > 0 &&
        typeof document !== "undefined"
      ) {
        if (!this.qualityCanvas) {
          this.qualityCanvas = document.createElement("canvas");
          this.qualityCanvas.width = QUALITY_CANVAS_WIDTH;
          this.qualityCanvas.height = QUALITY_CANVAS_HEIGHT;
        }
        const ctx = this.qualityCanvas.getContext("2d", { willReadFrequently: true });
        if (ctx) {
          ctx.drawImage(video, 0, 0, QUALITY_CANVAS_WIDTH, QUALITY_CANVAS_HEIGHT);
          const imageData = ctx.getImageData(0, 0, QUALITY_CANVAS_WIDTH, QUALITY_CANVAS_HEIGHT);
          const luma = lumaFromRgba(imageData.data);
          videoLuma = Number(averageLuma(luma).toFixed(4));
          motionDelta = this.previousLuma
            ? Number(frameDifference(this.previousLuma, luma).toFixed(4))
            : 0;
          this.previousLuma = luma;
        }

        if (Number.isFinite(video.currentTime) && video.currentTime >= 0) {
          if (
            this.lastMediaCurrentTimeSec !== null &&
            video.currentTime < this.lastMediaCurrentTimeSec - 0.05
          ) {
            this.discontinuityCount += 1;
          }
          this.lastMediaCurrentTimeSec = video.currentTime;
          actualTimestampSec = Number(video.currentTime.toFixed(3));
          clockOrigin = "HTML_MEDIA_TIMELINE";
        }
      }

      if (
        this.lastSampleTimestampSec !== null &&
        elapsedSec - this.lastSampleTimestampSec >
          ((this.options.sampleIntervalMs ?? DEFAULT_LIVE_SAMPLE_INTERVAL_MS) / 1000) * 2.5
      ) {
        this.timestampGapsCount += 1;
      }
      this.lastSampleTimestampSec = elapsedSec;

      let faceStatus: FaceObservation["status"] | "SKIPPED" = "SKIPPED";
      let faceCount: number | null = null;
      let faceCoverage: number | null = null;

      if (
        this.faceSampler &&
        this.faceSamplerReady &&
        video &&
        video.readyState >= 2 &&
        video.videoWidth > 0 &&
        typeof createImageBitmap === "function" &&
        typeof document !== "undefined"
      ) {
        const dims = calculateFaceFrameDimensions(video.videoWidth, video.videoHeight);
        if (!this.faceCanvas) {
          this.faceCanvas = document.createElement("canvas");
        }
        this.faceCanvas.width = dims.width;
        this.faceCanvas.height = dims.height;
        const faceCtx = this.faceCanvas.getContext("2d");
        if (faceCtx) {
          faceCtx.drawImage(video, 0, 0, dims.width, dims.height);
          bitmap = await createImageBitmap(this.faceCanvas);
          if (token !== this.runToken || this.state !== "STREAMING") {
            bitmap.close();
            bitmap = null;
            return;
          }
          const faceObs = await this.faceSampler.processFrame({
            bitmap,
            captureSequence: this.faceObservationsBuffer.length,
            requestedTimestampSec: elapsedSec,
            actualTimestampSec: actualTimestampSec ?? elapsedSec,
            frameWidth: dims.width,
            frameHeight: dims.height,
          });
          // Ownership of bitmap was transferred to Worker inside FaceSampler.
          bitmap = null;
          if (token !== this.runToken) return;

          this.faceObservationsBuffer.push(faceObs);
          faceStatus = faceObs.status;
          faceCount = faceObs.detectedFaceCount;
          faceCoverage = faceObs.faces[0]?.landmarkCoverage ?? null;
          if (faceObs.status === "FACE_AVAILABLE") this.faceFramesAvailable += 1;
          else if (faceObs.status === "NO_FACE") this.faceNoFaceCount += 1;
          else if (faceObs.status === "MULTIPLE_FACES") this.faceMultiFaceCount += 1;
        }
      }

      const latencyMs = Number((performance.now() - tickStartMs).toFixed(2));
      this.sampledFrames += 1;
      this.totalLatencyMs += latencyMs;
      this.lastLatencyMs = latencyMs;

      this.telemetryBuffer.push({
        sequence: seq,
        timestampSec: elapsedSec,
        actualTimestampSec,
        clockOrigin,
        videoLuma,
        motionDelta,
        ...audioMetrics,
        faceStatus,
        faceCount,
        faceCoverage,
        processingLatencyMs: latencyMs,
        droppedBackpressure: false,
      });

      this.maybeTriggerBackgroundOnnxScreening(token, video, audioMetrics.audioRms !== null);
      this.emitUpdate();
    } catch (error) {
      if (token === this.runToken && this.state === "STREAMING") {
        this.warnings.push(
          error instanceof Error
            ? `Frame sample skipped: ${error.message}`
            : "Live frame sample skipped due to browser error.",
        );
      }
    } finally {
      if (bitmap) {
        try {
          bitmap.close();
        } catch {
          // Ignore.
        }
      }
      this.inFlightFrameProcessing = false;
    }
  }

  private maybeTriggerBackgroundOnnxScreening(
    token: number,
    video: HTMLVideoElement | null,
    hasAudioSample: boolean,
  ): void {
    if (this.options.enablePretrainedScreening === false || typeof Worker === "undefined") {
      return;
    }
    if (!this.screeningRunner) {
      this.screeningRunner = new BrowserModelScreeningRunner();
      this.screeningAbortController = new AbortController();
    }
    const runner = this.screeningRunner;
    const signal = this.screeningAbortController?.signal;
    const now = performance.now();

    if (
      !this.visualScreeningInFlight &&
      video &&
      video.readyState >= 2 &&
      video.videoWidth > 0 &&
      (this.lastVisualScreeningAtMs === 0 || now - this.lastVisualScreeningAtMs > 10_000)
    ) {
      this.visualScreeningInFlight = true;
      this.lastVisualScreeningAtMs = now;
      void runner
        .scoreVisualSource(video, video.videoWidth, video.videoHeight, signal)
        .then((branch) => {
          if (token !== this.runToken) return;
          this.modelScreening = {
            ...this.modelScreening,
            evaluatedAtIso: new Date().toISOString(),
            visual: branch,
          };
          this.emitUpdate();
        })
        .catch(() => {
          // Cancellation or unavailable asset keeps current snapshot honest.
        })
        .finally(() => {
          this.visualScreeningInFlight = false;
        });
    }

    if (
      !this.audioScreeningInFlight &&
      hasAudioSample &&
      this.audioContext &&
      this.liveAudioChunks.length >= 6 &&
      (this.lastAudioScreeningAtMs === 0 || now - this.lastAudioScreeningAtMs > 12_000)
    ) {
      this.audioScreeningInFlight = true;
      this.lastAudioScreeningAtMs = now;
      const chunks = this.liveAudioChunks.toArray();
      const totalSamples = chunks.reduce((sum, c) => sum + c.length, 0);
      const merged = new Float32Array(totalSamples);
      let offset = 0;
      for (const c of chunks) {
        merged.set(c, offset);
        offset += c.length;
      }
      const mono16k = downsampleMonoTo16k([merged], this.audioContext.sampleRate);
      merged.fill(0);
      void runner
        .scoreAudio16kSamples(mono16k, signal)
        .then((branch) => {
          mono16k.fill(0);
          if (token !== this.runToken) return;
          this.modelScreening = {
            ...this.modelScreening,
            evaluatedAtIso: new Date().toISOString(),
            audio: branch,
          };
          this.emitUpdate();
        })
        .catch(() => {
          mono16k.fill(0);
        })
        .finally(() => {
          this.audioScreeningInFlight = false;
        });
    }
  }
}
