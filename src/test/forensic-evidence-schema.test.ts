import { describe, expect, it } from "vitest";

import {
  EVIDENCE_SCHEMA_VERSION,
  EvidenceBundleSchema,
  EvidenceRecordSchema,
  RuleTraceSchema,
  type EvidenceRecord,
  type RuleTrace,
} from "@/lib/forensic/evidence-schema";

function makeEvidence(overrides: Partial<EvidenceRecord> = {}): EvidenceRecord {
  return {
    schemaVersion: EVIDENCE_SCHEMA_VERSION,
    id: "evidence-video-1",
    branch: "MEDIA_QUALITY",
    category: "sampled_brightness",
    status: "AVAILABLE",
    measurement: { metric: "mean_luminance", value: 120, unit: "luma_0_255" },
    sourceInterval: {
      timeBase: {
        stream: "VIDEO",
        clockId: "video-html-media-timeline",
        origin: "HTML_MEDIA_TIMELINE",
        description: "HTML video element timeline; seek target timestamps.",
      },
      startSec: 1.25,
      endSec: 1.5,
    },
    quality: {
      status: "PASS",
      conditions: [
        {
          id: "frame-decode",
          status: "PASS",
          description: "A sampled frame decoded successfully.",
          observed: null,
        },
      ],
      summary: "The declared sampling quality checks passed.",
    },
    uncertainty: {
      kind: "NOT_QUANTIFIED",
      lowerBound: null,
      upperBound: null,
      unit: null,
      intervalCoverage: null,
      explanation: "No empirical uncertainty estimate is available.",
    },
    method: {
      id: "basic-luminance-sampler",
      version: "1",
      evaluationStatus: "EXPERIMENTAL",
      evaluationReference: null,
    },
    engine: { id: "meetshield-browser-sampler", version: "4" },
    preprocessing: { id: "frame-downsample", version: "1", configuration: { width: 160 } },
    explanation: {
      templateId: "quality.mean-luminance.v1",
      summary: "Mean brightness was measured on the sampled frame.",
      limitations: ["This measurement is not a manipulation indicator."],
    },
    ...overrides,
  };
}

function makeTrace(overrides: Partial<RuleTrace> = {}): RuleTrace {
  return {
    schemaVersion: EVIDENCE_SCHEMA_VERSION,
    id: "trace-1",
    ruleId: "quality-example",
    ruleVersion: "1",
    inputEvidenceIds: ["evidence-video-1"],
    conditions: [
      {
        id: "quality-check",
        description: "A quality record was available to the rule.",
        evaluation: "TRUE",
        evidenceIds: ["evidence-video-1"],
      },
    ],
    outcome: "SATISFIED",
    explanation: "The rule condition was satisfied; this is not an authenticity verdict.",
    abstentionReasons: [],
    conflictingEvidenceIds: [],
    ...overrides,
  };
}

