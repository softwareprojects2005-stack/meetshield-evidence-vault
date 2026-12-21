import { z } from "zod";

import {
  FACE_MODEL_VERSION,
  FACE_SAMPLING_CONFIG_VERSION,
  FACE_SAMPLING_ENGINE_VERSION,
  FaceObservationSchema,
  FaceSamplingResultSchema,
  type FaceObservation,
  type FaceObservationStatus,
  type FaceSamplingQuality,
  type FaceSamplingResult,
} from "@/lib/forensic/face-observation";

export const FACE_SAMPLE_COUNT = 14;
export const FACE_ANALYSIS_WIDTH = 640;
export const FACE_ANALYSIS_HEIGHT = 360;
export const FACE_PROVISIONAL_MIN_SUCCESSFUL_SAMPLE_FRACTION = 0.6;
export const FACE_PROVISIONAL_MIN_LANDMARK_COVERAGE = 0.8;

const EXPECTED_LANDMARK_COUNT = 478;

export function createUnavailableFaceObservation(params: {
  captureSequence: number;
  requestedTimestampSec: number;
  frameWidth: number;
  frameHeight: number;
  status: Extract<
    FaceObservationStatus,
    | "LANDMARKS_UNAVAILABLE"
    | "INVALID_TIMESTAMP"
    | "SAMPLING_FAILED"
    | "PROCESSING_UNAVAILABLE"
    | "CANCELLED"
  >;
  failureReason: string;
  processorStatus: "UNAVAILABLE" | "FAILED" | "CANCELLED";
}): FaceObservation {
  return FaceObservationSchema.parse({
    schemaVersion: FACE_SAMPLING_ENGINE_VERSION,
    observationId: `face-observation-${String(params.captureSequence + 1).padStart(3, "0")}`,
    captureSequence: params.captureSequence,
    requestedTimestampSec: params.requestedTimestampSec,
    actualTimestampSec: null,
    status: params.status,
    processorStatus: params.processorStatus,
    frameWidth: params.frameWidth,
    frameHeight: params.frameHeight,
    detectedFaceCount: 0,
    faces: [],
    failureReason: params.failureReason,
  });
}

