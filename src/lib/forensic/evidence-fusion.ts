import {
  EVIDENCE_SCHEMA_VERSION,
  EvidenceBundleSchema,
  EvidenceRecordSchema,
  RuleTraceSchema,
  type EvidenceBranch,
  type EvidenceBundle,
  type EvidenceRecord,
} from "@/lib/forensic/evidence-schema";

export const EVIDENCE_FUSION_RULE_ID = "meetshield-conservative-multimodal-fusion";
export const EVIDENCE_FUSION_RULE_VERSION = "meetshield-evidence-fusion-v1";

export interface MultimodalQualitySummary {
  totalNonFusionRecords: number;
  availablePassingBranches: EvidenceBranch[];
  qualityFailureIds: string[];
  unavailableModelIds: string[];
  conflictingEvidenceIds: string[];
  pretrainedScreeningAvailable: boolean;
  visualScreeningScore: number | null;
  audioScreeningScore: number | null;
  independentlyEvaluatedAvSyncCount: number;
  independentlyEvaluatedRppgCount: number;
  independentlyEvaluatedBranchCount: number;
}

function hasIndependentQualityResult(
  bundle: EvidenceBundle,
  branch: "AUDIO_VIDEO_SYNCHRONIZATION" | "RPPG",
): boolean {
  return bundle.evidence.some(
    (record) =>
      record.branch === branch &&
      record.status === "AVAILABLE" &&
      record.quality.status === "PASS" &&
      record.method.evaluationStatus === "INDEPENDENTLY_EVALUATED" &&
      Boolean(record.method.evaluationReference?.trim()),
  );
}

function countIndependentBranchRecords(
  bundle: EvidenceBundle,
  branch: "AUDIO_VIDEO_SYNCHRONIZATION" | "RPPG",
): number {
  return bundle.evidence.filter(
    (record) =>
      record.branch === branch &&
      record.status === "AVAILABLE" &&
      record.quality.status === "PASS" &&
      record.method.evaluationStatus === "INDEPENDENTLY_EVALUATED" &&
      Boolean(record.method.evaluationReference?.trim()),
  ).length;
}

