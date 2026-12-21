import { describe, expect, it } from "vitest";

import {
  EVIDENCE_FUSION_RULE_ID,
  EVIDENCE_FUSION_RULE_VERSION,
  addConservativeFusionOutcome,
} from "@/lib/forensic/evidence-fusion";
import {
  EVIDENCE_SCHEMA_VERSION,
  EvidenceBundleSchema,
  EvidenceRecordSchema,
  type EvidenceBranch,
  type EvidenceRecord,
} from "@/lib/forensic/evidence-schema";

function makeBranchEvidence(
  branch: EvidenceBranch,
  independentlyEvaluated: boolean,
): EvidenceRecord {
  return EvidenceRecordSchema.parse({
    schemaVersion: EVIDENCE_SCHEMA_VERSION,
    id: `${branch.toLowerCase()}-input`,
    branch,
    category: "test_summary",
    status: "AVAILABLE",
    measurement: { metric: "test_measurement", value: 1, unit: "count" },
    sourceInterval: {
      timeBase: {
        stream: branch === "AUDIO_VIDEO_SYNCHRONIZATION" ? "CONTAINER" : "VIDEO",
        clockId: `${branch.toLowerCase()}-clock`,
        origin:
          branch === "AUDIO_VIDEO_SYNCHRONIZATION"
            ? "CONTAINER_PRESENTATION"
            : "HTML_MEDIA_TIMELINE",
        description: "Synthetic evidence time base for deterministic rule testing.",
      },
      startSec: 0,
      endSec: 1,
    },
    quality: {
      status: "PASS",
      conditions: [
        {
          id: "test-quality",
          status: "PASS",
          description: "Test input is available.",
          observed: "1",
        },
      ],
      summary: "Test input quality passed.",
    },
    uncertainty: {
      kind: "NOT_QUANTIFIED",
      lowerBound: null,
      upperBound: null,
      unit: null,
      intervalCoverage: null,
      explanation: "Test uncertainty is not quantified.",
    },
    method: {
      id: `${branch.toLowerCase()}-method`,
      version: "test-v1",
      evaluationStatus: independentlyEvaluated ? "INDEPENDENTLY_EVALUATED" : "EXPERIMENTAL",
      evaluationReference: independentlyEvaluated ? "controlled-test-reference" : null,
    },
    engine: { id: "test-engine", version: "test-v1" },
    preprocessing: { id: "test-preprocessing", version: "test-v1", configuration: {} },
    explanation: {
      templateId: "test.v1",
      summary: "Synthetic evidence for deterministic fusion-rule testing.",
      limitations: ["This is a test fixture, not real evidence."],
    },
  });
}

