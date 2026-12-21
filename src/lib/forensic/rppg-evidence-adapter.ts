import {
  EVIDENCE_SCHEMA_VERSION,
  EvidenceBundleSchema,
  EvidenceRecordSchema,
  type EvidenceBundle,
  type EvidenceRecord,
} from "@/lib/forensic/evidence-schema";
import {
  RPPG_ACQUISITION_CONFIG_VERSION,
  RPPG_ACQUISITION_ENGINE_VERSION,
  RPPG_TARGET_RATE_HZ,
  type RppgChannelObservation,
  type RppgAcquisitionResult,
} from "@/lib/forensic/rppg-observation";
import { RPPG_SPATIAL_STABILITY_VERSION } from "@/lib/forensic/rppg-spatial-stability";

const VIDEO_TIME_BASE = {
  stream: "VIDEO" as const,
  clockId: "video-html-media-timeline",
  origin: "HTML_MEDIA_TIMELINE" as const,
  description: "HTML video element timeline; values use post-seek currentTime, not container PTS.",
};

export function createRppgEvidenceBundle(result: RppgAcquisitionResult): EvidenceBundle {
  const validTimestamps = result.observations
    .filter((observation) => observation.valid && observation.actualTimestampSec !== null)
    .map((observation) => observation.actualTimestampSec as number);
  const requestedTimestamps = result.observations.map(
    (observation) => observation.requestedTimestampSec,
  );
  const sourceInterval =
    validTimestamps.length === 0
      ? null
      : {
          timeBase: VIDEO_TIME_BASE,
          startSec: Math.min(...validTimestamps),
          endSec: Math.max(...validTimestamps),
          requestedStartSec:
            requestedTimestamps.length === 0 ? undefined : Math.min(...requestedTimestamps),
          requestedEndSec:
            requestedTimestamps.length === 0 ? undefined : Math.max(...requestedTimestamps),
        };
  const sampledTimestamps = result.observations
    .map((observation) => observation.actualTimestampSec)
    .filter((timestamp): timestamp is number => timestamp !== null);
  const spatialSourceInterval =
    sampledTimestamps.length === 0
      ? null
      : {
          timeBase: VIDEO_TIME_BASE,
          startSec: Math.min(...sampledTimestamps),
          endSec: Math.max(...sampledTimestamps),
          requestedStartSec:
            requestedTimestamps.length === 0 ? undefined : Math.min(...requestedTimestamps),
          requestedEndSec:
            requestedTimestamps.length === 0 ? undefined : Math.max(...requestedTimestamps),
        };

  const recordStatus =
    result.quality.status === "AVAILABLE"
      ? ("AVAILABLE" as const)
      : result.quality.status === "AVAILABLE_WITH_LIMITATIONS"
        ? ("INCONCLUSIVE" as const)
        : result.quality.status === "INSUFFICIENT_QUALITY"
          ? ("INSUFFICIENT_QUALITY" as const)
          : ("UNAVAILABLE" as const);
  const qualityConditions = result.quality.conditions.map((condition) => ({
    id: condition.id,
    status: condition.status,
    description: condition.description,
    observed: condition.observed,
  }));
  const qualityStatus =
    recordStatus === "UNAVAILABLE"
      ? ("UNASSESSED" as const)
      : qualityConditions.some((condition) => condition.status === "FAIL")
        ? ("FAIL" as const)
        : recordStatus === "INSUFFICIENT_QUALITY"
          ? ("FAIL" as const)
          : recordStatus === "INCONCLUSIVE"
            ? ("LIMITED" as const)
            : ("PASS" as const);

  const measurements = [
    [
      "rppg_valid_frame_fraction",
      result.quality.validFrameFraction,
      "fraction",
      "Valid optical acquisition frames divided by all attempted temporal frames.",
      "ACQUISITION",
    ],
    [
      "rppg_usable_duration",
      result.quality.usableDurationSec,
      "seconds",
      "Actual span between distinct valid post-seek timestamps.",
      "ACQUISITION",
    ],
    [
      "rppg_effective_sampling_rate",
      result.quality.effectiveSampleRateHz,
      "Hz",
      "Inverse of median observed interval between distinct valid timestamps.",
      "ACQUISITION",
    ],
    [
      "rppg_median_sampling_interval",
      result.quality.medianIntervalSec,
      "seconds",
      "Median measured interval between valid optical observations.",
      "ACQUISITION",
    ],
    [
      "rppg_roi_pixel_coverage",
      result.quality.roiPixelCoverageFraction,
      "fraction",
      "Median usable-pixel fraction for candidate ROI observations.",
      "ACQUISITION",
    ],
    [
      "rppg_spatial_valid_sample_fraction",
      result.spatialStability.validSampleFraction,
      "fraction",
      "Frames with valid normalized face-box-derived candidate ROI geometry divided by attempted frames.",
      "SPATIAL",
    ],
    [
      "rppg_spatial_no_face_frame_count",
      result.spatialStability.noFaceCount,
      "frames",
      "Acquisition frames where no face was detected.",
      "SPATIAL",
    ],
    [
      "rppg_spatial_multiple_face_frame_count",
      result.spatialStability.multipleFaceCount,
      "frames",
      "Acquisition frames with multiple faces; no subject was selected.",
      "SPATIAL",
    ],
    [
      "rppg_spatial_invalid_geometry_frame_count",
      result.spatialStability.invalidGeometryCount,
      "frames",
      "Acquisition frames without valid normalized candidate ROI geometry.",
      "SPATIAL",
    ],
    [
      "rppg_spatial_invalid_sequence_frame_count",
      result.spatialStability.invalidSequenceCount,
      "frames",
      "Acquisition frames with duplicate, out-of-order, or mismatched capture sequence values.",
      "SPATIAL",
    ],
    [
      "rppg_spatial_invalid_timestamp_frame_count",
      result.spatialStability.invalidTimestampCount,
      "frames",
      "Acquisition frames with invalid, duplicate, or non-increasing timestamps.",
      "SPATIAL",
    ],
    [
      "rppg_spatial_roi_switch_count",
      result.spatialStability.regionSwitchCount,
      "switches",
      "Adjacent valid frames where the acquisition selected a different candidate ROI.",
      "SPATIAL",
    ],
    [
      "rppg_spatial_forehead_candidate_frames",
      result.spatialStability.regions.FOREHEAD.candidateFrameCount,
      "frames",
      "Frames with valid normalized forehead candidate geometry.",
      "SPATIAL",
    ],
    [
      "rppg_spatial_forehead_selected_frames",
      result.spatialStability.regions.FOREHEAD.selectedFrameCount,
      "frames",
      "Frames where the forehead candidate was selected for optical extraction.",
      "SPATIAL",
    ],
    [
      "rppg_spatial_forehead_mean_displacement",
      result.spatialStability.regions.FOREHEAD.meanConsecutiveDisplacementRoiDiagonals,
      "ROI diagonals",
      "Mean adjacent-frame forehead candidate center displacement, normalized by the preceding ROI diagonal.",
      "SPATIAL",
    ],
    [
      "rppg_spatial_forehead_maximum_displacement",
      result.spatialStability.regions.FOREHEAD.maximumConsecutiveDisplacementRoiDiagonals,
      "ROI diagonals",
      "Maximum adjacent-frame forehead candidate center displacement, normalized by the preceding ROI diagonal.",
      "SPATIAL",
    ],
    [
      "rppg_spatial_forehead_maximum_cumulative_displacement",
      result.spatialStability.regions.FOREHEAD.maximumCumulativeDisplacementRoiDiagonals,
      "ROI diagonals",
      "Maximum forehead candidate center displacement from its first valid frame, normalized by the initial ROI diagonal.",
      "SPATIAL",
    ],
    [
      "rppg_spatial_forehead_maximum_relative_size_change_fraction",
      result.spatialStability.regions.FOREHEAD.maximumRelativeSizeChangeFraction,
      "fraction",
      "Maximum adjacent-frame forehead candidate ROI width or height change relative to the preceding ROI.",
      "SPATIAL",
    ],
    [
      "rppg_spatial_forehead_nonoverlapping_transitions",
      result.spatialStability.regions.FOREHEAD.nonOverlappingConsecutiveCount,
      "transitions",
      "Adjacent forehead candidate ROI pairs with no geometric overlap.",
      "SPATIAL",
    ],
    [
      "rppg_spatial_forehead_nonoverlapping_from_initial_count",
      result.spatialStability.regions.FOREHEAD.nonOverlappingFromInitialCount,
      "frames",
      "Forehead candidate frames with no overlap against the first valid forehead candidate.",
      "SPATIAL",
    ],
    [
      "rppg_spatial_cheek_candidate_frames",
      result.spatialStability.regions.CHEEK.candidateFrameCount,
      "frames",
      "Frames with valid normalized cheek candidate geometry.",
      "SPATIAL",
    ],
    [
      "rppg_spatial_cheek_selected_frames",
      result.spatialStability.regions.CHEEK.selectedFrameCount,
      "frames",
      "Frames where the cheek candidate was selected for optical extraction.",
      "SPATIAL",
    ],
    [
      "rppg_spatial_cheek_mean_displacement",
      result.spatialStability.regions.CHEEK.meanConsecutiveDisplacementRoiDiagonals,
      "ROI diagonals",
      "Mean adjacent-frame cheek candidate center displacement, normalized by the preceding ROI diagonal.",
      "SPATIAL",
    ],
    [
      "rppg_spatial_cheek_maximum_displacement",
      result.spatialStability.regions.CHEEK.maximumConsecutiveDisplacementRoiDiagonals,
      "ROI diagonals",
      "Maximum adjacent-frame cheek candidate center displacement, normalized by the preceding ROI diagonal.",
      "SPATIAL",
    ],
    [
      "rppg_spatial_cheek_maximum_cumulative_displacement",
      result.spatialStability.regions.CHEEK.maximumCumulativeDisplacementRoiDiagonals,
      "ROI diagonals",
      "Maximum cheek candidate center displacement from its first valid frame, normalized by the initial ROI diagonal.",
      "SPATIAL",
    ],
    [
      "rppg_spatial_cheek_maximum_relative_size_change_fraction",
      result.spatialStability.regions.CHEEK.maximumRelativeSizeChangeFraction,
      "fraction",
      "Maximum adjacent-frame cheek candidate ROI width or height change relative to the preceding ROI.",
      "SPATIAL",
    ],
    [
      "rppg_spatial_cheek_nonoverlapping_transitions",
      result.spatialStability.regions.CHEEK.nonOverlappingConsecutiveCount,
      "transitions",
      "Adjacent cheek candidate ROI pairs with no geometric overlap.",
      "SPATIAL",
    ],
    [
      "rppg_spatial_cheek_nonoverlapping_from_initial_count",
      result.spatialStability.regions.CHEEK.nonOverlappingFromInitialCount,
      "frames",
      "Cheek candidate frames with no overlap against the first valid cheek candidate.",
      "SPATIAL",
    ],
  ] as const;

  const spatialRecordStatus =
    result.spatialStability.status === "AVAILABLE"
      ? ("AVAILABLE" as const)
      : result.spatialStability.status === "AVAILABLE_WITH_LIMITATIONS"
        ? ("INCONCLUSIVE" as const)
        : result.spatialStability.status === "INSUFFICIENT_QUALITY"
          ? ("INSUFFICIENT_QUALITY" as const)
          : ("UNAVAILABLE" as const);
  const spatialQualityConditions = result.spatialStability.conditions.map((condition) => ({
    id: condition.id,
    status: condition.status,
    description: condition.description,
    observed: condition.observed,
  }));
  const aggregateEvidence = measurements.map(
    ([metric, value, unit, summary, scope], index): EvidenceRecord => {
      const currentStatus = scope === "SPATIAL" ? spatialRecordStatus : recordStatus;
      const currentConditions = scope === "SPATIAL" ? spatialQualityConditions : qualityConditions;
      const currentQualityStatus =
        currentStatus === "UNAVAILABLE"
          ? ("UNASSESSED" as const)
          : scope === "SPATIAL"
            ? spatialRecordStatus === "INSUFFICIENT_QUALITY" ||
              currentConditions.some((condition) => condition.status === "FAIL")
              ? ("FAIL" as const)
              : spatialRecordStatus === "INCONCLUSIVE" ||
                  currentConditions.some((condition) => condition.status === "NOT_EVALUATED")
                ? ("LIMITED" as const)
                : ("PASS" as const)
            : qualityStatus;
      const measurementAvailable =
        currentStatus === "AVAILABLE" || currentStatus === "INCONCLUSIVE";
      const metricStatus =
        currentStatus === "INSUFFICIENT_QUALITY"
          ? ("INSUFFICIENT_QUALITY" as const)
          : currentStatus === "UNAVAILABLE" || (measurementAvailable && value === null)
            ? ("UNAVAILABLE" as const)
            : currentStatus;
      const metricValue =
        metricStatus === "UNAVAILABLE" || currentStatus === "UNAVAILABLE" ? null : value;
      return EvidenceRecordSchema.parse({
        schemaVersion: EVIDENCE_SCHEMA_VERSION,
        id:
          scope === "SPATIAL"
            ? `rppg-spatial-${String(index - 4).padStart(3, "0")}`
            : `rppg-acquisition-${String(index + 1).padStart(3, "0")}`,
        branch: "RPPG",
        category: scope === "SPATIAL" ? "rppg_spatial_stability" : "rppg_optical_acquisition",
        status: metricStatus,
        measurement: {
          metric,
          value: metricValue,
          unit,
        },
        sourceInterval: scope === "SPATIAL" ? spatialSourceInterval : sourceInterval,
        quality: {
          status: currentQualityStatus,
          conditions:
            currentStatus === "UNAVAILABLE"
              ? currentConditions.map((condition) => ({
                  id: condition.id,
                  status: "NOT_EVALUATED" as const,
                  description: condition.description,
                  observed: null,
                }))
              : currentConditions,
          summary,
        },
        uncertainty: {
          kind: "NOT_QUANTIFIED",
          lowerBound: null,
          upperBound: null,
          unit: null,
          intervalCoverage: null,
          explanation:
            "No independently evaluated uncertainty or physiological measurement confidence is available.",
        },
        method: {
          id:
            scope === "SPATIAL"
              ? "browser-local-rppg-spatial-assessment"
              : "browser-local-rppg-acquisition",
          version:
            scope === "SPATIAL" ? RPPG_SPATIAL_STABILITY_VERSION : RPPG_ACQUISITION_ENGINE_VERSION,
          evaluationStatus: "EXPERIMENTAL",
          evaluationReference: null,
        },
        engine: {
          id: scope === "SPATIAL" ? "meetshield-rppg-spatial-assessor" : "meetshield-rppg-acquirer",
          version:
            scope === "SPATIAL" ? RPPG_SPATIAL_STABILITY_VERSION : RPPG_ACQUISITION_ENGINE_VERSION,
        },
        preprocessing: {
          id:
            scope === "SPATIAL"
              ? "normalized-face-box-roi-geometry"
              : "bounded-video-roi-acquisition",
          version:
            scope === "SPATIAL" ? RPPG_SPATIAL_STABILITY_VERSION : RPPG_ACQUISITION_CONFIG_VERSION,
          configuration: {
            nominalSampleRateHz: RPPG_TARGET_RATE_HZ,
            maxFrameCount: 1200,
            targetCanvasWidth: 320,
            targetCanvasHeight: 180,
            roiKinds: "FOREHEAD,CHEEK",
            processorStatus: result.processorStatus,
          },
        },
        explanation: {
          templateId:
            scope === "SPATIAL"
              ? "rppg.spatial-stability.experimental.v1"
              : "rppg.acquisition.experimental.v1",
          summary:
            scope === "SPATIAL"
              ? "Aggregate normalized candidate-ROI geometry was measured; no per-frame coordinates were retained."
              : metricStatus === "AVAILABLE"
                ? "Temporal facial RGB observations were acquired for optical research; no physiological estimate was made."
                : "Optical acquisition did not reach a fully available state.",
          limitations: [
            ...(scope === "SPATIAL"
              ? result.spatialStability.limitations
              : [
                  "Actual post-seek timestamps preserve the HTML media timeline and do not establish container PTS.",
                  "RGB observations are not a validated rPPG signal.",
                  "No pulse, heart-rate, SpO2, blood-pressure or manipulation result is produced.",
                ]),
            ...result.limitations,
          ],
        },
      });
    },
  );

  const frameEvidence = result.observations.map((observation, index): EvidenceRecord => {
    const evaluated = result.processorStatus === "AVAILABLE";
    const status = !evaluated
      ? ("UNAVAILABLE" as const)
      : observation.valid
        ? ("AVAILABLE" as const)
        : ("INSUFFICIENT_QUALITY" as const);
    const frameTimeInterval =
      observation.actualTimestampSec === null
        ? null
        : {
            timeBase: VIDEO_TIME_BASE,
            startSec: observation.actualTimestampSec,
            endSec: observation.actualTimestampSec,
            requestedStartSec: observation.requestedTimestampSec,
            requestedEndSec: observation.requestedTimestampSec,
          };
    return createFrameEvidenceRecord(observation, index, status, frameTimeInterval);
  });
  const evidence = [...aggregateEvidence, ...frameEvidence];

  const acquisitionEvidence = evidence.filter(
    (record) =>
      record.category === "rppg_optical_acquisition" ||
      record.category === "rppg_acquisition_observation",
  );
  const spatialEvidence = evidence.filter((record) => record.category === "rppg_spatial_stability");
  const inputIds = acquisitionEvidence.map((record) => record.id);
  const hasFailure = qualityConditions.some((condition) => condition.status === "FAIL");
  const traceOutcome =
    recordStatus === "AVAILABLE"
      ? ("SATISFIED" as const)
      : recordStatus === "INCONCLUSIVE"
        ? ("INCONCLUSIVE" as const)
        : recordStatus === "INSUFFICIENT_QUALITY"
          ? ("ABSTAINED" as const)
          : ("ABSTAINED" as const);

  const spatialInputIds = spatialEvidence.map((record) => record.id);
  const spatialOutcome =
    spatialRecordStatus === "AVAILABLE"
      ? ("SATISFIED" as const)
      : spatialRecordStatus === "INCONCLUSIVE"
        ? ("INCONCLUSIVE" as const)
        : ("ABSTAINED" as const);

  return EvidenceBundleSchema.parse({
    schemaVersion: EVIDENCE_SCHEMA_VERSION,
    evidence,
    ruleTraces: [
      {
        schemaVersion: EVIDENCE_SCHEMA_VERSION,
        id: "rppg-acquisition-quality-trace",
        ruleId: "meetshield-rppg-acquisition-gates-v1",
        ruleVersion: RPPG_ACQUISITION_CONFIG_VERSION,
        inputEvidenceIds: inputIds,
        conditions: [
          {
            id: "acquisition_temporal_coverage",
            description: "A usable temporal RGB series was observed.",
            evaluation:
              recordStatus === "AVAILABLE"
                ? ("TRUE" as const)
                : recordStatus === "INCONCLUSIVE"
                  ? ("UNKNOWN" as const)
                  : ("FALSE" as const),
            evidenceIds: inputIds,
          },
          {
            id: "acquisition_quality",
            description: "Acquisition quality screens passed or identified limitations.",
            evaluation: hasFailure ? "FALSE" : "TRUE",
            evidenceIds: inputIds,
          },
        ],
        outcome: traceOutcome,
        explanation:
          "The trace describes optical acquisition quality only; it does not estimate physiology.",
        abstentionReasons:
          traceOutcome === "SATISFIED"
            ? []
            : [
                "Acquisition did not meet a fully available optical acquisition state.",
                "No physiological or authenticity interpretation is permitted.",
              ],
        conflictingEvidenceIds: [],
      },
      {
        schemaVersion: EVIDENCE_SCHEMA_VERSION,
        id: "rppg-spatial-stability-trace",
        ruleId: RPPG_SPATIAL_STABILITY_VERSION,
        ruleVersion: RPPG_SPATIAL_STABILITY_VERSION,
        inputEvidenceIds: spatialInputIds,
        conditions: result.spatialStability.conditions.map((condition) => ({
          id: condition.id.toLowerCase(),
          description: condition.description,
          evaluation:
            condition.status === "PASS"
              ? ("TRUE" as const)
              : condition.status === "FAIL"
                ? ("FALSE" as const)
                : ("UNKNOWN" as const),
          evidenceIds: spatialInputIds,
        })),
        outcome: spatialOutcome,
        explanation:
          "The trace evaluates normalized candidate-ROI geometry only; displacement does not identify a movement cause or support identity, physiological, or authenticity claims.",
        abstentionReasons:
          spatialOutcome === "SATISFIED"
            ? []
            : [
                "Spatial coverage or ROI continuity was limited, unavailable, or insufficient.",
                "Subject movement, camera movement, and other displacement causes are not distinguished.",
              ],
        conflictingEvidenceIds: [],
      },
    ],
  });
}

