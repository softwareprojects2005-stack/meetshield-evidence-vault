import { z } from "zod";

import {
  computeFileSha256,
  readBlobAsArrayBuffer,
  validateFileBeforeUse,
  type MediaScanResult,
} from "@/lib/security";
import {
  awaitWithAbort,
  calculateFaceFrameDimensions,
  isAbortError,
  seekVideoFrame,
  throwIfAborted,
  waitForMediaEvent,
} from "@/lib/forensic/shared-frame-sampling";
import { FaceSampler } from "@/lib/forensic/face-sampler";
import { createFaceEvidenceBundle } from "@/lib/forensic/face-evidence-adapter";
import { EvidenceBundleSchema, type EvidenceBundle } from "@/lib/forensic/evidence-schema";
import {
  analyzeAudioChannels,
  createUnavailableAudioFeatureResult,
  type AudioFeatureResult,
} from "@/lib/forensic/audio-features";
import { createAudioEvidenceBundle } from "@/lib/forensic/audio-evidence-adapter";
import {
  createFaceSamplingResult,
  createUnavailableFaceObservation,
  FACE_SAMPLE_COUNT,
} from "@/lib/forensic/face-sampling";
import type { FaceSamplingResult } from "@/lib/forensic/face-observation";
import {
  alignStreamMappings,
  normalizeTimestampTicks,
  rationalInterval,
  rationalTimeBase,
  type StreamTimelineMapping,
} from "@/lib/forensic/source-clock";
import { createSynchronizationEvidenceBundle } from "@/lib/forensic/source-clock-evidence-adapter";
import { acquireRppgObservations } from "@/lib/forensic/rppg-acquisition";
import { createRppgEvidenceBundle } from "@/lib/forensic/rppg-evidence-adapter";
import type { RppgAcquisitionResult } from "@/lib/forensic/rppg-observation";
import { processRppgObservations } from "@/lib/forensic/rppg-processing";
import type { RppgProcessingResult } from "@/lib/forensic/rppg-processing";
import { createRppgProcessingEvidenceBundle } from "@/lib/forensic/rppg-processing-evidence-adapter";
import { addConservativeFusionOutcome } from "@/lib/forensic/evidence-fusion";
import {
  BrowserModelScreeningRunner,
  buildModelScreeningEvidenceRecords,
  createPretrainedModelScreeningProvider,
  downsampleMonoTo16k,
  extractViT384TensorFromSource,
} from "@/lib/forensic/model-screening";

export const FORENSIC_ENGINE_VERSION = "MeetShield Browser Signal Sampler v4.0";
export const QUALITY_RULES_VERSION = "meetshield-quality-gates-v1";
export const MAX_ANALYSIS_DURATION_SEC = 120;
export const MAX_ANALYSIS_WIDTH = 1920;
export const MAX_ANALYSIS_HEIGHT = 1080;
const SAMPLE_WINDOWS = 14;
const VIDEO_SAMPLE_WIDTH = 160;
const VIDEO_SAMPLE_HEIGHT = 90;

export type ForensicTimelineEvent = {
  id: string;
  sampleIndex: number;
  timestampSec: number;
  audioTimestampSec: number | null;
  label: string;
  audioEnergy: number | null;
  frameChange: number | null;
  detail: string;
};

export type ForensicQualityFinding = {
  code: string;
  severity: "INFO" | "WARNING";
  message: string;
};

export type ForensicAnalysisReport = {
  reportId: string;
  analyzedAt: string;
  engineVersion: string;
  processingMode: "ON_DEVICE_BROWSER";
  fileName: string;
  fileSizeBytes: number;
  mimeType: string;
  sha256: string;
  scanResult: MediaScanResult & { sha256: string };
  mediaSpecs: {
    durationSec: number;
    width: number;
    height: number;
    hasAudio: boolean;
    hasVideo: boolean;
    frameRate: null;
  };
  quality: {
    status: "LIMITED" | "BASIC_CHECKS_PASSED";
    rulesVersion: string;
    findings: ForensicQualityFinding[];
    audio: {
      durationSec: number | null;
      clippingSampleFraction: number | null;
      silentWindowFraction: number | null;
    };
    video: {
      brightness: "LOW" | "WITHIN_SCREENING_RANGE" | "HIGH";
      averageSampledMotion: number | null;
      faceCoverage: null;
      frameRate: null;
    };
  };
  interpretation: {
    outcome: "INCONCLUSIVE";
    rulesVersion: string;
    audioVideoSynchronization: { status: "UNAVAILABLE"; reason: string };
    rPPG: { status: "UNAVAILABLE"; reason: string };
    limitations: string[];
  };
  sampling: {
    sampleCount: number;
    videoTimestampBasis: string;
    audioTimestampBasis: string;
    activityCorrelationBasis: string;
  };
  measurements: {
    averageLuminance: number;
    averageFrameEdgeDifference: number;
    sampledAudioDynamicRangeDb: number | null;
    activityCorrelation: number | null;
  };
  timeline: ForensicTimelineEvent[];
};

export type ForensicProgressStage =
  | "INSPECTING_FILE"
  | "CHECKING_MEDIA_LIMITS"
  | "DECODING_MEDIA"
  | "QUALITY_ASSESSMENT"
  | "FACE_QUALITY_ASSESSMENT"
  | "RPPG_ACQUISITION"
  | "RPPG_PROCESSING"
  | "EVIDENCE_MAPPING"
  | "FINALIZING";

const QualityFindingSchema = z.object({
  code: z.string(),
  severity: z.enum(["INFO", "WARNING"]),
  message: z.string(),
});

