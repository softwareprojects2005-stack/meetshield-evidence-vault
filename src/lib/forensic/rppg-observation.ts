import { z } from "zod";

import type { FaceGeometry } from "@/lib/forensic/face-observation";
import { RppgSpatialStabilitySchema } from "@/lib/forensic/rppg-spatial-stability-schema";

export const RPPG_ACQUISITION_ENGINE_VERSION = "meetshield-rppg-acquisition-v1";
export const RPPG_ACQUISITION_CONFIG_VERSION = "meetshield-rppg-acquisition-config-v1";
export const RPPG_TARGET_RATE_HZ = 10;
export const RPPG_MAX_FRAME_COUNT = 1200;
export const RPPG_MIN_VALID_SAMPLE_FRACTION = 0.75;

export const RppgStatusSchema = z.enum([
  "AVAILABLE",
  "AVAILABLE_WITH_LIMITATIONS",
  "INSUFFICIENT_QUALITY",
  "PROCESSING_UNAVAILABLE",
  "FAILED",
  "CANCELLED",
]);

export const RppgChannelObservationSchema = z.object({
  captureSequence: z.number().int().nonnegative(),
  requestedTimestampSec: z.number().finite().nonnegative(),
  actualTimestampSec: z.number().finite().nonnegative().nullable(),
  redMean: z.number().finite().min(0).max(255).nullable(),
  greenMean: z.number().finite().min(0).max(255).nullable(),
  blueMean: z.number().finite().min(0).max(255).nullable(),
  usablePixelFraction: z.number().finite().min(0).max(1).nullable(),
  luminanceMean: z.number().finite().min(0).max(255).nullable(),
  saturationMean: z.number().finite().min(0).max(1).nullable(),
  clippedPixelFraction: z.number().finite().min(0).max(1).nullable(),
  roiKind: z.enum(["FOREHEAD", "CHEEK"]),
  valid: z.boolean(),
  reason: z.string().nullable(),
});

export const RppgAcquisitionQualitySchema = z.object({
  status: RppgStatusSchema,
  validFrameFraction: z.number().finite().min(0).max(1).nullable(),
  usableDurationSec: z.number().finite().nonnegative().nullable(),
  effectiveSampleRateHz: z.number().finite().nonnegative().nullable(),
  medianIntervalSec: z.number().finite().nonnegative().nullable(),
  intervalVariationSec: z.number().finite().nonnegative().nullable(),
  longestGapSec: z.number().finite().nonnegative().nullable(),
  roiPixelCoverageFraction: z.number().finite().min(0).max(1).nullable(),
  missingObservationCount: z.number().int().nonnegative(),
  conditions: z.array(
    z.object({
      id: z.enum([
        "TEMPORAL_COVERAGE",
        "SAMPLE_INTERVAL_CONSISTENCY",
        "FACE_TRACKING",
        "ROI_PIXEL_COVERAGE",
        "EXPOSURE_CLIPPING",
      ]),
      status: z.enum(["PASS", "FAIL", "NOT_EVALUATED"]),
      description: z.string().trim().min(1),
      observed: z.string().nullable(),
    }),
  ),
});

export const RppgAcquisitionResultSchema = z.object({
  engineVersion: z.literal(RPPG_ACQUISITION_ENGINE_VERSION),
  configVersion: z.literal(RPPG_ACQUISITION_CONFIG_VERSION),
  processorStatus: z.enum(["AVAILABLE", "UNAVAILABLE", "FAILED", "CANCELLED"]),
  targetRateHz: z.literal(RPPG_TARGET_RATE_HZ),
  observations: z.array(RppgChannelObservationSchema),
  quality: RppgAcquisitionQualitySchema,
  spatialStability: RppgSpatialStabilitySchema,
  limitations: z.array(z.string()),
});

export type RppgStatus = z.infer<typeof RppgStatusSchema>;
export type RppgChannelObservation = z.infer<typeof RppgChannelObservationSchema>;
export type RppgAcquisitionQuality = z.infer<typeof RppgAcquisitionQualitySchema>;
export type RppgAcquisitionResult = z.infer<typeof RppgAcquisitionResultSchema>;