export function aggregateFaceObservations(
  observations: FaceObservation[],
  processorStatus: "AVAILABLE" | "UNAVAILABLE" | "FAILED" | "CANCELLED",
): FaceSamplingQuality {
  if (
    processorStatus === "UNAVAILABLE" ||
    processorStatus === "FAILED" ||
    processorStatus === "CANCELLED"
  ) {
    return {
      status: "UNAVAILABLE",
      configVersion: FACE_SAMPLING_CONFIG_VERSION,
      successfulSampleFraction: null,
      faceVisibleSampleFraction: null,
      landmarkAvailableSampleFraction: null,
      validFaceGeometryFraction: null,
      multipleFaceSampleFraction: null,
      missingObservationCount: observations.length,
      timestampGapCount: 0,
      longestTimestampGapSec: null,
      faceSizeRatio: null,
      processorStatus,
      conditions: [
        {
          id: "FACE_FRAME_DECODE",
          status: "NOT_EVALUATED",
          description:
            "The face processor was unavailable and frame observations were not evaluated.",
          observed: null,
        },
      ],
    };
  }

  const successful = observations.filter(
    (observation) =>
      observation.status === "FACE_AVAILABLE" ||
      observation.status === "NO_FACE" ||
      observation.status === "MULTIPLE_FACES",
  ).length;
  const visible = observations.filter(
    (observation) =>
      observation.status === "FACE_AVAILABLE" || observation.status === "MULTIPLE_FACES",
  ).length;
  const landmarksAvailable = observations.filter((observation) =>
    observation.faces.some(
      (face) => face.geometricPlausibility !== "UNAVAILABLE" && face.landmarkCoverage > 0,
    ),
  ).length;
  const validGeometry = observations.filter(
    (observation) =>
      observation.faces.length > 0 &&
      observation.faces.every((face) => face.geometricPlausibility === "AVAILABLE"),
  ).length;
  const multipleFace = observations.filter(
    (observation) => observation.status === "MULTIPLE_FACES",
  ).length;
  const denominator = observations.length;
  const successfulFraction = denominator === 0 ? null : successful / denominator;
  const faceVisibleFraction = denominator === 0 ? null : visible / denominator;
  const landmarkFraction = denominator === 0 ? null : landmarksAvailable / denominator;
  const geometryFraction = denominator === 0 ? null : validGeometry / denominator;
  const multipleFraction = denominator === 0 ? null : multipleFace / denominator;
  const faceSizeRatios = observations.flatMap((observation) =>
    observation.faces.map((face) => face.faceSizeRatio),
  );
  const faceSizeRatio =
    faceSizeRatios.length === 0
      ? null
      : faceSizeRatios.reduce((sum, value) => sum + value, 0) / faceSizeRatios.length;

  const timestampedInOrder = observations
    .map((observation) => observation.actualTimestampSec)
    .filter((timestamp): timestamp is number => timestamp !== null);
  const timestamped = [...timestampedInOrder].sort((a, b) => a - b);
  const uniqueTimestamps = [...new Set(timestamped)];
  const gaps = uniqueTimestamps
    .slice(1)
    .map((timestamp, index) => timestamp - (uniqueTimestamps[index] ?? timestamp));
  const longestGap = gaps.length === 0 ? null : Math.max(...gaps);
  const missingCount = observations.filter(
    (observation) =>
      observation.status === "INVALID_TIMESTAMP" ||
      observation.status === "SAMPLING_FAILED" ||
      observation.status === "LANDMARKS_UNAVAILABLE" ||
      observation.status === "PROCESSING_UNAVAILABLE",
  ).length;
  const invalidTimestampCount = observations.filter(
    (observation) => observation.status === "INVALID_TIMESTAMP",
  ).length;
  const hasDuplicateTimestamps = uniqueTimestamps.length !== timestampedInOrder.length;
  const isNonMonotonic = timestampedInOrder.some(
    (timestamp, index) => index > 0 && timestamp <= (timestampedInOrder[index - 1] ?? timestamp),
  );
  const timestampsValid =
    timestampedInOrder.length > 0 &&
    invalidTimestampCount === 0 &&
    !hasDuplicateTimestamps &&
    !isNonMonotonic;
  const timestampGapCount = gaps.filter((gap) => gap > 0.001).length + invalidTimestampCount;

  const insufficient =
    successfulFraction === null ||
    successfulFraction < FACE_PROVISIONAL_MIN_SUCCESSFUL_SAMPLE_FRACTION ||
    landmarkFraction === null ||
    landmarkFraction < FACE_PROVISIONAL_MIN_LANDMARK_COVERAGE ||
    geometryFraction === null ||
    geometryFraction < FACE_PROVISIONAL_MIN_LANDMARK_COVERAGE ||
    multipleFace > 0 ||
    !timestampsValid;
  const status = insufficient ? "INSUFFICIENT_QUALITY" : "AVAILABLE";

  const conditions = [
    {
      id: "FACE_FRAME_DECODE" as const,
      status:
        successfulFraction !== null && successfulFraction > 0
          ? ("PASS" as const)
          : ("FAIL" as const),
      description: "At least one frame reached a face-presence or no-face observation state.",
      observed: successfulFraction === null ? null : `${successful} of ${denominator} observations`,
    },
    {
      id: "TIMESTAMP_VALID" as const,
      status: timestampsValid ? ("PASS" as const) : ("FAIL" as const),
      description: "Valid observed timestamps form continuous, ordered source-media positions.",
      observed: `${timestampGapCount} timestamp gaps; longest gap ${longestGap?.toFixed(3) ?? "null"} seconds`,
    },
    {
      id: "LANDMARKS_AVAILABLE" as const,
      status:
        landmarkFraction !== null && landmarkFraction >= FACE_PROVISIONAL_MIN_LANDMARK_COVERAGE
          ? ("PASS" as const)
          : ("FAIL" as const),
      description: "Landmark observations meet the provisional, unevaluated coverage threshold.",
      observed: landmarkFraction === null ? null : `${(landmarkFraction * 100).toFixed(1)}%`,
    },
    {
      id: "LANDMARK_GEOMETRY" as const,
      status:
        geometryFraction !== null && geometryFraction >= FACE_PROVISIONAL_MIN_LANDMARK_COVERAGE
          ? ("PASS" as const)
          : ("FAIL" as const),
      description: "Finite landmarks produced geometrically usable normalized boxes.",
      observed: geometryFraction === null ? null : `${(geometryFraction * 100).toFixed(1)}%`,
    },
    {
      id: "SINGLE_FACE" as const,
      status: multipleFace === 0 ? ("PASS" as const) : ("FAIL" as const),
      description:
        "The face-dependent foundation does not select or interpret a primary identity in multiple-face frames.",
      observed: `${multipleFace} of ${denominator} observations contained multiple faces`,
    },
    {
      id: "SAMPLE_COVERAGE" as const,
      status:
        successfulFraction !== null &&
        successfulFraction >= FACE_PROVISIONAL_MIN_SUCCESSFUL_SAMPLE_FRACTION
          ? ("PASS" as const)
          : ("FAIL" as const),
      description: "Successful observations meet the provisional coverage threshold.",
      observed: successfulFraction === null ? null : `${(successfulFraction * 100).toFixed(1)}%`,
    },
  ];

  return {
    status,
    configVersion: FACE_SAMPLING_CONFIG_VERSION,
    successfulSampleFraction: successfulFraction,
    faceVisibleSampleFraction: faceVisibleFraction,
    landmarkAvailableSampleFraction: landmarkFraction,
    validFaceGeometryFraction: geometryFraction,
    multipleFaceSampleFraction: multipleFraction,
    missingObservationCount: missingCount,
    timestampGapCount,
    longestTimestampGapSec: longestGap,
    faceSizeRatio,
    processorStatus,
    conditions,
  };
}

