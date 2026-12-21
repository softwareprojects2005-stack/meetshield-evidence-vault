import {
  EVIDENCE_SCHEMA_VERSION,
  EvidenceBundleSchema,
  EvidenceRecordSchema,
  type EvidenceBundle,
  type EvidenceRecord,
} from "@/lib/forensic/evidence-schema";
import {
  FACE_MODEL_VERSION,
  FACE_SAMPLING_CONFIG_VERSION,
  FACE_SAMPLING_ENGINE_VERSION,
  type FaceObservation,
  type FaceSamplingResult,
} from "@/lib/forensic/face-observation";

const VIDEO_TIME_BASE = {
  stream: "VIDEO" as const,
  clockId: "video-html-media-timeline",
  origin: "HTML_MEDIA_TIMELINE" as const,
  description: "HTML video element timeline; requested and post-seek timestamps remain distinct.",
};

function evidenceStatusFromQuality(
  qualityStatus: FaceSamplingResult["quality"]["status"],
): "AVAILABLE" | "UNAVAILABLE" | "INSUFFICIENT_QUALITY" | "INCONCLUSIVE" {
  if (qualityStatus === "AVAILABLE") return "AVAILABLE";
  if (qualityStatus === "UNAVAILABLE") return "UNAVAILABLE";
  if (qualityStatus === "INSUFFICIENT_QUALITY") return "INSUFFICIENT_QUALITY";
  return "INCONCLUSIVE";
}

function unassessedConditions(conditions: Array<{ id: string; description: string }>) {
  return conditions.map((condition) => ({
    id: condition.id,
    status: "NOT_EVALUATED" as const,
    description: condition.description,
    observed: null,
  }));
}