export type RppgRegion = {
  kind: "FOREHEAD" | "CHEEK";
  xmin: number;
  ymin: number;
  xmax: number;
  ymax: number;
};

export function getRppgCandidateRegions(
  face: FaceGeometry,
  frameWidth: number,
  frameHeight: number,
): RppgRegion[] {
  const faceWidth = face.xmax - face.xmin;
  const faceHeight = face.ymax - face.ymin;
  if (
    face.geometricPlausibility !== "AVAILABLE" ||
    faceWidth <= 0 ||
    faceHeight <= 0 ||
    faceWidth * faceHeight < 0.01
  ) {
    return [];
  }

  const pixelRect = (
    kind: RppgRegion["kind"],
    fx1: number,
    fy1: number,
    fx2: number,
    fy2: number,
  ): RppgRegion => ({
    kind,
    xmin: Math.max(0, Math.min(1, face.xmin + faceWidth * fx1)),
    ymin: Math.max(0, Math.min(1, face.ymin + faceHeight * fy1)),
    xmax: Math.max(0, Math.min(1, face.xmin + faceWidth * fx2)),
    ymax: Math.max(0, Math.min(1, face.ymin + faceHeight * fy2)),
  });

  const regions = [
    pixelRect("FOREHEAD", 0.24, 0.08, 0.76, 0.28),
    pixelRect("CHEEK", 0.12, 0.42, 0.42, 0.68),
  ];

  return regions.filter((region) => {
    const width = (region.xmax - region.xmin) * frameWidth;
    const height = (region.ymax - region.ymin) * frameHeight;
    return width >= 12 && height >= 12;
  });
}

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[middle] ?? null)
    : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

