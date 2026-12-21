import { throwIfAborted } from "@/lib/forensic/shared-frame-sampling";

export const AUDIO_FEATURE_ENGINE_VERSION = "meetshield-audio-features-v1";
export const AUDIO_FEATURE_METHOD_VERSION = "meetshield-audio-log-energy-v1";
export const AUDIO_PREPROCESSING_VERSION = "meetshield-audio-mono-resample-v1";
export const AUDIO_TARGET_SAMPLE_RATE_HZ = 16_000;
export const AUDIO_FRAME_DURATION_MS = 25;
export const AUDIO_FRAME_HOP_MS = 10;
export const AUDIO_LOG_ENERGY_FLOOR_DBFS = -120;
export const AUDIO_MAX_DURATION_SEC = 120;
export const AUDIO_MAX_CHANNELS = 8;
export const AUDIO_MAX_SOURCE_SAMPLE_RATE_HZ = 192_000;
export const AUDIO_MAX_DECODED_CHANNEL_SAMPLES = 50_000_000;

const FRAME_LENGTH = (AUDIO_TARGET_SAMPLE_RATE_HZ * AUDIO_FRAME_DURATION_MS) / 1000;
const FRAME_HOP = (AUDIO_TARGET_SAMPLE_RATE_HZ * AUDIO_FRAME_HOP_MS) / 1000;
const RESAMPLE_YIELD_INTERVAL = 8192;
const FEATURE_YIELD_INTERVAL = 256;

export type AudioProcessingStatus =
  | "AVAILABLE"
  | "INSUFFICIENT_QUALITY"
  | "UNAVAILABLE"
  | "NO_AUDIO_STREAM"
  | "UNSUPPORTED"
  | "DECODE_FAILED"
  | "PROCESSING_FAILED"
  | "CANCELLED";

export type AudioFrameFeature = {
  frameIndex: number;
  startSec: number | null;
  endSec: number | null;
  logEnergyDbfs: number | null;
  rmsAmplitude: number | null;
  peakAmplitude: number | null;
  clippedSampleFraction: number | null;
  invalidSampleCount: number;
  status: "AVAILABLE" | "INSUFFICIENT_QUALITY";
};

export type AudioFeatureResult = {
  status: AudioProcessingStatus;
  reason: string | null;
  sourceSampleRateHz: number | null;
  targetSampleRateHz: number | null;
  channelCount: number | null;
  sourceDurationSec: number | null;
  sampleCount: number;
  validSampleCount: number;
  invalidSampleCount: number;
  frameCount: number;
  validFrameCount: number;
  frameCoverageFraction: number | null;
  rmsAmplitude: number | null;
  peakAmplitude: number | null;
  clippedSampleFraction: number | null;
  frames: AudioFrameFeature[];
};

export function createUnavailableAudioFeatureResult(
  status: Exclude<AudioProcessingStatus, "AVAILABLE">,
  reason: string,
  metadata: Partial<
    Pick<
      AudioFeatureResult,
      "sourceSampleRateHz" | "targetSampleRateHz" | "channelCount" | "sourceDurationSec"
    >
  > = {},
): AudioFeatureResult {
  const positiveFinite = (value: number | null | undefined) =>
    typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
  const nonnegativeFinite = (value: number | null | undefined) =>
    typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;

  return {
    status,
    reason,
    sourceSampleRateHz: positiveFinite(metadata.sourceSampleRateHz),
    targetSampleRateHz: positiveFinite(metadata.targetSampleRateHz),
    channelCount:
      typeof metadata.channelCount === "number" &&
      Number.isSafeInteger(metadata.channelCount) &&
      metadata.channelCount > 0
        ? metadata.channelCount
        : null,
    sourceDurationSec: nonnegativeFinite(metadata.sourceDurationSec),
    sampleCount: 0,
    validSampleCount: 0,
    invalidSampleCount: 0,
    frameCount: 0,
    validFrameCount: 0,
    frameCoverageFraction: null,
    rmsAmplitude: null,
    peakAmplitude: null,
    clippedSampleFraction: null,
    frames: [],
  };
}

