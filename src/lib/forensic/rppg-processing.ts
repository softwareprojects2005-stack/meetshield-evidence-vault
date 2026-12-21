import { z } from "zod";

import {
  RPPG_MIN_VALID_SAMPLE_FRACTION,
  type RppgChannelObservation,
} from "@/lib/forensic/rppg-observation";
import type { RppgSpatialStability } from "@/lib/forensic/rppg-spatial-stability-schema";

export const RPPG_PROCESSING_ENGINE_VERSION = "meetshield-rppg-processing-v1";
export const RPPG_PROCESSING_CONFIG_VERSION = "meetshield-rppg-pos-v1";
export const RPPG_MIN_EFFECTIVE_RATE_HZ = 6;
export const RPPG_MIN_DURATION_SEC = 10;
export { RPPG_MIN_VALID_SAMPLE_FRACTION } from "@/lib/forensic/rppg-observation";
export const RPPG_ANALYSIS_BAND_LOW_HZ = 0.5;
export const RPPG_ANALYSIS_BAND_HIGH_HZ = 3.0;
const MAX_INTERPOLATED_INTERVAL_MULTIPLE = 2;
const ROBUST_LUMINANCE_STEP_MAD_MULTIPLE = 6;
const ROBUST_OUTLIER_COMPARISON_EPSILON = 1e-9;

const SpectrumBinSchema = z.object({
  frequencyHz: z.number().finite().nonnegative(),
  power: z.number().finite().nonnegative(),
});

export const RppgProcessingResultSchema = z.object({
  engineVersion: z.literal(RPPG_PROCESSING_ENGINE_VERSION),
  configVersion: z.literal(RPPG_PROCESSING_CONFIG_VERSION),
  status: z.enum([
    "AVAILABLE",
    "AVAILABLE_WITH_LIMITATIONS",
    "INSUFFICIENT_QUALITY",
    "UNSUPPORTED_SAMPLING",
    "INSUFFICIENT_DURATION",
    "PROCESSING_UNAVAILABLE",
    "FAILED",
    "CANCELLED",
  ]),
  processorStatus: z.enum(["AVAILABLE", "UNAVAILABLE", "FAILED", "CANCELLED"]),
  effectiveInputRateHz: z.number().finite().nonnegative().nullable(),
  uniformProcessingRateHz: z.number().finite().nonnegative().nullable(),
  analysisDurationSec: z.number().finite().nonnegative().nullable(),
  frequencyResolutionHz: z.number().finite().nonnegative().nullable(),
  maximumObservedGapSec: z.number().finite().nonnegative().nullable(),
  inputSampleCount: z.number().int().nonnegative(),
  resampledSampleCount: z.number().int().nonnegative(),
  missingObservationFraction: z.number().finite().min(0).max(1).nullable(),
  intervalVariationSec: z.number().finite().nonnegative().nullable(),
  processedSignal: z.array(z.number().finite()),
  processedTimestampsSec: z.array(z.number().finite().nonnegative()),
  spectrum: z.array(SpectrumBinSchema),
  dominantFrequencyHz: z.number().finite().nonnegative().nullable(),
  spectralPeakProminence: z.number().finite().nonnegative().nullable(),
  spectralConcentration: z.number().finite().min(0).max(1).nullable(),
  qualityConditions: z.array(
    z.object({
      id: z.enum([
        "TEMPORAL_VALIDITY",
        "SAMPLE_RATE_ADEQUACY",
        "ANALYSIS_DURATION",
        "MISSING_DATA",
        "SIGNAL_VARIATION",
        "SPECTRAL_SUPPORT",
        "INTERPOLATION_GAPS",
        "ROI_INTEGRITY",
        "ILLUMINATION_STABILITY",
        "MOTION_ASSESSMENT",
        "SPATIAL_STABILITY",
      ]),
      status: z.enum(["PASS", "FAIL", "NOT_EVALUATED"]),
      description: z.string().trim().min(1),
      observed: z.string().nullable(),
    }),
  ),
  limitations: z.array(z.string()),
});

export type RppgProcessingResult = z.infer<typeof RppgProcessingResultSchema>;
type QualityCondition = RppgProcessingResult["qualityConditions"][number];
type QualityConditionId = QualityCondition["id"];
type ConditionOverrides = Partial<
  Record<QualityConditionId, Pick<QualityCondition, "status" | "observed">>