describe("versioned forensic evidence schema", () => {
  it("accepts a complete experimental evidence record without upgrading its evaluation status", () => {
    const evidence = makeEvidence();

    expect(EvidenceRecordSchema.safeParse(evidence).success).toBe(true);
    expect(evidence.method.evaluationStatus).toBe("EXPERIMENTAL");
  });

  it("requires an evaluation reference before labeling a method independently evaluated", () => {
    const experimentalMethod = makeEvidence().method;

    expect(
      EvidenceRecordSchema.safeParse(
        makeEvidence({
          method: {
            ...experimentalMethod,
            evaluationStatus: "INDEPENDENTLY_EVALUATED",
            evaluationReference: null,
          },
        }),
      ).success,
    ).toBe(false);
  });

  it("rejects unavailable records with a non-null measurement and available records with null", () => {
    expect(
      EvidenceRecordSchema.safeParse(
        makeEvidence({ status: "UNAVAILABLE", measurement: { metric: "x", value: 0, unit: "u" } }),
      ).success,
    ).toBe(false);
    expect(
      EvidenceRecordSchema.safeParse(
        makeEvidence({ measurement: { metric: "x", value: null, unit: "u" } }),
      ).success,
    ).toBe(false);
  });

  it("preserves null as unavailable measurement data rather than treating it as zero", () => {
    const parsed = EvidenceRecordSchema.parse(
      makeEvidence({
        status: "UNAVAILABLE",
        measurement: { metric: "pulse_rate", value: null, unit: "bpm" },
        quality: {
          status: "UNASSESSED",
          conditions: [
            {
              id: "face-detection",
              status: "NOT_EVALUATED",
              description: "Face detection was not run.",
              observed: null,
            },
          ],
          summary: "The branch could not run.",
        },
        explanation: {
          templateId: "branch.unavailable.v1",
          summary: "No compatible face-landmark method was run.",
          limitations: ["No physiological measurement exists."],
        },
      }),
    );

    expect(parsed.measurement.value).toBeNull();
    expect(parsed.measurement.value).not.toBe(0);
  });

  it("validates ordered source intervals and preserves distinct audio and video clocks", () => {
    const video = makeEvidence();
    const audio = makeEvidence({
      id: "evidence-audio-1",
      branch: "AUDIO_VIDEO_SYNCHRONIZATION",
      category: "audio_activity",
      sourceInterval: {
        timeBase: {
          stream: "AUDIO",
          clockId: "audio-decoded-zero-origin",
          origin: "DECODED_STREAM_ZERO",
          description: "Audio decoder zero-origin clock; container offset unverified.",
        },
        startSec: 1.2,
        endSec: 1.4,
      },
    });

    expect(EvidenceRecordSchema.safeParse(video).success).toBe(true);
    expect(EvidenceRecordSchema.safeParse(audio).success).toBe(true);
    expect(audio.sourceInterval?.timeBase.stream).not.toBe(video.sourceInterval?.timeBase.stream);
    expect(
      EvidenceRecordSchema.safeParse({
        ...video,
        sourceInterval: { ...video.sourceInterval, startSec: 2, endSec: 1 },
      }).success,
    ).toBe(false);
  });

  it("requires method, engine, preprocessing and uncertainty metadata", () => {
    const { method: _method, ...missingMethod } = makeEvidence();
    const { engine: _engine, ...missingEngine } = makeEvidence();
    const { preprocessing: _preprocessing, ...missingPreprocessing } = makeEvidence();
    const { uncertainty: _uncertainty, ...missingUncertainty } = makeEvidence();

    expect(EvidenceRecordSchema.safeParse(missingMethod).success).toBe(false);
    expect(EvidenceRecordSchema.safeParse(missingEngine).success).toBe(false);
    expect(EvidenceRecordSchema.safeParse(missingPreprocessing).success).toBe(false);
    expect(EvidenceRecordSchema.safeParse(missingUncertainty).success).toBe(false);
  });

  it("requires failed quality conditions for insufficient-quality evidence", () => {
    const evidence = makeEvidence({
      status: "INSUFFICIENT_QUALITY",
      quality: {
        status: "FAIL",
        conditions: [
          {
            id: "face-coverage",
            status: "FAIL",
            description: "Face coverage was below the required minimum.",
            observed: "0.12",
          },
        ],
        summary: "The face-coverage quality gate failed.",
      },
      explanation: {
        templateId: "branch.insufficient-quality.v1",
        summary: "The input is not suitable for interpretation.",
        limitations: ["The measured value is not interpreted."],
      },
    });

    expect(EvidenceRecordSchema.safeParse(evidence).success).toBe(true);
    expect(
      EvidenceRecordSchema.safeParse(
        makeEvidence({
          ...evidence,
          quality: { ...evidence.quality, status: "LIMITED" },
        }),
      ).success,
    ).toBe(false);
  });

  it("requires explanations for unavailable and inconclusive results", () => {
    const unavailable = makeEvidence({
      status: "UNAVAILABLE",
      measurement: { metric: "offset", value: null, unit: "ms" },
      quality: { status: "UNASSESSED", conditions: [], summary: "No branch checks were run." },
      explanation: {
        templateId: "branch.unavailable.v1",
        summary: "No audio decoder was available.",
        limitations: [],
      },
    });
    const inconclusive = makeEvidence({
      status: "INCONCLUSIVE",
      explanation: {
        templateId: "branch.inconclusive.v1",
        summary: "The measured signal cannot support a reliable interpretation.",
        limitations: ["The signal quality is below the empirically evaluated range."],
      },
    });

    expect(EvidenceRecordSchema.safeParse(unavailable).success).toBe(true);
    expect(EvidenceRecordSchema.safeParse(inconclusive).success).toBe(true);
    expect(
      EvidenceRecordSchema.safeParse({
        ...inconclusive,
        explanation: { ...inconclusive.explanation, limitations: [] },
      }).success,
    ).toBe(false);
  });

  it("represents conflicting evidence through references without forcing a verdict", () => {
    const video = makeEvidence();
    const audio = makeEvidence({
      id: "evidence-audio-1",
      branch: "AUDIO_VIDEO_SYNCHRONIZATION",
      category: "speech_activity",
      sourceInterval: null,
    });
    const trace = makeTrace({
      inputEvidenceIds: [video.id, audio.id],
      conditions: [
        {
          id: "branch-disagreement",
          description: "Independent branch observations disagree.",
          evaluation: "UNKNOWN",
          evidenceIds: [video.id, audio.id],
        },
      ],
      outcome: "CONFLICTING",
      conflictingEvidenceIds: [video.id, audio.id],
      explanation: "The referenced observations conflict; no authenticity conclusion is made.",
    });

    expect(
      EvidenceBundleSchema.safeParse({
        schemaVersion: EVIDENCE_SCHEMA_VERSION,
        evidence: [video, audio],
        ruleTraces: [trace],
      }).success,
    ).toBe(true);
  });

  it("validates rule-trace abstention reasons and evidence references", () => {
    const abstained = makeTrace({
      outcome: "ABSTAINED",
      abstentionReasons: ["Input quality was insufficient for the rule."],
    });

    expect(RuleTraceSchema.safeParse(abstained).success).toBe(true);
    expect(RuleTraceSchema.safeParse({ ...abstained, abstentionReasons: [] }).success).toBe(false);
    expect(
      RuleTraceSchema.safeParse({
        ...abstained,
        conditions: [
          {
            ...abstained.conditions[0],
            evidenceIds: ["unknown-evidence"],
          },
        ],
      }).success,
    ).toBe(false);
  });

  it("rejects rule traces referencing evidence absent from the bundle", () => {
    const trace = makeTrace({ inputEvidenceIds: ["missing-evidence"] });
    const bundle = {
      schemaVersion: EVIDENCE_SCHEMA_VERSION,
      evidence: [makeEvidence()],
      ruleTraces: [trace],
    };

    expect(EvidenceBundleSchema.safeParse(bundle).success).toBe(false);
  });
});