export function adaptFaceSamplingToEvidence(result: FaceSamplingResult): EvidenceRecord[] {
  const isCancelled =
    result.quality.processorStatus === "CANCELLED" ||
    result.observations.some((observation) => observation.status === "CANCELLED");
  const baseStatus = isCancelled ? "UNAVAILABLE" : evidenceStatusFromQuality(result.quality.status);
  const baseQualityConditions = result.quality.conditions.map((condition) => ({
    id: condition.id,
    status: condition.status,
    description: condition.description,
    observed: condition.observed,
  }));
  const hasFailedCondition = baseQualityConditions.some((condition) => condition.status === "FAIL");
  const actualTimestamps = result.observations
    .map((observation) => observation.actualTimestampSec)
    .filter((timestamp): timestamp is number => timestamp !== null);
  const requestedTimestamps = result.observations.map(
    (observation) => observation.requestedTimestampSec,
  );
  const startSec = actualTimestamps.length === 0 ? null : Math.min(...actualTimestamps);
  const endSec = actualTimestamps.length === 0 ? null : Math.max(...actualTimestamps);
  const requestedStartSec =
    requestedTimestamps.length === 0 ? undefined : Math.min(...requestedTimestamps);
  const requestedEndSec =
    requestedTimestamps.length === 0 ? undefined : Math.max(...requestedTimestamps);

  const measurements = [
    ["face_sample_coverage_fraction", result.quality.successfulSampleFraction, "fraction"],
    ["face_visible_sample_fraction", result.quality.faceVisibleSampleFraction, "fraction"],
    [
      "landmark_available_sample_fraction",
      result.quality.landmarkAvailableSampleFraction,
      "fraction",
    ],
    ["valid_face_geometry_fraction", result.quality.validFaceGeometryFraction, "fraction"],
    ["multiple_face_sample_fraction", result.quality.multipleFaceSampleFraction, "fraction"],
    ["sampling_gap_count", result.quality.timestampGapCount, "count"],
    ["face_size_ratio", result.quality.faceSizeRatio, "normalized_area_fraction"],
  ] as const;

  return measurements.map(([metric, rawValue, unit], index) => {
    const value = isCancelled ? null : rawValue;
    const recordStatus =
      baseStatus === "UNAVAILABLE" || (baseStatus === "AVAILABLE" && value === null)
        ? "UNAVAILABLE"
        : baseStatus;

    const qualityStatus =
      recordStatus === "UNAVAILABLE"
        ? "UNASSESSED"
        : hasFailedCondition || recordStatus === "INSUFFICIENT_QUALITY"
          ? "FAIL"
          : recordStatus === "INCONCLUSIVE"
            ? "LIMITED"
            : "PASS";

    const qualityConditions =
      qualityStatus === "UNASSESSED"
        ? unassessedConditions(baseQualityConditions)
        : baseQualityConditions;

    const sourceInterval =
      isCancelled || startSec === null || endSec === null
        ? null
        : {
            timeBase: VIDEO_TIME_BASE,
            startSec,
            endSec,
            ...(requestedStartSec !== undefined ? { requestedStartSec } : {}),
            ...(requestedEndSec !== undefined ? { requestedEndSec } : {}),
          };

    return EvidenceRecordSchema.parse({
      schemaVersion: EVIDENCE_SCHEMA_VERSION,
      id: `face-quality-${String(index + 1).padStart(3, "0")}`,
      branch: "MEDIA_QUALITY",
      category: "face_sampling_quality",
      status: recordStatus,
      measurement: {
        metric,
        value: recordStatus === "UNAVAILABLE" ? null : value,
        unit,
      },
      sourceInterval,
      quality: {
        status: qualityStatus,
        conditions: qualityConditions,
        summary: isCancelled
          ? "Face sampling was cancelled and did not produce complete quality evidence."
          : recordStatus === "AVAILABLE"
            ? "Face-sampling quality observations passed the provisional local checks."
            : "Face-sampling quality did not produce fully available evidence.",
      },
      uncertainty: {
        kind: "NOT_QUANTIFIED",
        lowerBound: null,
        upperBound: null,
        unit: null,
        intervalCoverage: null,
        explanation:
          recordStatus === "UNAVAILABLE" || recordStatus === "INSUFFICIENT_QUALITY"
            ? "No reliable empirical uncertainty estimate is available and the measurement abstains."
            : "No independent empirical uncertainty estimate is available.",
      },
      method: {
        id: "google-mediapipe-face-landmarker",
        version: FACE_MODEL_VERSION,
        evaluationStatus: "EXPERIMENTAL",
        evaluationReference: null,
      },
      engine: {
        id: "meetshield-face-sampler",
        version: FACE_SAMPLING_ENGINE_VERSION,
      },
      preprocessing: {
        id: "bounded-face-frame-sampling",
        version: FACE_SAMPLING_CONFIG_VERSION,
        configuration: {
          maxWidth: 640,
          maxHeight: 360,
          sampleCount: result.observations.length,
          requestedStartSec: requestedStartSec ?? null,
          requestedEndSec: requestedEndSec ?? null,
          processorStatus: result.quality.processorStatus,
        },
      },
      explanation: {
        templateId: "face.quality.unsupported.v1",
        summary: isCancelled
          ? "Face sampling was cancelled; partial quality observations were rejected."
          : "Face sampling provides technical quality observations only.",
        limitations: [
          "Face presence is not identity.",
          "Face quality observations are not evidence of manipulation.",
          "Provisional thresholds have not been independently evaluated.",
        ],
      },
    });
  });
}