export function summarizeMultimodalEvidenceQuality(
  bundle: EvidenceBundle,
): MultimodalQualitySummary {
  const nonFusion = bundle.evidence.filter((record) => record.branch !== "EVIDENCE_FUSION");
  const availablePassingBranches = Array.from(
    new Set(
      nonFusion
        .filter((record) => record.status === "AVAILABLE" && record.quality.status === "PASS")
        .map((record) => record.branch),
    ),
  );
  const qualityFailureIds = nonFusion
    .filter(
      (record) => record.status === "INSUFFICIENT_QUALITY" || record.quality.status === "FAIL",
    )
    .map((record) => record.id);
  const unavailableModelIds = nonFusion
    .filter(
      (record) =>
        (record.category === "visual_deepfake_model_screening" ||
          record.category === "audio_spoof_model_screening") &&
        record.status === "UNAVAILABLE",
    )
    .map((record) => record.id);
  const visualModelRecord = nonFusion.find(
    (record) =>
      record.category === "visual_deepfake_model_screening" &&
      record.status === "AVAILABLE" &&
      typeof record.measurement.value === "number",
  );
  const audioModelRecord = nonFusion.find(
    (record) =>
      record.category === "audio_spoof_model_screening" &&
      record.status === "AVAILABLE" &&
      typeof record.measurement.value === "number",
  );
  const visualScreeningScore =
    typeof visualModelRecord?.measurement.value === "number"
      ? visualModelRecord.measurement.value
      : null;
  const audioScreeningScore =
    typeof audioModelRecord?.measurement.value === "number"
      ? audioModelRecord.measurement.value
      : null;

  const pretrainedScreeningAvailable = Boolean(visualModelRecord || audioModelRecord);

  // Identify real cross-branch quality conflicts OR strong cross-modal screening divergence.
  const hasPassingVisual = nonFusion.some(
    (record) =>
      (record.branch === "FACE_MOTION" || record.branch === "MEDIA_QUALITY") &&
      record.status === "AVAILABLE" &&
      record.quality.status === "PASS",
  );
  const conflictIds = new Set<string>();
  if (hasPassingVisual && qualityFailureIds.length > 0) {
    for (const record of nonFusion) {
      if (
        ((record.branch === "FACE_MOTION" || record.branch === "MEDIA_QUALITY") &&
          record.status === "AVAILABLE" &&
          record.quality.status === "PASS") ||
        qualityFailureIds.includes(record.id)
      ) {
        conflictIds.add(record.id);
      }
    }
  }
  if (
    visualModelRecord &&
    audioModelRecord &&
    visualScreeningScore !== null &&
    audioScreeningScore !== null &&
    ((visualScreeningScore >= 0.7 && audioScreeningScore < 0.3) ||
      (audioScreeningScore >= 0.7 && visualScreeningScore < 0.3))
  ) {
    conflictIds.add(visualModelRecord.id);
    conflictIds.add(audioModelRecord.id);
  }
  const conflictingEvidenceIds = [...conflictIds].slice(0, 12);

  const independentlyEvaluatedAvSyncCount = countIndependentBranchRecords(
    bundle,
    "AUDIO_VIDEO_SYNCHRONIZATION",
  );
  const independentlyEvaluatedRppgCount = countIndependentBranchRecords(bundle, "RPPG");

  return {
    totalNonFusionRecords: nonFusion.length,
    availablePassingBranches,
    qualityFailureIds,
    unavailableModelIds,
    conflictingEvidenceIds,
    pretrainedScreeningAvailable,
    visualScreeningScore,
    audioScreeningScore,
    independentlyEvaluatedAvSyncCount,
    independentlyEvaluatedRppgCount,
    independentlyEvaluatedBranchCount:
      independentlyEvaluatedAvSyncCount + independentlyEvaluatedRppgCount,
  };
}

function deriveAbstentionReasons(
  bundle: EvidenceBundle,
  qualitySummary: MultimodalQualitySummary,
): string[] {
  const reasons: string[] = [];

  if (!hasIndependentQualityResult(bundle, "AUDIO_VIDEO_SYNCHRONIZATION")) {
    reasons.push(
      "No independently evaluated, passing-quality audio/video synchronization branch is available.",
    );
  }
  if (!hasIndependentQualityResult(bundle, "RPPG")) {
    reasons.push("No independently evaluated, passing-quality rPPG branch is available.");
  }
  if (qualitySummary.pretrainedScreeningAvailable) {
    reasons.push(
      `Browser-local ONNX screening signals executed experimentally (visual=${qualitySummary.visualScreeningScore !== null ? qualitySummary.visualScreeningScore.toFixed(4) : "UNAVAILABLE"}, audio=${qualitySummary.audioScreeningScore !== null ? qualitySummary.audioScreeningScore.toFixed(4) : "UNAVAILABLE"}); raw logits remain uncalibrated under unseen conferencing codecs.`,
    );
  } else if (qualitySummary.unavailableModelIds.length > 0) {
    reasons.push(
      "Pretrained visual deepfake and audio spoof screening models did not execute on this session (missing modality or unavailable WASM inference).",
    );
  }
  if (qualitySummary.qualityFailureIds.length > 0) {
    reasons.push(
      `${qualitySummary.qualityFailureIds.length} evidence record(s) failed quality thresholds or lacked sufficient signal quality, restricting cross-modal interpretation.`,
    );
  }
  reasons.push(
    "A multi-outcome evidence fusion policy has not been independently calibrated or validated; synthetic verdicts such as DEEPFAKE_SUSPECTED or NO_INDICATORS_DETECTED are not emitted.",
  );

  return reasons;
}

