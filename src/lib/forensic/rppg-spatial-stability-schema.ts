import { z } from "zod";

const RegionMetricsSchema = z
  .object({
    candidateFrameCount: z.number().int().nonnegative(),
    selectedFrameCount: z.number().int().nonnegative(),
    consecutivePairCount: z.number().int().nonnegative(),
    meanConsecutiveDisplacementRoiDiagonals: z.number().finite().nonnegative().nullable(),
    maximumConsecutiveDisplacementRoiDiagonals: z.number().finite().nonnegative().nullable(),
    maximumCumulativeDisplacementRoiDiagonals: z.number().finite().nonnegative().nullable(),
    maximumRelativeSizeChangeFraction: z.number().finite().nonnegative().nullable(),
    nonOverlappingConsecutiveCount: z.number().int().nonnegative(),
    nonOverlappingFromInitialCount: z.number().int().nonnegative(),
  })
  .superRefine((metrics, context) => {
    if (metrics.selectedFrameCount > metrics.candidateFrameCount) {
      context.addIssue({
        code: "custom",
        message: "Selected ROI frames cannot exceed candidate ROI frames.",
        path: ["selectedFrameCount"],
      });
    }
  });

export const RppgSpatialStabilitySchema = z
  .object({
    status: z.enum([
      "AVAILABLE",
      "AVAILABLE_WITH_LIMITATIONS",
      "INSUFFICIENT_QUALITY",
      "PROCESSING_UNAVAILABLE",
      "FAILED",
      "CANCELLED",
    ]),
    sampleCount: z.number().int().nonnegative(),
    validSampleCount: z.number().int().nonnegative(),
    validSampleFraction: z.number().finite().min(0).max(1).nullable(),
    noFaceCount: z.number().int().nonnegative(),
    multipleFaceCount: z.number().int().nonnegative(),
    invalidGeometryCount: z.number().int().nonnegative(),
    invalidSequenceCount: z.number().int().nonnegative(),
    invalidTimestampCount: z.number().int().nonnegative(),
    regionSwitchCount: z.number().int().nonnegative(),
    regions: z.object({
      FOREHEAD: RegionMetricsSchema,
      CHEEK: RegionMetricsSchema,
    }),
    conditions: z.array(
      z.object({
        id: z.enum(["SPATIAL_SAMPLE_COVERAGE", "ROI_GEOMETRY", "ROI_TEMPORAL_CONTINUITY"]),
        status: z.enum(["PASS", "FAIL", "NOT_EVALUATED"]),
        description: z.string().trim().min(1),
        observed: z.string().nullable(),
      }),
    ),
    limitations: z.array(z.string()),
  })
  .superRefine((result, context) => {
    if (result.validSampleCount > result.sampleCount) {
      context.addIssue({
        code: "custom",
        message: "Valid spatial frames cannot exceed attempted frames.",
        path: ["validSampleCount"],
      });
    }
    if (result.sampleCount === 0 && result.validSampleFraction !== null) {
      context.addIssue({
        code: "custom",
        message: "A spatial sample fraction requires at least one attempted frame.",
        path: ["validSampleFraction"],
      });
    }
  });

export type RppgSpatialStability = z.infer<typeof RppgSpatialStabilitySchema>;