function pointEvidenceStatus(
  observation: FaceObservation,
): "AVAILABLE" | "UNAVAILABLE" | "INSUFFICIENT_QUALITY" | "INCONCLUSIVE" {
  switch (observation.status) {
    case "FACE_AVAILABLE": {
      if (observation.actualTimestampSec === null) return "INSUFFICIENT_QUALITY";
      const primary = observation.faces[0];
      if (
        !primary ||
        primary.geometricPlausibility !== "AVAILABLE" ||
        primary.landmarkCoverage <= 0
      ) {
        return "INSUFFICIENT_QUALITY";
      }
      return "AVAILABLE";
    }
    case "NO_FACE":
      return observation.actualTimestampSec === null ? "INSUFFICIENT_QUALITY" : "AVAILABLE";
    case "MULTIPLE_FACES":
      return "INCONCLUSIVE";
    case "LANDMARKS_UNAVAILABLE":
    case "PROCESSING_UNAVAILABLE":
    case "CANCELLED":
      return "UNAVAILABLE";
    case "INVALID_TIMESTAMP":
    case "SAMPLING_FAILED":
      return "INSUFFICIENT_QUALITY";
  }
}

function observationExplanation(
  observation: FaceObservation,
  status: ReturnType<typeof pointEvidenceStatus>,
): string {
  switch (observation.status) {
    case "FACE_AVAILABLE":
      return status === "AVAILABLE"
        ? "A single face observation was recorded at the sampled frame; this is not identity or authenticity evidence."
        : "A single face was detected, but landmark geometry did not meet technical quality checks.";
    case "NO_FACE":
      return "The sampled frame returned no detected face; this is not evidence of manipulation.";
    case "MULTIPLE_FACES":
      return "Multiple faces were detected; no primary identity or speaker was selected.";
    case "LANDMARKS_UNAVAILABLE":
      return "Face landmark availability could not be established for this frame.";
    case "PROCESSING_UNAVAILABLE":
      return "The face processor was unavailable.";
    case "CANCELLED":
      return "Sampling was cancelled and did not produce complete evidence.";
    case "INVALID_TIMESTAMP":
      return "The post-seek timestamp was invalid or duplicated.";
    case "SAMPLING_FAILED":
      return "Frame processing failed and no complete observation is available.";
  }
}