>;
type ProcessingMetrics = Partial<
  Pick<
    RppgProcessingResult,
    | "effectiveInputRateHz"
    | "analysisDurationSec"
    | "missingObservationFraction"
    | "intervalVariationSec"
    | "maximumObservedGapSec"
  >
>;

const CONDITION_DESCRIPTIONS: Record<QualityConditionId, string> = {
  TEMPORAL_VALIDITY: "Valid timestamps are unique and ordered.",
  SAMPLE_RATE_ADEQUACY: "Measured rate supports the 0.5–3 Hz engineering analysis band.",
  ANALYSIS_DURATION: "At least 10 seconds and 60 valid samples are retained.",
  MISSING_DATA: "Missing or invalid observations do not exceed 25 percent.",
  SIGNAL_VARIATION: "The processed POS-style signal has non-flat normalized variation.",
  SPECTRAL_SUPPORT:
    "A supported 0.5–3 Hz peak has prominence 3:1 and concentration 15 percent or greater.",
  INTERPOLATION_GAPS: "No interval exceeds twice the median observed interval before resampling.",
  ROI_INTEGRITY:
    "Every processed ROI observation meets the existing pixel-coverage, exposure, and clipping screens.",
  ILLUMINATION_STABILITY:
    "No abrupt frame-to-frame luminance step is detected by a six-scaled-MAD outlier screen.",
  MOTION_ASSESSMENT:
    "Normalized ROI displacement is descriptive only and does not identify subject motion, camera motion, or another cause.",
  SPATIAL_STABILITY:
    "Existing normalized face-box-derived ROI geometry meets spatial coverage and continuity checks.",
};

function createQualityConditions(overrides: ConditionOverrides = {}) {
  return (Object.keys(CONDITION_DESCRIPTIONS) as QualityConditionId[]).map((id) => ({
    id,
    status: overrides[id]?.status ?? ("NOT_EVALUATED" as const),
    description: CONDITION_DESCRIPTIONS[id],
    observed: overrides[id]?.observed ?? null,
  }));
}

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[middle] ?? null)
    : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

function mean(values: readonly number[]): number {
  return values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length;
}

function standardDeviation(values: readonly number[], average = mean(values)): number {
  if (values.length === 0) return 0;
  const variance = values.reduce((sum, value) => sum + (value - average) ** 2, 0) / values.length;
  return Math.sqrt(Math.max(0, variance));
}

function linearDetrend(values: readonly number[]): number[] {
  if (values.length === 0) return [];
  const n = values.length;
  const xMean = (n - 1) / 2;
  const yMean = mean(values);
  let denominator = 0;
  let numerator = 0;
  for (let index = 0; index < n; index++) {
    const xDelta = index - xMean;
    denominator += xDelta * xDelta;
    numerator += xDelta * ((values[index] ?? 0) - yMean);
  }
  const slope = denominator === 0 ? 0 : numerator / denominator;
  return values.map((value, index) => value - (yMean + slope * (index - xMean)));
}

function normalizeZeroMean(values: readonly number[]): number[] {
  const average = mean(values);
  const centered = values.map((value) => value - average);
  const deviation = standardDeviation(centered);
  return deviation === 0 ? centered.map(() => 0) : centered.map((value) => value / deviation);
}

function nextPowerOfTwo(value: number): number {
  let power = 1;
  while (power < value) power *= 2;
  return Math.min(power, 4096);
}