export function aggregateRppgObservations(
  observations: readonly RppgChannelObservation[],
  processorStatus: RppgAcquisitionResult["processorStatus"],
): RppgAcquisitionQuality {
  if (
    processorStatus === "UNAVAILABLE" ||
    processorStatus === "FAILED" ||
    processorStatus === "CANCELLED"
  ) {
    return {
      status:
        processorStatus === "CANCELLED"
          ? "CANCELLED"
          : processorStatus === "FAILED"
            ? "FAILED"
            : "PROCESSING_UNAVAILABLE",
      validFrameFraction: null,
      usableDurationSec: null,
      effectiveSampleRateHz: null,
      medianIntervalSec: null,
      intervalVariationSec: null,
      longestGapSec: null,
      roiPixelCoverageFraction: null,
      missingObservationCount: observations.length,
      conditions: [
        {
          id: "TEMPORAL_COVERAGE",
          status: "NOT_EVALUATED",
          description: "Temporal coverage was not evaluated because acquisition did not run.",
          observed: null,
        },
        {
          id: "SAMPLE_INTERVAL_CONSISTENCY",
          status: "NOT_EVALUATED",
          description: "Sampling intervals were not evaluated because acquisition did not run.",
          observed: null,
        },
        {
          id: "FACE_TRACKING",
          status: "NOT_EVALUATED",
          description: "Face tracking was not evaluated because acquisition did not run.",
          observed: null,
        },
        {
          id: "ROI_PIXEL_COVERAGE",
          status: "NOT_EVALUATED",
          description: "ROI pixel coverage was not evaluated because acquisition did not run.",
          observed: null,
        },
        {
          id: "EXPOSURE_CLIPPING",
          status: "NOT_EVALUATED",
          description: "Exposure and clipping were not evaluated because acquisition did not run.",
          observed: null,
        },
      ],
    };
  }

  const valid = observations.filter((observation) => observation.valid);
  const validFraction = observations.length === 0 ? null : valid.length / observations.length;
  const timestamps = valid
    .map((observation) => observation.actualTimestampSec)
    .filter((timestamp): timestamp is number => timestamp !== null)
    .sort((left, right) => left - right);
  const uniqueTimestamps = [...new Set(timestamps)];
  const intervals = uniqueTimestamps
    .slice(1)
    .map((timestamp, index) => timestamp - (uniqueTimestamps[index] ?? timestamp))
    .filter((interval) => interval > 0);
  const medianInterval = median(intervals);
  const effectiveRate = medianInterval !== null && medianInterval > 0 ? 1 / medianInterval : null;
  const intervalVariation =
    medianInterval === null || intervals.length === 0
      ? null
      : median(intervals.map((interval) => Math.abs(interval - medianInterval)));
  const duration =
    uniqueTimestamps.length >= 2
      ? (uniqueTimestamps.at(-1) ?? 0) - (uniqueTimestamps[0] ?? 0)
      : null;
  const longestGap = intervals.length === 0 ? null : Math.max(...intervals);
  const coverageFractions = valid
    .map((observation) => observation.usablePixelFraction)
    .filter((value): value is number => value !== null);
  const roiCoverage = coverageFractions.length === 0 ? null : median(coverageFractions);
  const clippedFractions = valid
    .map((observation) => observation.clippedPixelFraction)
    .filter((value): value is number => value !== null);
  const medianClipped = clippedFractions.length === 0 ? null : median(clippedFractions);

  const temporalPass =
    validFraction !== null && validFraction >= 0.6 && duration !== null && duration >= 2;
  const intervalPass =
    medianInterval !== null &&
    effectiveRate !== null &&
    effectiveRate >= RPPG_TARGET_RATE_HZ * 0.7 &&
    intervalVariation !== null &&
    intervalVariation <= 0.2;
  const facePass =
    validFraction !== null && valid.every((observation) => observation.reason === null);
  const roiPass = roiCoverage !== null && roiCoverage >= 0.5;
  const exposurePass =
    medianClipped !== null &&
    medianClipped <= 0.05 &&
    valid.every(
      (observation) =>
        observation.luminanceMean !== null &&
        observation.luminanceMean >= 20 &&
        observation.luminanceMean <= 235,
    );

  const failed = [temporalPass, intervalPass, facePass, roiPass, exposurePass].filter(
    (pass) => !pass,
  ).length;
  const status: RppgStatus =
    valid.length === 0
      ? "INSUFFICIENT_QUALITY"
      : failed === 0
        ? "AVAILABLE"
        : failed <= 2
          ? "AVAILABLE_WITH_LIMITATIONS"
          : "INSUFFICIENT_QUALITY";

  return {
    status,
    validFrameFraction: validFraction,
    usableDurationSec: duration,
    effectiveSampleRateHz: effectiveRate,
    medianIntervalSec: medianInterval,
    intervalVariationSec: intervalVariation,
    longestGapSec: longestGap,
    roiPixelCoverageFraction: roiCoverage,
    missingObservationCount: observations.length - valid.length,
    conditions: [
      {
        id: "TEMPORAL_COVERAGE",
        status: temporalPass ? "PASS" : "FAIL",
        description: "At least 60 percent valid observations span at least two seconds.",
        observed: `${valid.length} of ${observations.length} observations; ${duration?.toFixed(3) ?? "null"} seconds`,
      },
      {
        id: "SAMPLE_INTERVAL_CONSISTENCY",
        status: intervalPass ? "PASS" : "FAIL",
        description: "Measured intervals remain near the 5 Hz target without excessive variation.",
        observed:
          medianInterval === null
            ? null
            : `${effectiveRate?.toFixed(3)} Hz median; median absolute interval deviation ${intervalVariation?.toFixed(3)} seconds`,
      },
      {
        id: "FACE_TRACKING",
        status: facePass ? "PASS" : "FAIL",
        description: "Valid observations require exactly one usable, stable face geometry.",
        observed: `${valid.length} valid observations`,
      },
      {
        id: "ROI_PIXEL_COVERAGE",
        status: roiPass ? "PASS" : "FAIL",
        description: "The candidate forehead/cheek region has at least 50 percent usable pixels.",
        observed: roiCoverage === null ? null : `${(roiCoverage * 100).toFixed(1)}% median usable`,
      },
      {
        id: "EXPOSURE_CLIPPING",
        status: exposurePass ? "PASS" : "FAIL",
        description:
          "Median clipping is at most 5 percent and mean luminance stays between 20 and 235.",
        observed:
          medianClipped === null
            ? null
            : `${(medianClipped * 100).toFixed(1)}% median clipped pixels`,
      },
    ],
  };
}