export function adaptFaceObservationToEvidence(
  observation: FaceObservation,
  options?: { cancelledRun?: boolean; recordIdOverride?: string },
): EvidenceRecord {
  const cancelledRun = options?.cancelledRun ?? false;
  const effectiveStatus = cancelledRun ? "UNAVAILABLE" : pointEvidenceStatus(observation);
  const actualTimestamp = cancelledRun ? null : observation.actualTimestampSec;
  const isNoFace = !cancelledRun && observation.status === "NO_FACE";
  const isFaceAvailable = !cancelledRun && observation.status === "FACE_AVAILABLE";
  const isMultipleFaces = !cancelledRun && observation.status === "MULTIPLE_FACES";
  const faceCountAvailable = isNoFace || isFaceAvailable || isMultipleFaces;

  const qualityStatus =
    effectiveStatus === "AVAILABLE"
      ? "PASS"
      : effectiveStatus === "UNAVAILABLE"
        ? "UNASSESSED"
        : "FAIL";

  const timestampConditionStatus =
    qualityStatus === "UNASSESSED"
      ? ("NOT_EVALUATED" as const)
      : observation.status === "INVALID_TIMESTAMP" || actualTimestamp === null
        ? ("FAIL" as const)
        : ("PASS" as const);

  const frameDecodeConditionStatus =
    qualityStatus === "UNASSESSED"
      ? ("NOT_EVALUATED" as const)
      : observation.status === "SAMPLING_FAILED"
        ? ("FAIL" as const)
        : ("PASS" as const);

  const qualityConditions: Array<{
    id: string;
    status: "PASS" | "FAIL" | "NOT_EVALUATED";
    description: string;
    observed: string | null;
  }> = [
    {
      id: "TIMESTAMP_VALID",
      status: timestampConditionStatus,
      description: "The observation has a valid post-seek video timestamp.",
      observed:
        qualityStatus === "UNASSESSED" || actualTimestamp === null
          ? null
          : `${actualTimestamp.toFixed(3)} seconds from the HTML video timeline`,
    },
    {
      id: "FACE_FRAME_DECODE",
      status: frameDecodeConditionStatus,
      description: "The frame produced a usable face-observation state.",
      observed: qualityStatus === "UNASSESSED" ? null : observation.status,
    },
  ];

  if (isMultipleFaces) {
    qualityConditions.push({
      id: "SINGLE_FACE",
      status: "FAIL",
      description:
        "Multiple faces were present; the foundation does not select or track a primary identity.",
      observed: `${observation.detectedFaceCount} faces`,
    });
  }

  if (isFaceAvailable && effectiveStatus === "INSUFFICIENT_QUALITY") {
    qualityConditions.push({
      id: "LANDMARK_GEOMETRY",
      status: "FAIL",
      description: "Detected face landmarks failed finite geometry plausibility checks.",
      observed: observation.faces[0]?.geometricPlausibility ?? "UNAVAILABLE",
    });
  }

  const measurementValue =
    effectiveStatus === "UNAVAILABLE" || !faceCountAvailable
      ? null
      : isNoFace
        ? 0
        : isFaceAvailable
          ? 1
          : observation.detectedFaceCount;

  const sourceInterval =
    actualTimestamp === null
      ? null
      : {
          timeBase: VIDEO_TIME_BASE,
          startSec: actualTimestamp,
          endSec: actualTimestamp,
          requestedStartSec: observation.requestedTimestampSec,
          requestedEndSec: observation.requestedTimestampSec,
        };

  const primaryFace = observation.faces[0];
  const summary = cancelledRun
    ? "Sampling was cancelled; partial frame observation was rejected and provides no complete evidence."
    : observationExplanation(observation, effectiveStatus);

  return EvidenceRecordSchema.parse({
    schemaVersion: EVIDENCE_SCHEMA_VERSION,
    id:
      options?.recordIdOverride ??
      `face-observation-${String(observation.captureSequence + 1).padStart(3, "0")}`,
    branch: "FACE_MOTION",
    category: cancelledRun
      ? "face_observation.cancelled"
      : `face_observation.${observation.status.toLowerCase()}`,
    status: effectiveStatus,
    measurement: {
      metric: "detected_face_count",
      value: measurementValue,
      unit: "faces",
    },
    sourceInterval,
    quality: {
      status: qualityStatus,
      conditions: qualityConditions,
      summary:
        effectiveStatus === "AVAILABLE"
          ? "A complete face-observation state was produced."
          : "Face-observation evidence could not support complete interpretation.",
    },
    uncertainty: {
      kind: "NOT_QUANTIFIED",
      lowerBound: null,
      upperBound: null,
      unit: null,
      intervalCoverage: null,
      explanation:
        effectiveStatus === "UNAVAILABLE" || effectiveStatus === "INSUFFICIENT_QUALITY"
          ? "No reliable uncertainty estimate is available and the observation abstains."
          : "No independent empirical uncertainty estimate is available.",
    },
    method: {
      id: "google-mediapipe-face-landmarker",
      version: FACE_MODEL_VERSION,
      evaluationStatus: "EXPERIMENTAL",
      evaluationReference: null,
    },
    engine: {
      id: "meetshield-face-sampler",
      version: FACE_SAMPLING_ENGINE_VERSION,
    },
    preprocessing: {
      id: "bounded-face-frame-sampling",
      version: FACE_SAMPLING_CONFIG_VERSION,
      configuration: {
        maxWidth: 640,
        maxHeight: 360,
        captureSequence: observation.captureSequence,
        frameWidth: observation.frameWidth,
        frameHeight: observation.frameHeight,
        processorStatus: cancelledRun ? "CANCELLED" : observation.processorStatus,
        actualTimestampSec: actualTimestamp,
        requestedTimestampSec: observation.requestedTimestampSec,
        landmarkCoverage: primaryFace ? primaryFace.landmarkCoverage : null,
        faceSizeRatio: primaryFace ? primaryFace.faceSizeRatio : null,
        failureReason: observation.failureReason,
      },
    },
    explanation: {
      templateId: "face.observation.status.v1",
      summary,
      limitations: [
        "Face presence is not identity.",
        "No-face is not evidence of manipulation.",
        "This observation has not been independently scientifically evaluated.",
      ],
    },
  });
}