function fftMagnitudes(
  values: readonly number[],
  sampleRateHz: number,
): {
  bins: Array<{ frequencyHz: number; power: number }>;
  frequencyResolutionHz: number;
} {
  const n = nextPowerOfTwo(values.length);
  const real = new Float64Array(n);
  const imaginary = new Float64Array(n);
  for (let index = 0; index < values.length; index++) {
    const hann =
      values.length <= 1 ? 1 : 0.5 - 0.5 * Math.cos((2 * Math.PI * index) / (values.length - 1));
    real[index] = (values[index] ?? 0) * hann;
  }

  for (let index = 1, j = 0; index < n; index++) {
    let bitMask = n >> 1;
    for (; j & bitMask; bitMask >>= 1) j ^= bitMask;
    j ^= bitMask;
    if (index < j) {
      const realTemp = real[index] ?? 0;
      const imaginaryTemp = imaginary[index] ?? 0;
      real[index] = real[j] ?? 0;
      imaginary[index] = imaginary[j] ?? 0;
      real[j] = realTemp;
      imaginary[j] = imaginaryTemp;
    }
  }

  for (let length = 2; length <= n; length <<= 1) {
    const angle = (-2 * Math.PI) / length;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    for (let start = 0; start < n; start += length) {
      let twiddleReal = 1;
      let twiddleImaginary = 0;
      for (let offset = 0; offset < length / 2; offset++) {
        const evenIndex = start + offset;
        const oddIndex = start + offset + length / 2;
        const oddReal = real[oddIndex] ?? 0;
        const oddImaginary = imaginary[oddIndex] ?? 0;
        const rotatedReal = oddReal * twiddleReal - oddImaginary * twiddleImaginary;
        const rotatedImaginary = oddReal * twiddleImaginary + oddImaginary * twiddleReal;
        const evenReal = real[evenIndex] ?? 0;
        const evenImaginary = imaginary[evenIndex] ?? 0;
        real[evenIndex] = evenReal + rotatedReal;
        imaginary[evenIndex] = evenImaginary + rotatedImaginary;
        real[oddIndex] = evenReal - rotatedReal;
        imaginary[oddIndex] = evenImaginary - rotatedImaginary;
        const nextTwiddleReal = twiddleReal * cos - twiddleImaginary * sin;
        twiddleImaginary = twiddleReal * sin + twiddleImaginary * cos;
        twiddleReal = nextTwiddleReal;
      }
    }
  }

  const frequencyResolutionHz = sampleRateHz / n;
  const bins: Array<{ frequencyHz: number; power: number }> = [];
  for (let index = 1; index <= n / 2; index++) {
    const frequencyHz = index * frequencyResolutionHz;
    if (frequencyHz < RPPG_ANALYSIS_BAND_LOW_HZ || frequencyHz > RPPG_ANALYSIS_BAND_HIGH_HZ)
      continue;
    const realValue = real[index] ?? 0;
    const imaginaryValue = imaginary[index] ?? 0;
    bins.push({
      frequencyHz,
      power: realValue * realValue + imaginaryValue * imaginaryValue,
    });
  }
  return { bins, frequencyResolutionHz };
}

function linearInterpolate(
  source: readonly RppgChannelObservation[],
  timestamps: readonly number[],
  channel: "redMean" | "greenMean" | "blueMean",
): number[] {
  const points = source
    .filter(
      (observation) =>
        observation.valid &&
        observation.actualTimestampSec !== null &&
        observation[channel] !== null,
    )
    .map((observation) => ({
      timestamp: observation.actualTimestampSec as number,
      value: observation[channel] as number,
    }))
    .sort((left, right) => left.timestamp - right.timestamp);

  if (points.length === 0) return timestamps.map(() => 0);

  return timestamps.map((timestamp) => {
    if (timestamp <= (points[0]?.timestamp ?? timestamp)) return points[0]?.value ?? 0;
    if (timestamp >= (points.at(-1)?.timestamp ?? timestamp)) return points.at(-1)?.value ?? 0;
    for (let index = 1; index < points.length; index++) {
      const right = points[index];
      const left = points[index - 1];
      if (!right || !left) continue;
      if (timestamp <= right.timestamp) {
        const span = right.timestamp - left.timestamp;
        if (span <= 0) return right.value;
        const fraction = (timestamp - left.timestamp) / span;
        return left.value + (right.value - left.value) * fraction;
      }
    }
    return points.at(-1)?.value ?? 0;
  });
}