function createFrameEvidenceRecord(
  observation: RppgChannelObservation,
  index: number,
  status: EvidenceRecord["status"],
  sourceInterval: EvidenceRecord["sourceInterval"],
): EvidenceRecord {
  const evaluated = status !== "UNAVAILABLE";
  const valid = status === "AVAILABLE";
  const conditionDescription =
    "Whether the frame passed the existing per-frame optical acquisition checks.";
  const rejectionReason = observation.reason;
  const observed = valid
    ? "Per-frame optical acquisition checks passed."
    : (rejectionReason ?? null);

  return EvidenceRecordSchema.parse({
    schemaVersion: EVIDENCE_SCHEMA_VERSION,
    id: `rppg-observation-${String(index + 1).padStart(4, "0")}`,
    branch: "RPPG",
    category: "rppg_acquisition_observation",
    status,
    measurement: {
      metric: "rppg_acquisition_frame_observation_count",
      value: valid ? 1 : null,
      unit: "frame",
    },
    sourceInterval,
    quality: {
      status: !evaluated ? "UNASSESSED" : valid ? "PASS" : "FAIL",
      conditions: [
        {
          id: "FRAME_OPTICAL_VALIDITY",
          status: !evaluated ? "NOT_EVALUATED" : valid ? "PASS" : "FAIL",
          description: conditionDescription,
          observed: evaluated ? observed : null,
        },
      ],
      summary: !evaluated
        ? "The acquisition processor did not complete; this partial frame is retained for audit only."
        : valid
          ? "One optical observation passed the per-frame acquisition checks."
          : "The attempted frame did not produce a valid optical observation.",
    },
    uncertainty: {
      kind: "NOT_QUANTIFIED",
      lowerBound: null,
      upperBound: null,
      unit: null,
      intervalCoverage: null,
      explanation:
        "This event record is not a physiological measurement and has no quantified uncertainty.",
    },
    method: {
      id: "browser-local-rppg-frame-acquisition",
      version: RPPG_ACQUISITION_ENGINE_VERSION,
      evaluationStatus: "EXPERIMENTAL",
      evaluationReference: null,
    },
    engine: {
      id: "meetshield-rppg-acquirer",
      version: RPPG_ACQUISITION_ENGINE_VERSION,
    },
    preprocessing: {
      id: "bounded-video-roi-acquisition",
      version: RPPG_ACQUISITION_CONFIG_VERSION,
      configuration: {
        nominalSampleRateHz: RPPG_TARGET_RATE_HZ,
        observationIndex: index,
        captureSequence: observation.captureSequence,
        requestedTimestampSec: observation.requestedTimestampSec,
        actualTimestampSec: observation.actualTimestampSec,
        roiKind: observation.roiKind,
        valid: observation.valid,
      },
    },
    explanation: {
      templateId: "rppg.acquisition-observation.experimental.v1",
      summary: !evaluated
        ? "The processor did not complete, so this partial frame is not promoted as a valid optical observation."
        : valid
          ? "One per-frame optical observation passed existing acquisition checks; this is not a physiological measurement."
          : rejectionReason
            ? "The attempted frame was rejected during optical acquisition; its recorded reason appears in the quality condition."
            : "The attempted frame was rejected during optical acquisition; no rejection reason was recorded.",
      limitations: [
        "Per-frame optical validity does not establish temporal-series quality, spatial stability, physiology, identity or authenticity.",
        "No media pixels, RGB channel means, face coordinates or landmarks are included in this per-frame record.",
      ],
    },
  });
}