const ForensicAnalysisReportSchema = z.object({
  reportId: z.string(),
  analyzedAt: z.string(),
  engineVersion: z.string(),
  processingMode: z.literal("ON_DEVICE_BROWSER"),
  fileName: z.string(),
  fileSizeBytes: z.number(),
  mimeType: z.string(),
  sha256: z.string().length(64),
  scanResult: z.object({
    status: z.enum(["CLEAN", "QUARANTINED", "REJECTED"]),
    sha256: z.string().length(64),
    detectedFormat: z.string(),
    mimeType: z.string(),
    sizeBytes: z.number(),
    checkedAt: z.string(),
    scannerEngine: z.string(),
    rejectionReason: z.string().optional(),
  }),
  mediaSpecs: z.object({
    durationSec: z.number(),
    width: z.number(),
    height: z.number(),
    hasAudio: z.boolean(),
    hasVideo: z.boolean(),
    frameRate: z.null().optional(),
  }),
  quality: z
    .object({
      status: z.enum(["LIMITED", "BASIC_CHECKS_PASSED"]),
      rulesVersion: z.string(),
      findings: z.array(QualityFindingSchema),
      audio: z.object({
        durationSec: z.number().nullable(),
        clippingSampleFraction: z.number().nullable(),
        silentWindowFraction: z.number().nullable(),
      }),
      video: z.object({
        brightness: z.enum(["LOW", "WITHIN_SCREENING_RANGE", "HIGH"]),
        averageSampledMotion: z.number().nullable().optional(),
        faceCoverage: z.null(),
        frameRate: z.null(),
      }),
    })
    .optional(),
  interpretation: z
    .object({
      outcome: z.literal("INCONCLUSIVE"),
      rulesVersion: z.string(),
      audioVideoSynchronization: z.object({ status: z.literal("UNAVAILABLE"), reason: z.string() }),
      rPPG: z.object({ status: z.literal("UNAVAILABLE"), reason: z.string() }),
      limitations: z.array(z.string()),
    })
    .optional(),
  sampling: z
    .object({
      sampleCount: z.number(),
      videoTimestampBasis: z.string(),
      audioTimestampBasis: z.string(),
      activityCorrelationBasis: z.string().optional(),
    })
    .optional(),
  measurements: z.object({
    averageLuminance: z.number(),
    averageFrameEdgeDifference: z.number(),
    sampledAudioDynamicRangeDb: z.number().nullable(),
    activityCorrelation: z.number().nullable(),
  }),
  timeline: z.array(
    z.object({
      id: z.string(),
      sampleIndex: z.number().optional(),
      timestampSec: z.number(),
      audioTimestampSec: z.number().nullable().optional(),
      label: z.string(),
      audioEnergy: z.number().nullable(),
      frameChange: z.number().nullable(),
      detail: z.string(),
    }),
  ),
});

const LEGACY_LIMITATIONS = [
  "Legacy exploratory measurements do not establish authenticity, identity, synchronization, or physiological state.",
  "Face landmarks, face coverage, frame rate, AV synchronization, and rPPG were not measured.",
];