function makeUnavailable(
  status:
    | "INSUFFICIENT_QUALITY"
    | "UNSUPPORTED_SAMPLING"
    | "INSUFFICIENT_DURATION"
    | "PROCESSING_UNAVAILABLE"
    | "FAILED"
    | "CANCELLED",
  observations: readonly RppgChannelObservation[],
  limitations: string[],
  metrics: ProcessingMetrics = {},
  conditions: ConditionOverrides = {},
): RppgProcessingResult {
  const processorStatus =
    status === "CANCELLED"
      ? "CANCELLED"
      : status === "FAILED"
        ? "FAILED"
        : status === "PROCESSING_UNAVAILABLE"
          ? "UNAVAILABLE"
          : "AVAILABLE";
  return RppgProcessingResultSchema.parse({
    engineVersion: RPPG_PROCESSING_ENGINE_VERSION,
    configVersion: RPPG_PROCESSING_CONFIG_VERSION,
    status,
    processorStatus,
    effectiveInputRateHz: metrics.effectiveInputRateHz ?? null,
    uniformProcessingRateHz: null,
    analysisDurationSec: metrics.analysisDurationSec ?? null,
    frequencyResolutionHz: null,
    maximumObservedGapSec: metrics.maximumObservedGapSec ?? null,
    inputSampleCount: observations.length,
    resampledSampleCount: 0,
    missingObservationFraction: metrics.missingObservationFraction ?? null,
    intervalVariationSec: metrics.intervalVariationSec ?? null,
    processedSignal: [],
    processedTimestampsSec: [],
    spectrum: [],
    dominantFrequencyHz: null,
    spectralPeakProminence: null,
    spectralConcentration: null,
    qualityConditions: createQualityConditions(conditions),
    limitations,
  });
}

function robustLuminanceStep(values: readonly number[]): {
  maximumStepFraction: number | null;
  outlierThresholdFraction: number | null;
} {
  const center = median(values);
  if (center === null || center <= 0 || values.length < 3) {
    return { maximumStepFraction: null, outlierThresholdFraction: null };
  }
  const steps = values.slice(1).map((value, index) => Math.abs(value - (values[index] ?? value)));
  const normalizedSteps = steps.map((step) => step / center);
  const typicalStep = median(normalizedSteps);
  if (typicalStep === null) return { maximumStepFraction: null, outlierThresholdFraction: null };
  const medianAbsoluteDeviation =
    median(normalizedSteps.map((step) => Math.abs(step - typicalStep))) ?? 0;
  return {
    maximumStepFraction: Math.max(...normalizedSteps),
    outlierThresholdFraction:
      typicalStep + ROBUST_LUMINANCE_STEP_MAD_MULTIPLE * 1.4826 * medianAbsoluteDeviation,
  };
}