async function resampleToMono16k(
  channels: readonly Float32Array[],
  sourceSampleRateHz: number,
  signal?: AbortSignal,
): Promise<Float32Array> {
  const sourceSampleCount = channels[0]?.length ?? 0;
  const targetSampleCount = Math.floor(
    (sourceSampleCount * AUDIO_TARGET_SAMPLE_RATE_HZ) / sourceSampleRateHz,
  );
  const targetSamples = new Float32Array(targetSampleCount);
  const sourceSamplesPerTargetSample = sourceSampleRateHz / AUDIO_TARGET_SAMPLE_RATE_HZ;
  let completed = false;

  try {
    for (let targetIndex = 0; targetIndex < targetSampleCount; targetIndex++) {
      if (targetIndex > 0 && targetIndex % RESAMPLE_YIELD_INTERVAL === 0) {
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        throwIfAborted(signal);
      }

      const sourceStart = targetIndex * sourceSamplesPerTargetSample;
      const sourceEnd = (targetIndex + 1) * sourceSamplesPerTargetSample;
      const firstSourceIndex = Math.floor(sourceStart);
      const lastSourceIndex = Math.min(sourceSampleCount, Math.ceil(sourceEnd));
      let weightedSum = 0;
      let weightSum = 0;
      let containsInvalidSample = false;

      for (let sourceIndex = firstSourceIndex; sourceIndex < lastSourceIndex; sourceIndex++) {
        const overlap = Math.min(sourceEnd, sourceIndex + 1) - Math.max(sourceStart, sourceIndex);
        if (overlap <= 0) continue;

        let channelMean = 0;
        for (const channel of channels) {
          const sample = channel[sourceIndex];
          if (sample === undefined || !Number.isFinite(sample)) {
            containsInvalidSample = true;
            break;
          }
          channelMean += sample / channels.length;
        }
        if (containsInvalidSample) break;

        weightedSum += channelMean * overlap;
        weightSum += overlap;
      }

      targetSamples[targetIndex] =
        containsInvalidSample || weightSum === 0 ? Number.NaN : weightedSum / weightSum;
    }

    throwIfAborted(signal);
    completed = true;
    return targetSamples;
  } finally {
    if (!completed) targetSamples.fill(0);
  }
}

function rounded(value: number): number {
  return Number(value.toPrecision(8));
}

function roundedTimestamp(value: number): number {
  return Number(value.toFixed(6));
}