export function createFaceEvidenceBundle(result: FaceSamplingResult): EvidenceBundle {
  const isCancelled =
    result.quality.processorStatus === "CANCELLED" ||
    result.observations.some((observation) => observation.status === "CANCELLED");

  const usedIds = new Set<string>();
  const observationRecords = result.observations.map((observation, index) => {
    const preferredId = `face-observation-${String(observation.captureSequence + 1).padStart(3, "0")}`;
    const uniqueId = usedIds.has(preferredId)
      ? `face-observation-${String(index + 1).padStart(3, "0")}-${observation.observationId}`
      : preferredId;
    usedIds.add(uniqueId);
    return adaptFaceObservationToEvidence(observation, {
      cancelledRun: isCancelled,
      recordIdOverride: uniqueId,
    });
  });

  const aggregateRecords = adaptFaceSamplingToEvidence(result);
  const evidence = [...observationRecords, ...aggregateRecords];
  const allEvidenceIds = evidence.map(({ id }) => id);

  const abstained =
    isCancelled ||
    result.quality.status === "UNAVAILABLE" ||
    result.quality.status === "INSUFFICIENT_QUALITY" ||
    result.quality.status === "INCONCLUSIVE";

  const abstentionReasons: string[] = [];
  if (isCancelled) {
    abstentionReasons.push(
      "Sampling was cancelled; partial observations were rejected and no complete evidence was produced.",
    );
  } else if (result.quality.status === "UNAVAILABLE") {
    abstentionReasons.push("The face processor was unavailable.");
  } else if (abstained) {
    if ((result.quality.multipleFaceSampleFraction ?? 0) > 0) {
      abstentionReasons.push(
        "Multiple faces were detected; primary speaker identity is unresolved.",
      );
    }
    if (result.quality.missingObservationCount > 0 || result.observations.length === 0) {
      abstentionReasons.push("Sampling coverage was incomplete or missing observations occurred.");
    }
    if (abstentionReasons.length === 0) {
      abstentionReasons.push(
        "Sampling coverage or landmark quality did not meet provisional thresholds.",
      );
    }
  }

  const ruleTraces = abstained
    ? [
        {
          schemaVersion: EVIDENCE_SCHEMA_VERSION,
          id: "face-evidence-abstention",
          ruleId: "face-quality-abstention",
          ruleVersion: "1",
          inputEvidenceIds: allEvidenceIds,
          conditions: [
            {
              id: "face-quality-suitable",
              description: "The face observations meet complete, sufficient quality.",
              evaluation: "FALSE" as const,
              evidenceIds: allEvidenceIds,
            },
          ],
          outcome: "ABSTAINED" as const,
          explanation:
            "Face evidence abstains because processor availability, cancellation, or sampling quality was not sufficient.",
          abstentionReasons,
          conflictingEvidenceIds: [],
        },
      ]
    : [
        {
          schemaVersion: EVIDENCE_SCHEMA_VERSION,
          id: "face-quality-gate-satisfied",
          ruleId: "face-quality-gate",
          ruleVersion: "1",
          inputEvidenceIds: allEvidenceIds,
          conditions: [
            {
              id: "face-quality-suitable",
              description: "Provisional local face-sampling quality conditions passed.",
              evaluation: "TRUE" as const,
              evidenceIds: allEvidenceIds,
            },
          ],
          outcome: "SATISFIED" as const,
          explanation:
            "Provisional local face-sampling coverage and landmark geometry conditions passed; this is not identity, synchronization, or authenticity evidence.",
          abstentionReasons: [],
          conflictingEvidenceIds: [],
        },
      ];

  return EvidenceBundleSchema.parse({
    schemaVersion: EVIDENCE_SCHEMA_VERSION,
    evidence,
    ruleTraces,
  });
}