export function parseForensicAnalysisReport(value: unknown): ForensicAnalysisReport | null {
  const parsed = ForensicAnalysisReportSchema.safeParse(value);
  if (!parsed.success) return null;

  const { rejectionReason, ...scanResult } = parsed.data.scanResult;
  const legacy = parsed.data.quality === undefined;
  return {
    ...parsed.data,
    scanResult: rejectionReason === undefined ? scanResult : { ...scanResult, rejectionReason },
    mediaSpecs: { ...parsed.data.mediaSpecs, frameRate: null },
    quality: parsed.data.quality
      ? {
          ...parsed.data.quality,
          video: {
            ...parsed.data.quality.video,
            averageSampledMotion: parsed.data.quality.video.averageSampledMotion ?? null,
          },
        }
      : {
          status: "LIMITED",
          rulesVersion: "legacy-unassessed",
          findings: [
            {
              code: "LEGACY_QUALITY_UNASSESSED",
              severity: "WARNING",
              message: "Media quality was not assessed by this report.",
            },
          ],
          audio: { durationSec: null, clippingSampleFraction: null, silentWindowFraction: null },
          video: {
            brightness: "WITHIN_SCREENING_RANGE",
            averageSampledMotion: null,
            faceCoverage: null,
            frameRate: null,
          },
        },
    interpretation: parsed.data.interpretation ?? {
      outcome: "INCONCLUSIVE",
      rulesVersion: "legacy-inconclusive",
      audioVideoSynchronization: {
        status: "UNAVAILABLE",
        reason: "No validated mouth-motion/audio alignment method was run.",
      },
      rPPG: {
        status: "UNAVAILABLE",
        reason: "No face-landmark or validated physiological-signal pipeline was run.",
      },
      limitations: legacy ? LEGACY_LIMITATIONS : [],
    },
    sampling: {
      sampleCount: parsed.data.sampling?.sampleCount ?? parsed.data.timeline.length,
      videoTimestampBasis:
        parsed.data.sampling?.videoTimestampBasis ??
        "Legacy sample timestamps; original sampling metadata unavailable.",
      audioTimestampBasis:
        parsed.data.sampling?.audioTimestampBasis ??
        "Legacy audio bucket timing and container track offsets unverified.",
      activityCorrelationBasis:
        parsed.data.sampling?.activityCorrelationBasis ??
        "Legacy sample-index correlation; source-clock alignment unverified.",
    },
    timeline: parsed.data.timeline.map((event, index) => ({
      ...event,
      sampleIndex: event.sampleIndex ?? index + 1,
      audioTimestampSec: event.audioTimestampSec ?? null,
      frameChange: event.frameChange ?? null,
    })),
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function pearsonCorrelation(a: Array<number | null>, b: Array<number | null>): number | null {
  const pairs = a.flatMap((value, index) => {
    const other = b[index];
    return value !== null && value !== undefined && other !== null && other !== undefined
      ? [[value, other] as const]
      : [];
  });
  if (pairs.length < 3) return null;
  const meanA = pairs.reduce((sum, pair) => sum + pair[0], 0) / pairs.length;
  const meanB = pairs.reduce((sum, pair) => sum + pair[1], 0) / pairs.length;
  let numerator = 0;
  let squareA = 0;
  let squareB = 0;
  for (const [valueA, valueB] of pairs) {
    const deltaA = valueA - meanA;
    const deltaB = valueB - meanB;
    numerator += deltaA * deltaB;
    squareA += deltaA * deltaA;
    squareB += deltaB * deltaB;
  }
  const denominator = Math.sqrt(squareA * squareB);
  return denominator < 1e-6 ? null : clamp(numerator / denominator, -1, 1);
}

type VideoMetrics = {
  durationSec: number;
  width: number;
  height: number;
  luminances: number[];
  edgeDifferences: number[];
  frameChanges: Array<number | null>;
  timestamps: number[];
  faceObservations: Array<import("@/lib/forensic/face-observation").FaceObservation>;
  faceProcessorStatus: "AVAILABLE" | "UNAVAILABLE" | "FAILED" | "CANCELLED";
  rppgAcquisition: RppgAcquisitionResult | null;
  visualScreeningTensor?: Float32Array | null;
};

async function sampleVideoFrames(
  file: File,
  mimeType: string,
  beforeSampling: (metadata: {
    durationSec: number;
    width: number;
    height: number;
  }) => Promise<void>,
  signal?: AbortSignal,
  faceSampler?: FaceSampler,
): Promise<VideoMetrics> {
  if (typeof document === "undefined")
    throw new Error("Video analysis is only available in a browser.");

  const video = document.createElement("video");
  if (typeof video.canPlayType !== "function" || video.canPlayType(mimeType) === "") {
    throw new Error("This browser cannot decode the selected video format.");
  }
  const url = URL.createObjectURL(file);
  let canvas: HTMLCanvasElement | null = null;
  let context: CanvasRenderingContext2D | null = null;
  let faceCanvas: HTMLCanvasElement | null = null;
  let faceContext: CanvasRenderingContext2D | null = null;
  let previousFrame: Uint8ClampedArray | null = null;
  video.muted = true;
  video.playsInline = true;
  video.preload = "metadata";
  try {
    const metadataReady = waitForMediaEvent(
      video,
      "loadedmetadata",
      5000,
      "Timed out while reading media metadata.",
      signal,
    );
    video.src = url;
    await metadataReady;
    throwIfAborted(signal);
    const { duration, videoWidth: width, videoHeight: height } = video;
    if (!Number.isFinite(duration) || duration <= 0 || width <= 0 || height <= 0) {
      throw new Error("The selected file has no valid video duration or frames.");
    }
    if (duration > MAX_ANALYSIS_DURATION_SEC) {
      throw new Error(
        `Video duration exceeds the ${MAX_ANALYSIS_DURATION_SEC}-second analysis limit.`,
      );
    }
    if (width > MAX_ANALYSIS_WIDTH || height > MAX_ANALYSIS_HEIGHT) {
      throw new Error(
        `Video resolution exceeds the ${MAX_ANALYSIS_WIDTH}x${MAX_ANALYSIS_HEIGHT} analysis limit.`,
      );
    }

    await beforeSampling({ durationSec: duration, width, height });
    throwIfAborted(signal);
    canvas = document.createElement("canvas");
    canvas.width = VIDEO_SAMPLE_WIDTH;
    canvas.height = VIDEO_SAMPLE_HEIGHT;
    context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("Canvas context is unavailable for video sampling.");
    if (faceSampler) {
      await faceSampler.initialize();
      throwIfAborted(signal);
    }
    if (faceSampler) {
      const faceDimensions = calculateFaceFrameDimensions(width, height);
      faceCanvas = document.createElement("canvas");
      faceCanvas.width = faceDimensions.width;
      faceCanvas.height = faceDimensions.height;
      faceContext = faceCanvas.getContext("2d", { willReadFrequently: true });
    }

    const luminances: number[] = [];
    const edgeDifferences: number[] = [];
    const frameChanges: Array<number | null> = [];
    const timestamps: number[] = [];
    const faceObservations: VideoMetrics["faceObservations"] = [];
    const seenActualTimes = new Set<number>();
    let visualScreeningTensor: Float32Array | null = null;
    const screeningSampleTargetIndex = Math.floor(FACE_SAMPLE_COUNT / 2);

    for (let index = 0; index < FACE_SAMPLE_COUNT; index++) {
      throwIfAborted(signal);
      const targetTime = Math.min(duration - 0.05, (duration * (index + 0.5)) / FACE_SAMPLE_COUNT);
      const actualTimestampSec = await seekVideoFrame(video, targetTime, signal);

      context.drawImage(video, 0, 0, VIDEO_SAMPLE_WIDTH, VIDEO_SAMPLE_HEIGHT);
      const data = context.getImageData(0, 0, VIDEO_SAMPLE_WIDTH, VIDEO_SAMPLE_HEIGHT).data;
      let luminanceSum = 0;
      let edgeSum = 0;
      let frameDifferenceSum = 0;
      let frameDifferenceCount = 0;

      for (let y = 0; y < VIDEO_SAMPLE_HEIGHT; y++) {
        for (let x = 0; x < VIDEO_SAMPLE_WIDTH; x++) {
          const offset = (y * VIDEO_SAMPLE_WIDTH + x) * 4;
          const red = data[offset] ?? 0;
          const green = data[offset + 1] ?? 0;
          const blue = data[offset + 2] ?? 0;
          const luminance = 0.299 * red + 0.587 * green + 0.114 * blue;
          luminanceSum += luminance;
          if (x > 0) {
            const left = offset - 4;
            const leftLuminance =
              0.299 * (data[left] ?? 0) +
              0.587 * (data[left + 1] ?? 0) +
              0.114 * (data[left + 2] ?? 0);
            edgeSum += Math.abs(luminance - leftLuminance);
          }
          if (previousFrame) {
            const previousLuminance =
              0.299 * (previousFrame[offset] ?? 0) +
              0.587 * (previousFrame[offset + 1] ?? 0) +
              0.114 * (previousFrame[offset + 2] ?? 0);
            frameDifferenceSum += Math.abs(luminance - previousLuminance);
            frameDifferenceCount++;
          }
        }
      }

      const pixelCount = VIDEO_SAMPLE_WIDTH * VIDEO_SAMPLE_HEIGHT;
      luminances.push(luminanceSum / pixelCount);
      edgeDifferences.push(edgeSum / pixelCount);
      frameChanges.push(
        previousFrame && frameDifferenceCount > 0
          ? clamp(frameDifferenceSum / frameDifferenceCount / 255, 0, 1)
          : null,
      );
      timestamps.push(Number(targetTime.toFixed(3)));
      if (
        (index === screeningSampleTargetIndex || visualScreeningTensor === null) &&
        typeof Worker !== "undefined"
      ) {
        try {
          visualScreeningTensor = extractViT384TensorFromSource(video, width, height);
        } catch {
          // Visual ONNX preprocessing remains optional if canvas extraction is unsupported.
        }
      }

      if (faceSampler && faceCanvas && faceContext) {
        faceContext.drawImage(video, 0, 0, faceCanvas.width, faceCanvas.height);
        const duplicate =
          !Number.isFinite(actualTimestampSec) ||
          actualTimestampSec < 0 ||
          actualTimestampSec > duration ||
          seenActualTimes.has(actualTimestampSec);
        if (duplicate) {
          faceObservations.push(
            createUnavailableFaceObservation({
              captureSequence: index,
              requestedTimestampSec: targetTime,
              frameWidth: faceCanvas.width,
              frameHeight: faceCanvas.height,
              status: "INVALID_TIMESTAMP",
              failureReason: "The post-seek timestamp was invalid or duplicated.",
              processorStatus:
                faceSampler.getStatus() === "FAILED"
                  ? "FAILED"
                  : faceSampler.getStatus() === "CANCELLED"
                    ? "CANCELLED"
                    : "UNAVAILABLE",
            }),
          );
        } else {
          seenActualTimes.add(actualTimestampSec);
          if (faceSampler.getStatus() !== "AVAILABLE") {
            faceObservations.push(
              createUnavailableFaceObservation({
                captureSequence: index,
                requestedTimestampSec: targetTime,
                frameWidth: faceCanvas.width,
                frameHeight: faceCanvas.height,
                status:
                  faceSampler.getStatus() === "FAILED"
                    ? "PROCESSING_UNAVAILABLE"
                    : "LANDMARKS_UNAVAILABLE",
                failureReason:
                  faceSampler.getFailureReason() ?? "Face landmark processing was unavailable.",
                processorStatus:
                  faceSampler.getStatus() === "FAILED"
                    ? "FAILED"
                    : faceSampler.getStatus() === "CANCELLED"
                      ? "CANCELLED"
                      : "UNAVAILABLE",
              }),
            );
          } else if (typeof createImageBitmap !== "undefined") {
            let bitmap: ImageBitmap | null = null;
            try {
              bitmap = await createImageBitmap(faceCanvas);
              const observation = await faceSampler.processFrame({
                bitmap,
                captureSequence: index,
                requestedTimestampSec: targetTime,
                actualTimestampSec,
                frameWidth: faceCanvas.width,
                frameHeight: faceCanvas.height,
              });
              faceObservations.push(observation);
            } catch (error) {
              throwIfAborted(signal);
              if (isAbortError(error)) throw error;
              faceObservations.push(
                createUnavailableFaceObservation({
                  captureSequence: index,
                  requestedTimestampSec: targetTime,
                  frameWidth: faceCanvas.width,
                  frameHeight: faceCanvas.height,
                  status: "SAMPLING_FAILED",
                  failureReason:
                    error instanceof Error ? error.message : "Face frame processing failed.",
                  processorStatus: "FAILED",
                }),
              );
            } finally {
              bitmap?.close();
            }
          }
        }
      }
      previousFrame?.fill(0);
      previousFrame = new Uint8ClampedArray(data);
    }

    const rppgAcquisition = faceSampler
      ? await acquireRppgObservations({
          video,
          durationSec: duration,
          frameWidth: faceCanvas?.width ?? width,
          frameHeight: faceCanvas?.height ?? height,
          faceSampler,
          signal,
        })
      : null;

    return {
      durationSec: duration,
      width,
      height,
      luminances,
      edgeDifferences,
      frameChanges,
      timestamps,
      faceObservations,
      faceProcessorStatus: faceSampler?.getStatus() ?? "UNAVAILABLE",
      rppgAcquisition,
      visualScreeningTensor,
    };
  } catch (error) {
    if (isAbortError(error)) throw error;
    throw new Error(
      error instanceof Error
        ? `Unable to decode or sample the media video stream: ${error.message}`
        : "Unable to decode or sample the media video stream.",
    );
  } finally {
    previousFrame?.fill(0);
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
    if (faceCanvas) {
      faceCanvas.width = 0;
      faceCanvas.height = 0;
    }
    faceSampler?.close();
    try {
      video.pause();
      video.removeAttribute("src");
      video.load();
    } catch {
      // Ignore media element reset errors while tearing down temporary video state.
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

type AudioMetrics = {
  available: boolean;
  unavailableReason: string | null;
  durationSec: number | null;
  sampledRmsRangeDb: number | null;
  energySeries: Array<number | null>;
  timestamps: Array<number | null>;
  clippingSampleFraction: number | null;
  silentWindowFraction: number | null;
  featureResult: AudioFeatureResult;
  audioSamples16k?: Float32Array | null;
};

function unavailableAudio(
  reason: string,
  status: "UNSUPPORTED" | "NO_AUDIO_STREAM" | "DECODE_FAILED" | "PROCESSING_FAILED",
): AudioMetrics {
  return {
    available: false,
    unavailableReason: reason,
    durationSec: null,
    sampledRmsRangeDb: null,
    energySeries: Array.from({ length: SAMPLE_WINDOWS }, () => null),
    timestamps: Array.from({ length: SAMPLE_WINDOWS }, () => null),
    clippingSampleFraction: null,
    silentWindowFraction: null,
    featureResult: createUnavailableAudioFeatureResult(status, reason),
  };
}

async function decodeAudioMetrics(file: File, signal?: AbortSignal): Promise<AudioMetrics> {
  if (typeof window === "undefined")
    return unavailableAudio("Audio decoding is only available in a browser.", "UNSUPPORTED");
  const AudioContextConstructor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioContextConstructor)
    return unavailableAudio("This browser does not support Web Audio decoding.", "UNSUPPORTED");

  let context: AudioContext | null = null;
  let audioBuffer: AudioBuffer | null = null;
  let sourceBuffer: ArrayBuffer | null = null;
  let channels: Float32Array[] = [];
  try {
    throwIfAborted(signal);
    context = new AudioContextConstructor();
    sourceBuffer = await readBlobAsArrayBuffer(file, signal);
    throwIfAborted(signal);
    audioBuffer = await awaitWithAbort(context.decodeAudioData(sourceBuffer), signal);
    throwIfAborted(signal);
    const durationSec = audioBuffer.duration;
    if (
      !Number.isFinite(durationSec) ||
      durationSec <= 0 ||
      durationSec > MAX_ANALYSIS_DURATION_SEC
    ) {
      const reason = "Decoded audio duration is invalid or exceeds the analysis limit.";
      return {
        ...unavailableAudio(reason, "PROCESSING_FAILED"),
        featureResult: createUnavailableAudioFeatureResult("UNSUPPORTED", reason, {
          sourceSampleRateHz: audioBuffer.sampleRate,
          channelCount: audioBuffer.numberOfChannels,
          sourceDurationSec: durationSec,
        }),
      };
    }
    const sampleRate = audioBuffer.sampleRate;
    if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
      const reason = "Decoded audio sample rate metadata is invalid.";
      return {
        ...unavailableAudio(reason, "PROCESSING_FAILED"),
        featureResult: createUnavailableAudioFeatureResult("PROCESSING_FAILED", reason, {
          channelCount: audioBuffer.numberOfChannels,
        }),
      };
    }
    if (!Number.isSafeInteger(audioBuffer.numberOfChannels) || audioBuffer.numberOfChannels < 0) {
      const reason = "Decoded audio channel-count metadata is invalid.";
      return {
        ...unavailableAudio(reason, "PROCESSING_FAILED"),
        featureResult: createUnavailableAudioFeatureResult("PROCESSING_FAILED", reason, {
          sourceSampleRateHz: sampleRate,
        }),
      };
    }
    channels = Array.from(
      { length: audioBuffer.numberOfChannels },
      (_, index) => audioBuffer?.getChannelData(index) ?? new Float32Array(),
    );
    if (channels.length === 0) {
      return unavailableAudio("The decoded media contains no audio channels.", "NO_AUDIO_STREAM");
    }
    if (channels[0]?.length === 0) {
      return {
        ...unavailableAudio("The decoded audio stream contains no samples.", "PROCESSING_FAILED"),
        featureResult: await analyzeAudioChannels(channels, audioBuffer.sampleRate, signal),
      };
    }

    const sourceSampleCount = channels[0]?.length ?? 0;
    if (
      !Number.isSafeInteger(sourceSampleCount) ||
      channels.some((channel) => channel.length !== sourceSampleCount) ||
      Math.abs(durationSec - sourceSampleCount / sampleRate) > 1 / sampleRate
    ) {
      const reason =
        "Decoded audio duration, sample-rate, or channel-length metadata is inconsistent.";
      return {
        ...unavailableAudio(reason, "PROCESSING_FAILED"),
        featureResult: createUnavailableAudioFeatureResult("PROCESSING_FAILED", reason, {
          sourceSampleRateHz: sampleRate,
          channelCount: channels.length,
          sourceDurationSec: durationSec,
        }),
      };
    }
    const decodedBufferDurationSec = sourceSampleCount / sampleRate;
    const energies: Array<number | null> = [];
    const timestamps: Array<number | null> = [];
    let clippingSamples = 0;
    let sampledCount = 0;
    let minRms = Infinity;
    let maxRms = 0;
    let silentWindows = 0;
    let measuredWindows = 0;

    for (let windowIndex = 0; windowIndex < SAMPLE_WINDOWS; windowIndex++) {
      throwIfAborted(signal);
      const start = Math.floor(
        (decodedBufferDurationSec * windowIndex * sampleRate) / SAMPLE_WINDOWS,
      );
      const end = Math.min(
        sourceSampleCount,
        Math.floor((decodedBufferDurationSec * (windowIndex + 1) * sampleRate) / SAMPLE_WINDOWS),
      );
      let squareSum = 0;
      let count = 0;
      let hasInvalidSample = false;
      for (const channel of channels) {
        for (let sampleIndex = start; sampleIndex < end; sampleIndex += 4) {
          const sample = channel[sampleIndex];
          if (sample === undefined || !Number.isFinite(sample)) {
            hasInvalidSample = true;
            continue;
          }
          squareSum += sample * sample;
          if (Math.abs(sample) >= 0.999) clippingSamples++;
          count++;
        }
      }
      if (count === 0) {
        energies.push(null);
        timestamps.push(null);
        continue;
      }
      if (hasInvalidSample) {
        energies.push(null);
        timestamps.push(Number(((start + end) / 2 / sampleRate).toFixed(3)));
        continue;
      }
      const rms = Math.sqrt(squareSum / count);
      energies.push(rms);
      timestamps.push(Number(((start + end) / 2 / sampleRate).toFixed(3)));
      sampledCount += count;
      measuredWindows++;
      if (rms < 0.001) silentWindows++;
      minRms = Math.min(minRms, rms);
      maxRms = Math.max(maxRms, rms);
    }

    const normalized = energies.map((value) =>
      value === null ? null : maxRms > 0 ? clamp(value / maxRms, 0, 1) : 0,
    );
    let featureResult: AudioFeatureResult;
    try {
      featureResult = await analyzeAudioChannels(channels, sampleRate, signal);
    } catch (error) {
      if (isAbortError(error)) throw error;
      featureResult = createUnavailableAudioFeatureResult(
        "PROCESSING_FAILED",
        error instanceof Error
          ? `Audio feature extraction failed: ${error.message}`
          : "Audio feature extraction failed unexpectedly.",
        {
          sourceSampleRateHz: sampleRate,
          channelCount: channels.length,
          sourceDurationSec: durationSec,
        },
      );
    }
    const sampledRmsRangeDb =
      maxRms === 0 ? 0 : clamp(20 * Math.log10(maxRms / Math.max(1e-4, minRms)), 0, 80);
    const audioSamples16k =
      typeof Worker !== "undefined" && featureResult.status === "AVAILABLE"
        ? downsampleMonoTo16k(channels, sampleRate)
        : null;
    return {
      available: true,
      unavailableReason: null,
      durationSec: decodedBufferDurationSec,
      sampledRmsRangeDb: measuredWindows === 0 ? null : Number(sampledRmsRangeDb.toFixed(1)),
      energySeries: normalized,
      timestamps,
      clippingSampleFraction: sampledCount > 0 ? clippingSamples / sampledCount : 0,
      silentWindowFraction: measuredWindows > 0 ? silentWindows / measuredWindows : null,
      featureResult,
      audioSamples16k,
    };
  } catch (error) {
    if (isAbortError(error)) throw error;
    const reason =
      error instanceof Error
        ? `Audio stream could not be decoded: ${error.message}`
        : "Audio stream could not be decoded.";
    return unavailableAudio(reason, "DECODE_FAILED");
  } finally {
    if (
      audioBuffer &&
      Number.isSafeInteger(audioBuffer.numberOfChannels) &&
      audioBuffer.numberOfChannels >= 0
    ) {
      for (let channelIndex = 0; channelIndex < audioBuffer.numberOfChannels; channelIndex++) {
        audioBuffer.getChannelData(channelIndex).fill(0);
      }
    }
    channels = [];
    audioBuffer = null;
    if (sourceBuffer && sourceBuffer.byteLength > 0) new Uint8Array(sourceBuffer).fill(0);
    sourceBuffer = null;
    if (context && context.state !== "closed") {
      await context.close().catch(() => undefined);
    }
    context = null;
  }
}

function average(values: number[]): number {
  return values.reduce((total, value) => total + value, 0) / Math.max(1, values.length);
}

function averageAvailable(values: Array<number | null>): number | null {
  const measured = values.filter((value): value is number => value !== null);
  return measured.length === 0 ? null : average(measured);
}

export function assessForensicQuality(input: {
  durationSec: number;
  width: number;
  height: number;
  averageLuminance: number;
  averageSampledMotion: number | null;
  hasAudio: boolean;
  audioDurationSec: number | null;
  clippingSampleFraction: number | null;
  silentWindowFraction: number | null;
  audioUnavailableReason?: string | null;
}): ForensicAnalysisReport["quality"] {
  const findings: ForensicQualityFinding[] = [];
  const brightness =
    input.averageLuminance < 16
      ? "LOW"
      : input.averageLuminance > 239
        ? "HIGH"
        : "WITHIN_SCREENING_RANGE";

  if (input.width < 320 || input.height < 240) {
    findings.push({
      code: "LOW_VIDEO_RESOLUTION",
      severity: "WARNING",
      message: "Video resolution is below 320x240; visual measurements may be limited.",
    });
  }
  if (input.durationSec < 5) {
    findings.push({
      code: "SHORT_VIDEO_DURATION",
      severity: "WARNING",
      message:
        "Video is shorter than five seconds; temporal sampling is insufficient for robust interpretation.",
    });
  }
  if (input.audioDurationSec !== null && input.audioDurationSec < 5) {
    findings.push({
      code: "SHORT_AUDIO_DURATION",
      severity: "WARNING",
      message: "Decoded audio is shorter than five seconds; audio-window measurements are limited.",
    });
  }
  if (brightness !== "WITHIN_SCREENING_RANGE") {
    findings.push({
      code: brightness === "LOW" ? "LOW_BRIGHTNESS" : "HIGH_BRIGHTNESS",
      severity: "WARNING",
      message: `Mean sampled brightness is ${brightness.toLowerCase()}; this may limit visible detail and does not indicate manipulation.`,
    });
  }
  if (!input.hasAudio) {
    findings.push({
      code: "AUDIO_UNAVAILABLE",
      severity: "WARNING",
      message: input.audioUnavailableReason ?? "No audio measurements were available.",
    });
  } else {
    if ((input.clippingSampleFraction ?? 0) > 0.01) {
      findings.push({
        code: "AUDIO_CLIPPING",
        severity: "WARNING",
        message: "More than 1% of sampled audio values reached the clipping threshold.",
      });
    }
    if ((input.silentWindowFraction ?? 0) > 0.8) {
      findings.push({
        code: "AUDIO_MOSTLY_SILENT",
        severity: "WARNING",
        message:
          "More than 80% of sampled audio windows were below the silence screening threshold.",
      });
    }
  }
  if (findings.length === 0) {
    findings.push({
      code: "BASIC_TECHNICAL_CHECKS_PASSED",
      severity: "INFO",
      message:
        "Basic technical screening thresholds passed; this is not forensic validation or evidence of authenticity.",
    });
  }

  return {
    status: findings.some((finding) => finding.severity === "WARNING")
      ? "LIMITED"
      : "BASIC_CHECKS_PASSED",
    rulesVersion: QUALITY_RULES_VERSION,
    findings,
    audio: {
      durationSec: input.audioDurationSec,
      clippingSampleFraction: input.clippingSampleFraction,
      silentWindowFraction: input.silentWindowFraction,
    },
    video: {
      brightness,
      averageSampledMotion: input.averageSampledMotion,
      faceCoverage: null,
      frameRate: null,
    },
  };
}

export function mapForensicTimeline(
  timestamps: number[],
  audioTimestamps: Array<number | null>,
  audioEnergySeries: Array<number | null>,
  frameChanges: Array<number | null>,
): ForensicTimelineEvent[] {
  return timestamps.map((timestampSec, index) => {
    const audioEnergyValue = audioEnergySeries[index];
    const frameChangeValue = frameChanges[index];
    const audioEnergy = audioEnergyValue == null ? null : Math.round(audioEnergyValue * 100);
    const frameChange = frameChangeValue == null ? null : Math.round(frameChangeValue * 100);
    const observations = [
      audioEnergy === null
        ? "audio measurement unavailable"
        : `normalized audio energy ${audioEnergy}/100`,
      frameChange === null
        ? "frame-to-frame comparison unavailable"
        : `sampled frame pixel difference ${frameChange}/100`,
    ];
    return {
      id: `sample-${index + 1}`,
      sampleIndex: index + 1,
      timestampSec,
      audioTimestampSec: audioTimestamps[index] ?? null,
      label: "Exploratory media sample",
      audioEnergy,
      frameChange,
      detail: `${observations.join("; ")}. These are exploratory technical measurements, not validated forensic findings or synchronization evidence.`,
    };
  });
}

export async function runBrowserForensicAnalysis(
  file: File,
  onProgress?: (stage: ForensicProgressStage, percent: number) => void,
  signal?: AbortSignal,
  onFaceSampling?: (result: FaceSamplingResult) => void,
  onFaceEvidenceBundle?: (bundle: EvidenceBundle) => void,
  onEvidenceBundle?: (bundle: EvidenceBundle) => void,
  onRppgAcquisition?: (result: RppgAcquisitionResult) => void,
  onRppgProcessing?: (result: RppgProcessingResult) => void,
): Promise<ForensicAnalysisReport> {
  throwIfAborted(signal);
  onProgress?.("INSPECTING_FILE", 5);
  throwIfAborted(signal);
  const inspection = await validateFileBeforeUse(file, "media", signal);
  if (inspection.status !== "CLEAN") {
    throw new Error(
      inspection.rejectionReason || "Media file failed structural signature inspection.",
    );
  }

  onProgress?.("CHECKING_MEDIA_LIMITS", 12);
  throwIfAborted(signal);
  let sha256 = "";
  const collectFaceEvidence = Boolean(onFaceSampling || onFaceEvidenceBundle || onRppgAcquisition);
  const videoMetrics = await sampleVideoFrames(
    file,
    inspection.mimeType,
    async () => {
      throwIfAborted(signal);
      sha256 = await computeFileSha256(file, signal);
    },
    signal,
    collectFaceEvidence ? new FaceSampler(signal) : undefined,
  );
  throwIfAborted(signal);
  if (!sha256) throw new Error("Media integrity could not be verified.");
  const scanResult: MediaScanResult & { sha256: string } = { ...inspection, sha256 };

  onProgress?.("DECODING_MEDIA", 62);
  throwIfAborted(signal);
  const audioMetrics = await decodeAudioMetrics(file, signal);
  throwIfAborted(signal);
  const hasAudio = audioMetrics.available;
  let faceEvidenceBundle: EvidenceBundle | null = null;

  onProgress?.("QUALITY_ASSESSMENT", 78);
  throwIfAborted(signal);
  const quality = assessForensicQuality({
    durationSec: videoMetrics.durationSec,
    width: videoMetrics.width,
    height: videoMetrics.height,
    averageLuminance: average(videoMetrics.luminances),
    averageSampledMotion: averageAvailable(videoMetrics.frameChanges),
    hasAudio,
    audioDurationSec: audioMetrics.durationSec,
    clippingSampleFraction: audioMetrics.clippingSampleFraction,
    silentWindowFraction: audioMetrics.silentWindowFraction,
    audioUnavailableReason: audioMetrics.unavailableReason,
  });
  const activityCorrelation = pearsonCorrelation(
    audioMetrics.energySeries,
    videoMetrics.frameChanges,
  );
  if (collectFaceEvidence) {
    onProgress?.("FACE_QUALITY_ASSESSMENT", 84);
    throwIfAborted(signal);
    const faceSamplingResult = createFaceSamplingResult(
      videoMetrics.faceObservations,
      videoMetrics.faceProcessorStatus,
    );
    onFaceSampling?.(faceSamplingResult);
    throwIfAborted(signal);
    faceEvidenceBundle = createFaceEvidenceBundle(faceSamplingResult);
    throwIfAborted(signal);
    onFaceEvidenceBundle?.(faceEvidenceBundle);
    throwIfAborted(signal);
  }

  if (videoMetrics.rppgAcquisition) {
    onProgress?.("RPPG_ACQUISITION", 88);
    throwIfAborted(signal);
    onRppgAcquisition?.(videoMetrics.rppgAcquisition);
  } else if (onRppgAcquisition) {
    onProgress?.("RPPG_ACQUISITION", 88);
  }

  let rppgProcessingResult: RppgProcessingResult | null = null;
  if (onRppgProcessing) {
    onProgress?.("RPPG_PROCESSING", 89);
    throwIfAborted(signal);
    rppgProcessingResult = processRppgObservations({
      observations: videoMetrics.rppgAcquisition?.observations ?? [],
      processorStatus: videoMetrics.rppgAcquisition?.processorStatus ?? "UNAVAILABLE",
      ...(videoMetrics.rppgAcquisition
        ? { spatialStability: videoMetrics.rppgAcquisition.spatialStability }
        : {}),
      cancelled: signal?.aborted,
    });
    onRppgProcessing(rppgProcessingResult);
  }

  if (onEvidenceBundle) {
    throwIfAborted(signal);
    const audioEvidenceBundle = createAudioEvidenceBundle(audioMetrics.featureResult);
    const audioTimestamps = audioMetrics.timestamps.filter(
      (timestamp): timestamp is number =>
        timestamp !== null && Number.isFinite(timestamp) && timestamp >= 0,
    );
    const videoTimestamps = videoMetrics.timestamps.filter(
      (timestamp): timestamp is number => Number.isFinite(timestamp) && timestamp >= 0,
    );
    const millisecondTimeBase = rationalTimeBase(1, 1000);
    const audioCoverage =
      audioTimestamps.length > 0
        ? rationalInterval(
            normalizeTimestampTicks(
              Math.round(Math.min(...audioTimestamps) * 1000),
              millisecondTimeBase,
            ),
            normalizeTimestampTicks(
              Math.round(Math.max(...audioTimestamps) * 1000),
              millisecondTimeBase,
            ),
          )
        : null;
    const videoCoverage =
      videoTimestamps.length > 0
        ? rationalInterval(
            normalizeTimestampTicks(
              Math.round(Math.min(...videoTimestamps) * 1000),
              millisecondTimeBase,
            ),
            normalizeTimestampTicks(
              Math.round(Math.max(...videoTimestamps) * 1000),
              millisecondTimeBase,
            ),
          )
        : null;
    const audioMapping: StreamTimelineMapping = {
      analysisRunId: sha256,
      sourceMediaSha256: sha256,
      stream: "AUDIO",
      timelineId: "audio-decoded-buffer-relative",
      origin: "UNSPECIFIED",
      mappingStatus: hasAudio && audioCoverage ? "UNKNOWN" : "INVALID",
      mappingMethod: "Web Audio decodeAudioData() relative sample clock",
      mappingVersion: "meetshield-audio-clock-v1",
      timeBase: millisecondTimeBase,
      coverage: audioCoverage,
      gaps: [],
      discontinuities: [],
      uncertainty: null,
      coverageComplete: false,
      verifiedCommonOriginId: null,
      decoderProvenance: "Web Audio BaseAudioContext.decodeAudioData",
      container: null,
      codec: null,
      codecBoundaryTreatment: "UNVERIFIED",
      primingSamples: null,
      preSkipSamples: null,
      finalDiscardSamples: null,
      editListVerified: false,
      gapHandlingVerified: false,
    };
    const videoMapping: StreamTimelineMapping = {
      analysisRunId: sha256,
      sourceMediaSha256: sha256,
      stream: "VIDEO",
      timelineId: "video-html-media-timeline",
      origin: "HTML_MEDIA_TIMELINE",
      mappingStatus: videoCoverage ? "INCOMPLETE" : "INVALID",
      mappingMethod: "HTMLMediaElement target seek and post-seek currentTime",
      mappingVersion: "meetshield-video-clock-v1",
      timeBase: millisecondTimeBase,
      coverage: videoCoverage,
      gaps: [],
      discontinuities: [],
      uncertainty: null,
      coverageComplete: false,
      verifiedCommonOriginId: null,
      decoderProvenance: "HTMLMediaElement + HTMLVideoElement seek",
      container: null,
      codec: null,
      codecBoundaryTreatment: "UNVERIFIED",
      primingSamples: null,
      preSkipSamples: null,
      finalDiscardSamples: null,
      editListVerified: false,
      gapHandlingVerified: false,
    };
    const synchronizationAlignment = alignStreamMappings({
      analysisRunId: sha256,
      sourceMediaSha256: sha256,
      audio: audioMapping,
      video: videoMapping,
      ...(signal?.aborted ? { cancelled: true } : {}),
    });
    const synchronizationBundle = createSynchronizationEvidenceBundle(synchronizationAlignment);
    const rppgBundle = videoMetrics.rppgAcquisition
      ? createRppgEvidenceBundle(videoMetrics.rppgAcquisition)
      : null;
    const rppgProcessingBundle =
      onRppgProcessing && videoMetrics.rppgAcquisition && rppgProcessingResult
        ? createRppgProcessingEvidenceBundle(rppgProcessingResult)
        : null;
    let modelScreeningSnapshot = createPretrainedModelScreeningProvider().inspectAvailability();
    if (
      typeof Worker !== "undefined" &&
      (videoMetrics.visualScreeningTensor ||
        (hasAudio && audioMetrics.audioSamples16k && audioMetrics.audioSamples16k.length > 0))
    ) {
      const screeningRunner = new BrowserModelScreeningRunner();
      try {
        if (videoMetrics.visualScreeningTensor) {
          await screeningRunner.scoreVisualTensor(videoMetrics.visualScreeningTensor, signal);
        }
        throwIfAborted(signal);
        if (hasAudio && audioMetrics.audioSamples16k && audioMetrics.audioSamples16k.length > 0) {
          await screeningRunner.scoreAudio16kSamples(audioMetrics.audioSamples16k, signal);
        }
        modelScreeningSnapshot = screeningRunner.getSnapshot();
      } catch (error) {
        if (isAbortError(error)) throw error;
      } finally {
        screeningRunner.close();
        videoMetrics.visualScreeningTensor?.fill(0);
        audioMetrics.audioSamples16k?.fill(0);
      }
    }
    const modelScreeningRecords = buildModelScreeningEvidenceRecords(
      modelScreeningSnapshot,
      videoMetrics.durationSec,
    );
    const combinedEvidenceBundle = EvidenceBundleSchema.parse({
      schemaVersion: audioEvidenceBundle.schemaVersion,
      evidence: [
        ...(faceEvidenceBundle?.evidence ?? []),
        ...audioEvidenceBundle.evidence,
        ...synchronizationBundle.evidence,
        ...(rppgBundle?.evidence ?? []),
        ...(rppgProcessingBundle?.evidence ?? []),
        ...modelScreeningRecords,
      ],
      ruleTraces: [
        ...(faceEvidenceBundle?.ruleTraces ?? []),
        ...audioEvidenceBundle.ruleTraces,
        ...synchronizationBundle.ruleTraces,
        ...(rppgBundle?.ruleTraces ?? []),
        ...(rppgProcessingBundle?.ruleTraces ?? []),
      ],
    });
    onEvidenceBundle(addConservativeFusionOutcome(combinedEvidenceBundle));
    throwIfAborted(signal);
  }

  onProgress?.("EVIDENCE_MAPPING", 90);
  throwIfAborted(signal);
  const timeline = mapForensicTimeline(
    videoMetrics.timestamps,
    audioMetrics.timestamps,
    audioMetrics.energySeries,
    videoMetrics.frameChanges,
  );

  onProgress?.("FINALIZING", 100);
  throwIfAborted(signal);
  const findings = quality.findings;
  const limitations = [
    "This browser-only sampler is not scientifically validated and does not determine authenticity, identity, or fraud.",
    "Activity correlation pairs equal normalized window indices, not aligned timestamps; it is not an AV synchronization measurement, and decoded track offsets may not be preserved.",
    "Face geometry, visibility/coverage, and experimental optical-frequency processing may be reported in separate versioned evidence branches; they do not establish identity, authenticity, or physiological state. Native frame rate, mouth-motion alignment, and verified audio/video source-clock mapping remain unavailable.",
    "Structural file checks and SHA-256 integrity verification are not malware scanning or chain-of-custody controls.",
  ];

  return {
    reportId: `FR-${scanResult.sha256.slice(0, 8).toUpperCase()}`,
    analyzedAt: new Date().toISOString(),
    engineVersion: FORENSIC_ENGINE_VERSION,
    processingMode: "ON_DEVICE_BROWSER",
    fileName: file.name,
    fileSizeBytes: file.size,
    mimeType: file.type || "video/unknown",
    sha256: scanResult.sha256,
    scanResult,
    mediaSpecs: {
      durationSec: Number(videoMetrics.durationSec.toFixed(3)),
      width: videoMetrics.width,
      height: videoMetrics.height,
      hasAudio,
      hasVideo: true,
      frameRate: null,
    },
    quality: { ...quality, findings },
    interpretation: {
      outcome: "INCONCLUSIVE",
      rulesVersion: QUALITY_RULES_VERSION,
      audioVideoSynchronization: {
        status: "UNAVAILABLE",
        reason:
          "No validated mouth-motion/audio alignment method or trustworthy decoded track-offset mapping is available.",
      },
      rPPG: {
        status: "UNAVAILABLE",
        reason:
          "No validated physiological rPPG estimate is available; experimental optical-frequency evidence may be reported separately.",
      },
      limitations,
    },
    sampling: {
      sampleCount: SAMPLE_WINDOWS,
      videoTimestampBasis:
        "HTMLVideoElement media timeline; sample timestamps are target seek positions in seconds.",
      audioTimestampBasis:
        "Audio times are relative to the first decoded AudioBuffer sample; mapping to original media timestamps and container track offsets is unavailable and is not AV-sync evidence.",
      activityCorrelationBasis:
        "Pearson correlation across equal normalized window indices only; timestamps and track offsets are not aligned.",
    },
    measurements: {
      averageLuminance: Number(average(videoMetrics.luminances).toFixed(1)),
      averageFrameEdgeDifference: Number(average(videoMetrics.edgeDifferences).toFixed(2)),
      sampledAudioDynamicRangeDb: audioMetrics.sampledRmsRangeDb,
      activityCorrelation:
        activityCorrelation === null ? null : Number(activityCorrelation.toFixed(2)),
    },
    timeline,
  };
}