export function createFaceSamplingResult(
  observations: FaceObservation[],
  processorStatus: "AVAILABLE" | "UNAVAILABLE" | "FAILED" | "CANCELLED",
): FaceSamplingResult {
  return FaceSamplingResultSchema.parse({
    schemaVersion: FACE_SAMPLING_ENGINE_VERSION,
    engineVersion: FACE_SAMPLING_ENGINE_VERSION,
    modelVersion: FACE_MODEL_VERSION,
    configVersion: FACE_SAMPLING_CONFIG_VERSION,
    observations,
    quality: aggregateFaceObservations(observations, processorStatus),
  });
}

export function deriveLandmarkCoverage(landmarks: Array<{ x: number; y: number; z?: number }>): {
  landmarkCount: number;
  landmarkCoverage: number;
  geometricPlausibility: "AVAILABLE" | "UNAVAILABLE" | "INVALID";
} {
  const finite = landmarks.filter(
    (landmark) =>
      Number.isFinite(landmark.x) &&
      Number.isFinite(landmark.y) &&
      (landmark.z === undefined || Number.isFinite(landmark.z)),
  );
  const coverage = landmarks.length === 0 ? 0 : finite.length / EXPECTED_LANDMARK_COUNT;
  if (landmarks.length === 0) {
    return { landmarkCount: 0, landmarkCoverage: 0, geometricPlausibility: "UNAVAILABLE" };
  }
  if (coverage < 0.5) {
    return {
      landmarkCount: finite.length,
      landmarkCoverage: Math.min(1, coverage),
      geometricPlausibility: "INVALID",
    };
  }
  return {
    landmarkCount: finite.length,
    landmarkCoverage: Math.min(1, coverage),
    geometricPlausibility: "AVAILABLE",
  };
}
