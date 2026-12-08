import { z } from "zod";

export const FACE_SAMPLING_ENGINE_VERSION = "meetshield-face-sampler-v1";
export const FACE_MODEL_VERSION = "google-mediapipe-face-landmarker-float16-1";
export const FACE_SAMPLING_CONFIG_VERSION = "meetshield-face-sampling-config-v1";

export const FaceObservationStatusSchema = z.enum([
  "FACE_AVAILABLE",
  "NO_FACE",
  "MULTIPLE_FACES",
  "LANDMARKS_UNAVAILABLE",
  "INVALID_TIMESTAMP",
  "SAMPLING_FAILED",
  "PROCESSING_UNAVAILABLE",
  "CANCELLED",
]);

export const FaceProcessorStatusSchema = z.enum([
  "AVAILABLE",
  "UNAVAILABLE",
  "FAILED",
  "CANCELLED",
]);

export const FaceGeometrySchema = z.object({
  faceIndex: z.number().int().nonnegative(),
  xmin: z.number().finite().min(0).max(1),
  ymin: z.number().finite().min(0).max(1),
  xmax: z.number().finite().min(0).max(1),
  ymax: z.number().finite().min(0).max(1),
  landmarkCount: z.number().int().nonnegative(),
  landmarkCoverage: z.number().finite().min(0).max(1),
  geometricPlausibility: z.enum(["AVAILABLE", "UNAVAILABLE", "INVALID"]),
  faceSizeRatio: z.number().finite().min(0).max(1),
});

export const FaceObservationSchema = z
  .object({
    schemaVersion: z.literal(FACE_SAMPLING_ENGINE_VERSION),
    observationId: z.string().trim().min(1),
    captureSequence: z.number().int().nonnegative(),
    requestedTimestampSec: z.number().finite().nonnegative(),
    actualTimestampSec: z.number().finite().nonnegative().nullable(),
    status: FaceObservationStatusSchema,
    processorStatus: FaceProcessorStatusSchema,
    frameWidth: z.number().int().positive(),
    frameHeight: z.number().int().positive(),
    detectedFaceCount: z.number().int().nonnegative(),
    faces: z.array(FaceGeometrySchema),
    failureReason: z.string().nullable(),
  })
  .superRefine((observation, context) => {
    if (observation.faces.length !== observation.detectedFaceCount) {
      context.addIssue({
        code: "custom",
        message: "Detected face count must match the face geometry array length.",
        path: ["detectedFaceCount"],
      });
    }
    if (observation.status === "FACE_AVAILABLE" && observation.detectedFaceCount !== 1) {
      context.addIssue({
        code: "custom",
        message: "FACE_AVAILABLE requires exactly one detected face.",
        path: ["status"],
      });
    }
    if (observation.status === "NO_FACE" && observation.detectedFaceCount !== 0) {
      context.addIssue({
        code: "custom",
        message: "NO_FACE requires a zero face count.",
        path: ["status"],
      });
    }
    if (observation.status === "MULTIPLE_FACES" && observation.detectedFaceCount < 2) {
      context.addIssue({
        code: "custom",
        message: "MULTIPLE_FACES requires at least two detected faces.",
        path: ["status"],
      });
    }
    if (observation.status === "INVALID_TIMESTAMP" && observation.actualTimestampSec !== null) {
      context.addIssue({
        code: "custom",
        message: "Invalid timestamps must keep the actual timestamp null.",
        path: ["actualTimestampSec"],
      });
    }
  });

export const FaceQualityConditionSchema = z.object({
  id: z.enum([
    "FACE_FRAME_DECODE",
    "TIMESTAMP_VALID",
    "FACE_DETECTED",
    "LANDMARKS_AVAILABLE",
    "LANDMARK_GEOMETRY",
    "SINGLE_FACE",
    "SAMPLE_COVERAGE",
  ]),
  status: z.enum(["PASS", "FAIL", "NOT_EVALUATED"]),
  description: z.string().trim().min(1),
  observed: z.string().nullable(),
});

export const FaceSamplingQualitySchema = z
  .object({
    status: z.enum(["AVAILABLE", "UNAVAILABLE", "INSUFFICIENT_QUALITY", "INCONCLUSIVE"]),
    configVersion: z.literal(FACE_SAMPLING_CONFIG_VERSION),
    successfulSampleFraction: z.number().finite().min(0).max(1).nullable(),
    faceVisibleSampleFraction: z.number().finite().min(0).max(1).nullable(),
    landmarkAvailableSampleFraction: z.number().finite().min(0).max(1).nullable(),
    validFaceGeometryFraction: z.number().finite().min(0).max(1).nullable(),
    multipleFaceSampleFraction: z.number().finite().min(0).max(1).nullable(),
    missingObservationCount: z.number().int().nonnegative(),
    timestampGapCount: z.number().int().nonnegative(),
    longestTimestampGapSec: z.number().finite().nonnegative().nullable(),
    faceSizeRatio: z.number().finite().min(0).max(1).nullable(),
    processorStatus: FaceProcessorStatusSchema,
    conditions: z.array(FaceQualityConditionSchema),
  })
  .superRefine((quality, context) => {
    if (
      quality.status === "UNAVAILABLE" &&
      quality.processorStatus !== "UNAVAILABLE" &&
      quality.processorStatus !== "FAILED" &&
      quality.processorStatus !== "CANCELLED"
    ) {
      context.addIssue({
        code: "custom",
        message: "Unavailable recording quality requires an unavailable or failed processor.",
        path: ["processorStatus"],
      });
    }
  });

export const FaceSamplingResultSchema = z.object({
  schemaVersion: z.literal(FACE_SAMPLING_ENGINE_VERSION),
  engineVersion: z.literal(FACE_SAMPLING_ENGINE_VERSION),
  modelVersion: z.literal(FACE_MODEL_VERSION),
  configVersion: z.literal(FACE_SAMPLING_CONFIG_VERSION),
  observations: z.array(FaceObservationSchema),
  quality: FaceSamplingQualitySchema,
});

export type FaceObservationStatus = z.infer<typeof FaceObservationStatusSchema>;
export type FaceProcessorStatus = z.infer<typeof FaceProcessorStatusSchema>;
export type FaceGeometry = z.infer<typeof FaceGeometrySchema>;
export type FaceObservation = z.infer<typeof FaceObservationSchema>;
export type FaceSamplingQuality = z.infer<typeof FaceSamplingQualitySchema>;
export type FaceSamplingResult = z.infer<typeof FaceSamplingResultSchema>;