export function processRppgObservations(params: {
  observations: readonly RppgChannelObservation[];
  processorStatus?: "AVAILABLE" | "UNAVAILABLE" | "FAILED" | "CANCELLED";
  spatialStability?: RppgSpatialStability;
  cancelled?: boolean | undefined;
}): RppgProcessingResult {
  const processorStatus = params.processorStatus ?? "AVAILABLE";
  if (params.cancelled || processorStatus === "CANCELLED") {
    return makeUnavailable("CANCELLED", params.observations, [
      "Processing was cancelled and no partial processed signal or spectrum was retained.",
    ]);
  }
  if (processorStatus === "UNAVAILABLE") {
    return makeUnavailable("PROCESSING_UNAVAILABLE", params.observations, [
      "The acquisition processor was unavailable.",
    ]);
  }
  if (processorStatus === "FAILED") {
    return makeUnavailable("FAILED", params.observations, [
      "The acquisition processor failed before a processed signal could be created.",
    ]);
  }
  const spatial = params.spatialStability;
  if (spatial?.status === "CANCELLED") {
    return makeUnavailable("CANCELLED", params.observations, [
      "Spatial assessment was cancelled; no partial processed signal or spectrum was retained.",
    ]);
  }
  if (spatial?.status === "FAILED") {
    return makeUnavailable("FAILED", params.observations, [
      "Spatial assessment failed; spectral processing did not proceed.",
    ]);
  }
  if (spatial?.status === "PROCESSING_UNAVAILABLE") {
    return makeUnavailable("PROCESSING_UNAVAILABLE", params.observations, [
      "Spatial assessment was unavailable; spectral processing did not proceed.",
    ]);
  }
  if (spatial?.status === "INSUFFICIENT_QUALITY") {
    return makeUnavailable(
      "INSUFFICIENT_QUALITY",
      params.observations,
      [
        "Spatial sample coverage or candidate-ROI continuity was insufficient; no spectrum was produced.",
        ...spatial.limitations,
      ],
      {},
      {
        SPATIAL_STABILITY: {
          status: "FAIL",
          observed: `${spatial.validSampleCount}/${spatial.sampleCount} valid frames; ${spatial.regions.FOREHEAD.nonOverlappingConsecutiveCount + spatial.regions.CHEEK.nonOverlappingConsecutiveCount} adjacent ROI pairs did not overlap`,
        },
      },
    );
  }

  const valid = params.observations.filter(
    (observation) =>
      observation.valid &&
      observation.actualTimestampSec !== null &&
      observation.redMean !== null &&
      observation.greenMean !== null &&
      observation.blueMean !== null,
  );
  const timestamps = valid.map((observation) => observation.actualTimestampSec as number);
  const temporalValid =
    timestamps.length >= 2 &&
    timestamps.every(
      (timestamp, index) => index === 0 || timestamp > (timestamps[index - 1] ?? timestamp),
    );
  const timestampIntervals = timestamps
    .slice(1)
    .map((timestamp, index) => timestamp - (timestamps[index] ?? timestamp));
  const intervalValues = timestampIntervals.filter((interval) => interval > 0);
  const medianInterval = median(intervalValues);
  const effectiveRate = medianInterval !== null && medianInterval > 0 ? 1 / medianInterval : null;
  const intervalVariation =
    medianInterval === null
      ? null
      : median(intervalValues.map((interval) => Math.abs(interval - medianInterval)));
  const duration =
    temporalValid && timestamps.length >= 2
      ? (timestamps.at(-1) ?? 0) - (timestamps[0] ?? 0)
      : null;
  const maximumObservedGap = intervalValues.length > 0 ? Math.max(...intervalValues) : null;
  const missingFraction =
    params.observations.length === 0 ? null : 1 - valid.length / params.observations.length;
  const metrics: ProcessingMetrics = {
    effectiveInputRateHz: effectiveRate,
    analysisDurationSec: duration,
    missingObservationFraction: missingFraction,
    intervalVariationSec: intervalVariation,
    maximumObservedGapSec: maximumObservedGap,
  };

  if (!temporalValid) {
    return makeUnavailable(
      "UNSUPPORTED_SAMPLING",
      params.observations,
      [
        "Valid observations contain duplicate or out-of-order timestamps; input order was not repaired or sorted.",
      ],
      metrics,
      {
        TEMPORAL_VALIDITY: {
          status: "FAIL",
          observed: `${timestamps.length} valid observations; timestamps must be strictly increasing`,
        },
      },
    );
  }
  if (
    effectiveRate === null ||
    effectiveRate < RPPG_MIN_EFFECTIVE_RATE_HZ ||
    intervalVariation === null ||
    intervalVariation > 0.2 ||
    medianInterval === null ||
    maximumObservedGap === null ||
    maximumObservedGap > MAX_INTERPOLATED_INTERVAL_MULTIPLE * medianInterval
  ) {
    return makeUnavailable(
      "UNSUPPORTED_SAMPLING",
      params.observations,
      [
        `Measured effective sampling rate was ${effectiveRate?.toFixed(3) ?? "unavailable"} Hz; processing requires at least ${RPPG_MIN_EFFECTIVE_RATE_HZ} Hz, median absolute interval deviation no greater than 0.2 seconds, and no observed gap above ${MAX_INTERPOLATED_INTERVAL_MULTIPLE} times the median interval.`,
        "Unsupported or irregular input was not FFT-analyzed.",
      ],
      metrics,
      {
        SAMPLE_RATE_ADEQUACY: {
          status:
            effectiveRate !== null &&
            effectiveRate >= RPPG_MIN_EFFECTIVE_RATE_HZ &&
            intervalVariation !== null &&
            intervalVariation <= 0.2
              ? "PASS"
              : "FAIL",
          observed: `${effectiveRate?.toFixed(3) ?? "unavailable"} Hz effective; median interval deviation ${intervalVariation?.toFixed(3) ?? "unavailable"} s`,
        },
        INTERPOLATION_GAPS: {
          status:
            medianInterval !== null &&
            maximumObservedGap !== null &&
            maximumObservedGap <= MAX_INTERPOLATED_INTERVAL_MULTIPLE * medianInterval
              ? "PASS"
              : "FAIL",
          observed:
            medianInterval === null || maximumObservedGap === null
              ? null
              : `maximum ${maximumObservedGap.toFixed(3)} s; median ${medianInterval.toFixed(3)} s`,
        },
      },
    );
  }
  if (
    duration === null ||
    duration < RPPG_MIN_DURATION_SEC ||
    valid.length < RPPG_MIN_DURATION_SEC * RPPG_MIN_EFFECTIVE_RATE_HZ
  ) {
    return makeUnavailable(
      "INSUFFICIENT_DURATION",
      params.observations,
      [
        `At least ${RPPG_MIN_DURATION_SEC} seconds and ${RPPG_MIN_DURATION_SEC * RPPG_MIN_EFFECTIVE_RATE_HZ} valid samples are required; this input span was ${duration?.toFixed(3) ?? "null"} seconds with ${valid.length} valid samples.`,
      ],
      metrics,
      {
        ANALYSIS_DURATION: {
          status: "FAIL",
          observed: `${duration?.toFixed(3) ?? "unavailable"} seconds; ${valid.length} valid samples`,
        },
      },
    );
  }
  if (missingFraction === null || missingFraction > 1 - RPPG_MIN_VALID_SAMPLE_FRACTION) {
    return makeUnavailable(
      "INSUFFICIENT_QUALITY",
      params.observations,
      [
        "Missing-observation coverage exceeded the engineering processing gate; missing samples were not treated as acquired evidence.",
      ],
      metrics,
      {
        MISSING_DATA: {
          status: "FAIL",
          observed:
            missingFraction === null ? null : `${(missingFraction * 100).toFixed(1)}% missing`,
        },
      },
    );
  }

  const roiIntegrity = valid.every(
    (observation) =>
      observation.usablePixelFraction !== null &&
      observation.usablePixelFraction >= 0.5 &&
      observation.luminanceMean !== null &&
      observation.luminanceMean >= 20 &&
      observation.luminanceMean <= 235 &&
      observation.clippedPixelFraction !== null &&
      observation.clippedPixelFraction <= 0.05,
  );
  if (!roiIntegrity) {
    return makeUnavailable(
      "INSUFFICIENT_QUALITY",
      params.observations,
      [
        "At least one observation marked valid failed the acquisition ROI coverage, exposure, or clipping screens; no spectrum was produced.",
      ],
      metrics,
      {
        ROI_INTEGRITY: {
          status: "FAIL",
          observed: "Expected usable pixels >= 50%, luminance 20–235, clipping <= 5%",
        },
      },
    );
  }

  const luminance = valid.map((observation) => observation.luminanceMean as number);
  const luminanceStep = robustLuminanceStep(luminance);
  const abruptIlluminationStep =
    luminanceStep.maximumStepFraction !== null &&
    luminanceStep.outlierThresholdFraction !== null &&
    luminanceStep.maximumStepFraction >
      luminanceStep.outlierThresholdFraction + ROBUST_OUTLIER_COMPARISON_EPSILON;
  if (abruptIlluminationStep) {
    return makeUnavailable(
      "INSUFFICIENT_QUALITY",
      params.observations,
      [
        "A frame-to-frame luminance step was a robust outlier relative to the recording's own median and median absolute deviation; no spectrum was produced.",
      ],
      metrics,
      {
        ILLUMINATION_STABILITY: {
          status: "FAIL",
          observed: `maximum relative step ${(100 * (luminanceStep.maximumStepFraction ?? 0)).toFixed(2)}%; robust outlier boundary ${(100 * (luminanceStep.outlierThresholdFraction ?? 0)).toFixed(2)}%`,
        },
      },
    );
  }

  try {
    const uniformRate = Math.min(10, effectiveRate);
    const uniformCount = Math.max(1, Math.floor(duration * uniformRate) + 1);
    const start = timestamps[0] ?? 0;
    const timestampsUniform = Array.from(
      { length: uniformCount },
      (_, index) => start + index / uniformRate,
    ).filter((timestamp) => timestamp <= (timestamps.at(-1) ?? timestamp));

    const red = linearInterpolate(valid, timestampsUniform, "redMean");
    const green = linearInterpolate(valid, timestampsUniform, "greenMean");
    const blue = linearInterpolate(valid, timestampsUniform, "blueMean");

    const normalizedRed = normalizeZeroMean(red);
    const normalizedGreen = normalizeZeroMean(green);
    const normalizedBlue = normalizeZeroMean(blue);
    const posSignal = timestampsUniform.map((_, index) => {
      const r = normalizedRed[index] ?? 0;
      const g = normalizedGreen[index] ?? 0;
      const b = normalizedBlue[index] ?? 0;
      return 2 * g - r - b;
    });
    const detrended = linearDetrend(posSignal);
    const processed = normalizeZeroMean(detrended);
    const deviation = standardDeviation(processed);
    const { bins, frequencyResolutionHz } = fftMagnitudes(processed, uniformRate);

    // Secondary De Haan & Jeanne (2013) CHROM chrominance baseline cross-check.
    const chromX = timestampsUniform.map(
      (_, i) => 3 * (normalizedRed[i] ?? 0) - 2 * (normalizedGreen[i] ?? 0),
    );
    const chromY = timestampsUniform.map(
      (_, i) =>
        1.5 * (normalizedRed[i] ?? 0) + (normalizedGreen[i] ?? 0) - 1.5 * (normalizedBlue[i] ?? 0),
    );
    const chromYStd = standardDeviation(chromY);
    const chromAlpha = chromYStd > 1e-6 ? standardDeviation(chromX) / chromYStd : 0;
    const chromSignal = normalizeZeroMean(
      linearDetrend(chromX.map((x, i) => x - chromAlpha * (chromY[i] ?? 0))),
    );
    const chromFft = fftMagnitudes(chromSignal, uniformRate);
    let chromDominant = chromFft.bins[0] ?? null;
    for (const bin of chromFft.bins) {
      if ((bin.power ?? 0) > (chromDominant?.power ?? 0)) chromDominant = bin;
    }

    let dominant = bins[0] ?? null;
    for (const bin of bins) {
      if ((bin.power ?? 0) > (dominant?.power ?? 0)) dominant = bin;
    }
    const chromAgreementNote =
      dominant && chromDominant
        ? `Cross-check CHROM peak: ${chromDominant.frequencyHz.toFixed(3)} Hz (POS peak: ${dominant.frequencyHz.toFixed(3)} Hz, delta ${Math.abs(chromDominant.frequencyHz - dominant.frequencyHz).toFixed(3)} Hz). Both remain unvalidated without synchronized PPG/ECG reference data.`
        : "CHROM cross-check spectrum unavailable for comparison.";
    const powers = bins.map((bin) => bin.power);
    const medianPower = median(powers) ?? 0;
    const spectralPeakProminence = medianPower === 0 ? null : (dominant?.power ?? 0) / medianPower;
    const totalPower = powers.reduce((sum, power) => sum + power, 0);
    const spectralConcentration = totalPower === 0 ? 0 : (dominant?.power ?? 0) / totalPower;

    const signalPass = deviation >= 0.05;
    const spectralPass =
      dominant !== null &&
      spectralPeakProminence !== null &&
      spectralPeakProminence >= 3 &&
      spectralConcentration >= 0.15;
    const status: RppgProcessingResult["status"] =
      signalPass && spectralPass ? "AVAILABLE_WITH_LIMITATIONS" : "INSUFFICIENT_QUALITY";

    const conditions = [
      {
        id: "TEMPORAL_VALIDITY" as const,
        status: "PASS" as const,
        description: "Valid timestamps are unique and ordered.",
        observed: `${timestamps.length} strictly increasing valid timestamps`,
      },
      {
        id: "SAMPLE_RATE_ADEQUACY" as const,
        status: "PASS" as const,
        description: "Measured rate supports the 0.5–3 Hz engineering analysis band.",
        observed: `${effectiveRate.toFixed(3)} Hz effective; ${uniformRate.toFixed(3)} Hz uniform processing`,
      },
      {
        id: "ANALYSIS_DURATION" as const,
        status: "PASS" as const,
        description: "At least 10 seconds and 60 valid samples are retained.",
        observed: `${duration.toFixed(3)} seconds; ${valid.length} valid samples`,
      },
      {
        id: "MISSING_DATA" as const,
        status:
          missingFraction !== null && missingFraction <= 0.25
            ? ("PASS" as const)
            : ("FAIL" as const),
        description: "Missing or invalid observations do not exceed 25 percent.",
        observed:
          missingFraction === null ? null : `${(missingFraction * 100).toFixed(1)}% missing`,
      },
      {
        id: "SIGNAL_VARIATION" as const,
        status: signalPass ? ("PASS" as const) : ("FAIL" as const),
        description: "The processed POS-style signal has non-flat normalized variation.",
        observed: `normalized standard deviation ${deviation.toFixed(4)}`,
      },
      {
        id: "SPECTRAL_SUPPORT" as const,
        status: spectralPass ? ("PASS" as const) : ("FAIL" as const),
        description:
          "A supported 0.5–3 Hz peak has prominence 3:1 and concentration 15 percent or greater.",
        observed:
          spectralPeakProminence === null
            ? null
            : `prominence ${spectralPeakProminence.toFixed(2)}; concentration ${(spectralConcentration * 100).toFixed(1)}%`,
      },
      {
        id: "INTERPOLATION_GAPS" as const,
        status: "PASS" as const,
        description: CONDITION_DESCRIPTIONS.INTERPOLATION_GAPS,
        observed:
          medianInterval === null || maximumObservedGap === null
            ? null
            : `maximum ${maximumObservedGap.toFixed(3)} s; median ${medianInterval.toFixed(3)} s`,
      },
      {
        id: "ROI_INTEGRITY" as const,
        status: "PASS" as const,
        description: CONDITION_DESCRIPTIONS.ROI_INTEGRITY,
        observed: "All processed observations meet the recorded acquisition screens",
      },
      {
        id: "ILLUMINATION_STABILITY" as const,
        status: "PASS" as const,
        description: CONDITION_DESCRIPTIONS.ILLUMINATION_STABILITY,
        observed:
          luminanceStep.maximumStepFraction === null ||
          luminanceStep.outlierThresholdFraction === null
            ? "Insufficient luminance data for robust step assessment"
            : `maximum relative step ${(100 * luminanceStep.maximumStepFraction).toFixed(2)}%; robust outlier boundary ${(100 * luminanceStep.outlierThresholdFraction).toFixed(2)}%`,
      },
      {
        id: "MOTION_ASSESSMENT" as const,
        status: "NOT_EVALUATED" as const,
        description: CONDITION_DESCRIPTIONS.MOTION_ASSESSMENT,
        observed:
          "Geometry cannot distinguish subject movement from camera movement or other causes",
      },
      {
        id: "SPATIAL_STABILITY" as const,
        status: spatial ? ("PASS" as const) : ("NOT_EVALUATED" as const),
        description: CONDITION_DESCRIPTIONS.SPATIAL_STABILITY,
        observed: spatial
          ? `${spatial.validSampleCount}/${spatial.sampleCount} valid frames; forehead and cheek ROI displacement summarized separately`
          : null,
      },
    ];

    return RppgProcessingResultSchema.parse({
      engineVersion: RPPG_PROCESSING_ENGINE_VERSION,
      configVersion: RPPG_PROCESSING_CONFIG_VERSION,
      status,
      processorStatus: "AVAILABLE",
      effectiveInputRateHz: effectiveRate,
      uniformProcessingRateHz: uniformRate,
      analysisDurationSec: duration,
      frequencyResolutionHz,
      maximumObservedGapSec: maximumObservedGap,
      inputSampleCount: params.observations.length,
      resampledSampleCount: timestampsUniform.length,
      missingObservationFraction: missingFraction,
      intervalVariationSec: intervalVariation,
      processedSignal: processed,
      processedTimestampsSec: timestampsUniform,
      spectrum: bins,
      dominantFrequencyHz: dominant?.frequencyHz ?? null,
      spectralPeakProminence,
      spectralConcentration,
      qualityConditions: conditions,
      limitations: [
        "Linear interpolation fills evenly spaced processing timestamps only; it is not retained as acquired evidence.",
        "The POS-style channel combination and spectral peak are experimental engineering observations.",
        chromAgreementNote,
        "The dominant frequency is not converted to BPM or presented as a physiological estimate.",
        ...(spatial?.status === "AVAILABLE_WITH_LIMITATIONS" ? spatial.limitations : []),
        ...(spatial
          ? []
          : [
              "Spatial ROI continuity was not supplied to this processing call; movement-like contamination remains unassessed.",
            ]),
        "Normalized ROI displacement does not establish movement cause; any frequency remains an inconclusive engineering observation.",
        "No real-world physiological accuracy or scientific validity is claimed.",
      ],
    });
  } catch (error) {
    return makeUnavailable("FAILED", params.observations, [
      error instanceof Error
        ? `Optical signal processing failed: ${error.message}`
        : "Optical signal processing failed before completed frequency-domain evidence was produced.",
    ]);
  }
}