export async function analyzeAudioChannels(
  channels: readonly Float32Array[],
  sourceSampleRateHz: number,
  signal?: AbortSignal,
): Promise<AudioFeatureResult> {
  throwIfAborted(signal);

  if (channels.length === 0) {
    return createUnavailableAudioFeatureResult(
      "NO_AUDIO_STREAM",
      "No decoded audio channels exist.",
    );
  }
  if (channels.length > AUDIO_MAX_CHANNELS) {
    return createUnavailableAudioFeatureResult(
      "UNSUPPORTED",
      `Audio with more than ${AUDIO_MAX_CHANNELS} channels is not supported by this analysis.`,
      { sourceSampleRateHz, channelCount: channels.length },
    );
  }
  if (!Number.isFinite(sourceSampleRateHz) || sourceSampleRateHz <= 0) {
    return createUnavailableAudioFeatureResult(
      "PROCESSING_FAILED",
      "The decoded audio sample rate is invalid.",
      {
        channelCount: channels.length,
      },
    );
  }
  if (sourceSampleRateHz > AUDIO_MAX_SOURCE_SAMPLE_RATE_HZ) {
    return createUnavailableAudioFeatureResult(
      "UNSUPPORTED",
      `Decoded audio sample rate exceeds the ${AUDIO_MAX_SOURCE_SAMPLE_RATE_HZ} Hz analysis limit.`,
      { sourceSampleRateHz, channelCount: channels.length },
    );
  }

  const sourceSampleCount = channels[0]?.length ?? 0;
  if (channels.some((channel) => channel.length !== sourceSampleCount)) {
    return createUnavailableAudioFeatureResult(
      "PROCESSING_FAILED",
      "Decoded audio channels have inconsistent sample counts.",
      { sourceSampleRateHz, channelCount: channels.length },
    );
  }
  if (sourceSampleCount === 0) {
    return createUnavailableAudioFeatureResult(
      "INSUFFICIENT_QUALITY",
      "The decoded audio stream contains no samples.",
      { sourceSampleRateHz, channelCount: channels.length, sourceDurationSec: 0 },
    );
  }
  if (sourceSampleCount * channels.length > AUDIO_MAX_DECODED_CHANNEL_SAMPLES) {
    return createUnavailableAudioFeatureResult(
      "UNSUPPORTED",
      "Decoded audio exceeds the bounded multichannel sample-processing limit.",
      { sourceSampleRateHz, channelCount: channels.length },
    );
  }

  const sourceDurationSec = sourceSampleCount / sourceSampleRateHz;
  if (sourceDurationSec > AUDIO_MAX_DURATION_SEC) {
    return createUnavailableAudioFeatureResult(
      "UNSUPPORTED",
      `Decoded audio exceeds the ${AUDIO_MAX_DURATION_SEC}-second analysis limit.`,
      {
        sourceSampleRateHz,
        targetSampleRateHz: AUDIO_TARGET_SAMPLE_RATE_HZ,
        channelCount: channels.length,
        sourceDurationSec,
      },
    );
  }

  const monoSamples = await resampleToMono16k(channels, sourceSampleRateHz, signal);
  try {
    const frames: AudioFrameFeature[] = [];
    for (
      let startIndex = 0;
      startIndex + FRAME_LENGTH <= monoSamples.length;
      startIndex += FRAME_HOP
    ) {
      if (frames.length > 0 && frames.length % FEATURE_YIELD_INTERVAL === 0) {
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        throwIfAborted(signal);
      }

      let squareSum = 0;
      let peakAmplitude = 0;
      let clippedSamples = 0;
      let invalidSampleCount = 0;

      for (let sampleIndex = startIndex; sampleIndex < startIndex + FRAME_LENGTH; sampleIndex++) {
        const sample = monoSamples[sampleIndex];
        if (sample === undefined || !Number.isFinite(sample)) {
          invalidSampleCount++;
          continue;
        }
        squareSum += sample * sample;
        peakAmplitude = Math.max(peakAmplitude, Math.abs(sample));
        if (Math.abs(sample) >= 1) clippedSamples++;
      }

      const available = invalidSampleCount === 0;
      const rmsAmplitude = available ? Math.sqrt(squareSum / FRAME_LENGTH) : null;
      const meanSquare = available ? squareSum / FRAME_LENGTH : null;
      const logEnergyDbfs =
        meanSquare === null
          ? null
          : meanSquare === 0
            ? AUDIO_LOG_ENERGY_FLOOR_DBFS
            : Math.max(AUDIO_LOG_ENERGY_FLOOR_DBFS, 10 * Math.log10(meanSquare));

      frames.push({
        frameIndex: frames.length,
        startSec: roundedTimestamp(startIndex / AUDIO_TARGET_SAMPLE_RATE_HZ),
        endSec: roundedTimestamp((startIndex + FRAME_LENGTH) / AUDIO_TARGET_SAMPLE_RATE_HZ),
        logEnergyDbfs: logEnergyDbfs === null ? null : rounded(logEnergyDbfs),
        rmsAmplitude: rmsAmplitude === null ? null : rounded(rmsAmplitude),
        peakAmplitude: available ? rounded(peakAmplitude) : null,
        clippedSampleFraction: available ? rounded(clippedSamples / FRAME_LENGTH) : null,
        invalidSampleCount,
        status: available ? "AVAILABLE" : "INSUFFICIENT_QUALITY",
      });
    }

    let squareSum = 0;
    let peakAmplitude = 0;
    let clippedSamples = 0;
    let validSampleCount = 0;
    let invalidSampleCount = 0;
    for (const sample of monoSamples) {
      if (!Number.isFinite(sample)) {
        invalidSampleCount++;
        continue;
      }
      squareSum += sample * sample;
      peakAmplitude = Math.max(peakAmplitude, Math.abs(sample));
      if (Math.abs(sample) >= 1) clippedSamples++;
      validSampleCount++;
    }

    const validFrameCount = frames.filter((frame) => frame.status === "AVAILABLE").length;
    const frameCoverageFraction = frames.length === 0 ? null : validFrameCount / frames.length;
    const status =
      frames.length > 0 && invalidSampleCount === 0 && validFrameCount === frames.length
        ? "AVAILABLE"
        : "INSUFFICIENT_QUALITY";
    throwIfAborted(signal);

    return {
      status,
      reason:
        status === "AVAILABLE"
          ? null
          : frames.length === 0
            ? "Decoded audio is shorter than one complete 25 ms analysis frame."
            : "One or more samples or frames were unavailable for measurement.",
      sourceSampleRateHz,
      targetSampleRateHz: AUDIO_TARGET_SAMPLE_RATE_HZ,
      channelCount: channels.length,
      sourceDurationSec,
      sampleCount: monoSamples.length,
      validSampleCount,
      invalidSampleCount,
      frameCount: frames.length,
      validFrameCount,
      frameCoverageFraction,
      rmsAmplitude:
        validSampleCount === 0 ? null : rounded(Math.sqrt(squareSum / validSampleCount)),
      peakAmplitude: validSampleCount === 0 ? null : rounded(peakAmplitude),
      clippedSampleFraction:
        validSampleCount === 0 ? null : rounded(clippedSamples / validSampleCount),
      frames,
    };
  } finally {
    monoSamples.fill(0);
  }
}