describe("conservative multimodal fusion", () => {
  it("records an inconclusive, traceable abstention for unvalidated branch evidence", () => {
    const input = EvidenceBundleSchema.parse({
      schemaVersion: EVIDENCE_SCHEMA_VERSION,
      evidence: [
        makeBranchEvidence("AUDIO_VIDEO_SYNCHRONIZATION", false),
        makeBranchEvidence("RPPG", false),
      ],
      ruleTraces: [],
    });

    const result = addConservativeFusionOutcome(input);
    const fusionEvidence = result.evidence.find((record) => record.branch === "EVIDENCE_FUSION");
    const trace = result.ruleTraces.find(
      (ruleTrace) => ruleTrace.ruleId === EVIDENCE_FUSION_RULE_ID,
    );

    expect(fusionEvidence).toMatchObject({
      id: "conservative-multimodal-fusion",
      status: "INCONCLUSIVE",
      measurement: { metric: "independently_evaluated_branch_count", value: 0 },
      method: {
        version: EVIDENCE_FUSION_RULE_VERSION,
        evaluationStatus: "NOT_EVALUATED",
      },
    });
    expect(trace).toMatchObject({
      outcome: "INCONCLUSIVE",
      inputEvidenceIds: ["audio_video_synchronization-input", "rppg-input"],
      conditions: [
        { id: "independently_evaluated_av_sync", evaluation: "FALSE" },
        { id: "independently_evaluated_rppg", evaluation: "FALSE" },
        { id: "validated_multimodal_policy", evaluation: "FALSE" },
      ],
    });
    expect(trace?.abstentionReasons.join(" ")).toContain("NO_INDICATORS_DETECTED are not emitted");
  });

  it("still abstains when both branch inputs claim independent evaluation", () => {
    const input = EvidenceBundleSchema.parse({
      schemaVersion: EVIDENCE_SCHEMA_VERSION,
      evidence: [
        makeBranchEvidence("AUDIO_VIDEO_SYNCHRONIZATION", true),
        makeBranchEvidence("RPPG", true),
      ],
      ruleTraces: [],
    });

    const result = addConservativeFusionOutcome(input);
    const fusionEvidence = result.evidence.find((record) => record.branch === "EVIDENCE_FUSION");
    const trace = result.ruleTraces.find(
      (ruleTrace) => ruleTrace.ruleId === EVIDENCE_FUSION_RULE_ID,
    );

    expect(fusionEvidence?.measurement.value).toBe(2);
    expect(trace?.conditions.slice(0, 2).map((condition) => condition.evaluation)).toEqual([
      "TRUE",
      "TRUE",
    ]);
    expect(trace?.conditions[2]).toMatchObject({
      id: "validated_multimodal_policy",
      evaluation: "FALSE",
    });
    expect(trace?.outcome).toBe("INCONCLUSIVE");
  });

  it("does not invent a fusion result when the evidence bundle is empty", () => {
    const input = EvidenceBundleSchema.parse({
      schemaVersion: EVIDENCE_SCHEMA_VERSION,
      evidence: [],
      ruleTraces: [],
    });

    expect(addConservativeFusionOutcome(input)).toBe(input);
  });

  it("tracks passing multimodal coverage, quality conflicts, and unavailable pretrained screening deterministically", () => {
    const facePassing = makeBranchEvidence("FACE_MOTION", false);
    const audioPassing = makeBranchEvidence("AUDIO_SIGNAL", false);
    const rppgFailing = EvidenceRecordSchema.parse({
      ...makeBranchEvidence("RPPG", false),
      id: "rppg-failing-quality",
      status: "INSUFFICIENT_QUALITY",
      measurement: { metric: "rppg_quality", value: null, unit: "ratio" },
      quality: {
        status: "FAIL",
        conditions: [
          {
            id: "MOTION_ASSESSMENT",
            status: "FAIL",
            description: "Motion exceeded screening tolerance.",
            observed: "high",
          },
        ],
        summary: "rPPG quality failed due to motion.",
      },
    });
    const unavailableVisualModel = EvidenceRecordSchema.parse({
      ...makeBranchEvidence("TEMPORAL_CONSISTENCY", false),
      id: "visual-pretrained-deepfake-screening",
      category: "visual_deepfake_model_screening",
      status: "UNAVAILABLE",
      measurement: { metric: "pretrained_visual_screening_score", value: null, unit: "ratio" },
      quality: { status: "UNASSESSED", conditions: [], summary: "No model deployed." },
      method: {
        id: "efficientnet-b0-deepfake-candidate",
        version: "meetshield-model-screening-v1",
        evaluationStatus: "NOT_EVALUATED",
        evaluationReference: null,
      },
    });

    const input = EvidenceBundleSchema.parse({
      schemaVersion: EVIDENCE_SCHEMA_VERSION,
      evidence: [facePassing, audioPassing, rppgFailing, unavailableVisualModel],
      ruleTraces: [],
    });

    const result = addConservativeFusionOutcome(input);
    const fusion = result.evidence.find((record) => record.branch === "EVIDENCE_FUSION");
    const trace = result.ruleTraces.find((item) => item.ruleId === EVIDENCE_FUSION_RULE_ID);
    const coverageTrace = result.ruleTraces.find(
      (item) => item.ruleId === "multimodal_quality_coverage_and_model_availability",
    );

    expect(fusion?.status).toBe("INCONCLUSIVE");
    expect(fusion?.quality.status).toBe("FAIL");
    expect(fusion?.preprocessing.configuration).toMatchObject({
      passingBranchCount: 2,
      qualityFailureCount: 1,
      unavailableModelCount: 1,
      pretrainedScreeningAvailable: false,
    });
    expect(trace?.outcome).toBe("INCONCLUSIVE");
    expect(trace?.conflictingEvidenceIds).toEqual([]);
    expect(coverageTrace?.outcome).toBe("CONFLICTING");
    expect(coverageTrace?.conflictingEvidenceIds).toContain("face_motion-input");
    expect(coverageTrace?.conflictingEvidenceIds).toContain("rppg-failing-quality");
    expect(
      coverageTrace?.conditions.find((c) => c.id === "multimodal_quality_coverage")?.evaluation,
    ).toBe("TRUE");
    expect(
      coverageTrace?.conditions.find((c) => c.id === "pretrained_model_screening_available")
        ?.evaluation,
    ).toBe("FALSE");
  });

  it("flags cross-modal divergence when executed visual and audio ONNX screening scores strongly disagree", () => {
    const visualAvailable = EvidenceRecordSchema.parse({
      ...makeBranchEvidence("TEMPORAL_CONSISTENCY", false),
      id: "visual-pretrained-deepfake-screening",
      category: "visual_deepfake_model_screening",
      status: "AVAILABLE",
      measurement: { metric: "pretrained_visual_screening_score", value: 0.88, unit: "ratio" },
      quality: { status: "PASS", conditions: [], summary: "ViT INT8 score available." },
    });
    const audioAvailable = EvidenceRecordSchema.parse({
      ...makeBranchEvidence("AUDIO_SIGNAL", false),
      id: "audio-pretrained-spoof-screening",
      category: "audio_spoof_model_screening",
      status: "AVAILABLE",
      measurement: { metric: "pretrained_audio_spoof_score", value: 0.08, unit: "ratio" },
      quality: { status: "PASS", conditions: [], summary: "AASIST score available." },
    });

    const input = EvidenceBundleSchema.parse({
      schemaVersion: EVIDENCE_SCHEMA_VERSION,
      evidence: [visualAvailable, audioAvailable],
      ruleTraces: [],
    });

    const result = addConservativeFusionOutcome(input);
    const fusion = result.evidence.find((record) => record.branch === "EVIDENCE_FUSION");
    const coverageTrace = result.ruleTraces.find(
      (item) => item.ruleId === "multimodal_quality_coverage_and_model_availability",
    );

    expect(fusion?.status).toBe("INCONCLUSIVE");
    expect(fusion?.preprocessing.configuration).toMatchObject({
      pretrainedScreeningAvailable: true,
      visualScreeningScore: 0.88,
      audioScreeningScore: 0.08,
    });
    expect(coverageTrace?.outcome).toBe("CONFLICTING");
    expect(coverageTrace?.conflictingEvidenceIds).toContain("visual-pretrained-deepfake-screening");
    expect(coverageTrace?.conflictingEvidenceIds).toContain("audio-pretrained-spoof-screening");
  });
});