/**
 * Adds a deterministic, quality-aware conservative multimodal abstention outcome and rule
 * trace when branch evidence is present. It preserves existing evidence unchanged, tracks
 * measured branch readiness and quality conflicts, and abstains from authenticity verdicts
 * until all required multimodal branches and a fusion policy are independently evaluated.
 */
export function addConservativeFusionOutcome(bundle: EvidenceBundle): EvidenceBundle {
  if (bundle.evidence.length === 0) {
    return bundle;
  }

  const qualitySummary = summarizeMultimodalEvidenceQuality(bundle);
  const {
    independentlyEvaluatedAvSyncCount,
    independentlyEvaluatedRppgCount,
    independentlyEvaluatedBranchCount,
    availablePassingBranches,
    qualityFailureIds,
    unavailableModelIds,
    conflictingEvidenceIds,
    pretrainedScreeningAvailable,
  } = qualitySummary;
  const inputEvidenceIds = bundle.evidence.map((record) => record.id);
  const abstentionReasons = deriveAbstentionReasons(bundle, qualitySummary);
  const summary =
    qualityFailureIds.length > 0
      ? `Multimodal evidence fusion abstained cleanly (${availablePassingBranches.length} branch(es) passing quality, ${qualityFailureIds.length} record(s) failing quality, ${independentlyEvaluatedBranchCount} independently evaluated corroborating branch(es)). Outcome remains INCONCLUSIVE.`
      : `Multimodal evidence fusion abstained cleanly (${availablePassingBranches.length} branch(es) passing quality checks, ${independentlyEvaluatedBranchCount} independently evaluated corroborating branch(es)). Outcome remains INCONCLUSIVE.`;

  const fusionEvidence = EvidenceRecordSchema.parse({
    schemaVersion: EVIDENCE_SCHEMA_VERSION,
    id: "conservative-multimodal-fusion",
    branch: "EVIDENCE_FUSION",
    category: "fusion_abstention",
    status: "INCONCLUSIVE",
    measurement: {
      metric: "independently_evaluated_branch_count",
      value: independentlyEvaluatedBranchCount,
      unit: "branches",
    },
    sourceInterval: null,
    quality: {
      status: qualityFailureIds.length > 0 ? "FAIL" : "UNASSESSED",
      conditions:
        qualityFailureIds.length > 0
          ? [
              {
                id: "MULTIMODAL_FUSION_VALIDATION",
                status: "NOT_EVALUATED",
                description:
                  "The multi-outcome fusion policy has not been independently evaluated.",
                observed: null,
              },
              {
                id: "MULTIMODAL_QUALITY_GATES",
                status: "FAIL",
                description:
                  "Checks whether supporting multimodal branches avoided quality failures.",
                observed: `${qualityFailureIds.length} failed`,
              },
            ]
          : [
              {
                id: "MULTIMODAL_FUSION_VALIDATION",
                status: "NOT_EVALUATED",
                description:
                  "The multi-outcome fusion policy has not been independently evaluated.",
                observed: null,
              },
            ],
      summary:
        qualityFailureIds.length > 0
          ? `${qualityFailureIds.length} branch input(s) reported insufficient quality; multi-outcome fusion remains unvalidated.`
          : "Fusion quality and classification behavior are not independently validated.",
    },
    uncertainty: {
      kind: "NOT_QUANTIFIED",
      lowerBound: null,
      upperBound: null,
      unit: null,
      intervalCoverage: null,
      explanation: "No validated fusion result exists from which to estimate uncertainty.",
    },
    method: {
      id: EVIDENCE_FUSION_RULE_ID,
      version: EVIDENCE_FUSION_RULE_VERSION,
      evaluationStatus: "NOT_EVALUATED",
      evaluationReference: null,
    },
    engine: {
      id: "meetshield-evidence-fusion",
      version: EVIDENCE_FUSION_RULE_VERSION,
    },
    preprocessing: {
      id: "independent-branch-eligibility",
      version: EVIDENCE_FUSION_RULE_VERSION,
      configuration: {
        independentlyEvaluatedAvSyncCount,
        independentlyEvaluatedRppgCount,
        independentlyEvaluatedBranchCount,
        passingBranchCount: availablePassingBranches.length,
        passingBranches: availablePassingBranches.join(",") || "NONE",
        qualityFailureCount: qualityFailureIds.length,
        unavailableModelCount: unavailableModelIds.length,
        pretrainedScreeningAvailable,
        visualScreeningScore: qualitySummary.visualScreeningScore,
        audioScreeningScore: qualitySummary.audioScreeningScore,
      },
    },
    explanation: {
      templateId: "fusion.conservative-abstention.v1",
      summary,
      limitations: [
        "This conservative software guard is not an AV-sync or physiological finding.",
        "No manipulation or absence-of-manipulation inference is made.",
        ...abstentionReasons,
      ],
    },
  });

  const fusionTrace = RuleTraceSchema.parse({
    schemaVersion: EVIDENCE_SCHEMA_VERSION,
    id: "conservative-multimodal-fusion-trace",
    ruleId: EVIDENCE_FUSION_RULE_ID,
    ruleVersion: EVIDENCE_FUSION_RULE_VERSION,
    inputEvidenceIds,
    conditions: [
      {
        id: "independently_evaluated_av_sync",
        description:
          "At least one available, passing-quality, independently evaluated AV synchronization result is present.",
        evaluation: independentlyEvaluatedAvSyncCount > 0 ? "TRUE" : "FALSE",
        evidenceIds: inputEvidenceIds,
      },
      {
        id: "independently_evaluated_rppg",
        description:
          "At least one available, passing-quality, independently evaluated rPPG result is present.",
        evaluation: independentlyEvaluatedRppgCount > 0 ? "TRUE" : "FALSE",
        evidenceIds: inputEvidenceIds,
      },
      {
        id: "validated_multimodal_policy",
        description: "A reviewed, independently validated multi-outcome fusion policy is enabled.",
        evaluation: "FALSE",
        evidenceIds: inputEvidenceIds,
      },
    ],
    outcome: "INCONCLUSIVE",
    explanation: summary,
    abstentionReasons,
    conflictingEvidenceIds: [],
  });

  const hasConflictOutcome = conflictingEvidenceIds.length >= 2;
  const qualityCoverageTrace = RuleTraceSchema.parse({
    schemaVersion: EVIDENCE_SCHEMA_VERSION,
    id: "multimodal-quality-coverage-trace",
    ruleId: "multimodal_quality_coverage_and_model_availability",
    ruleVersion: EVIDENCE_FUSION_RULE_VERSION,
    inputEvidenceIds,
    conditions: [
      {
        id: "multimodal_quality_coverage",
        description:
          "At least two distinct measured evidence branches satisfied quality checks in this bundle.",
        evaluation: availablePassingBranches.length >= 2 ? "TRUE" : "FALSE",
        evidenceIds: inputEvidenceIds,
      },
      {
        id: "pretrained_model_screening_available",
        description:
          "A verified, independently evaluated pretrained visual or audio screening model produced an output.",
        evaluation: pretrainedScreeningAvailable ? "TRUE" : "FALSE",
        evidenceIds: unavailableModelIds.length > 0 ? unavailableModelIds : inputEvidenceIds,
      },
    ],
    outcome: hasConflictOutcome ? "CONFLICTING" : "INCONCLUSIVE",
    explanation: summary,
    abstentionReasons: hasConflictOutcome ? [] : abstentionReasons,
    conflictingEvidenceIds: hasConflictOutcome ? conflictingEvidenceIds : [],
  });

  return EvidenceBundleSchema.parse({
    ...bundle,
    evidence: [...bundle.evidence, fusionEvidence],
    ruleTraces: [...bundle.ruleTraces, fusionTrace, qualityCoverageTrace],
  });
}
