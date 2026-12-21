import { z } from "zod";

export const EVIDENCE_SCHEMA_VERSION = "meetshield-evidence-v1";

export const EVIDENCE_STATUS_SEMANTICS = {
  AVAILABLE: "A measurement was produced and its declared quality gate passed.",
  UNAVAILABLE: "The measurement could not be produced; its value must be null.",
  INSUFFICIENT_QUALITY:
    "A measurement cannot be interpreted because one or more required quality conditions failed.",
  INCONCLUSIVE: "A measurement may exist, but it does not support a reliable interpretation.",
} as const;

export const RULE_TRACE_OUTCOME_SEMANTICS = {
  SATISFIED: "The declared rule evaluated true; this is not an authenticity conclusion.",
  NOT_SATISFIED: "The declared rule evaluated false; this is not evidence of authenticity.",
  INCONCLUSIVE: "The rule could not support a reliable evaluation.",
  CONFLICTING: "Referenced inputs disagree; the trace makes no forced conclusion.",
  ABSTAINED: "The rule was not evaluated; one or more reasons for abstention are recorded.",
} as const;

const IdentifierSchema = z.string().trim().min(1);
const FiniteNumberSchema = z.number().finite();
const NullableFiniteNumberSchema = FiniteNumberSchema.nullable();

export const EvidenceBranchSchema = z.enum([
  "MEDIA_QUALITY",
  "AUDIO_SIGNAL",
  "AUDIO_VIDEO_SYNCHRONIZATION",
  "FACE_MOTION",
  "RPPG",
  "TEMPORAL_CONSISTENCY",
  "EVIDENCE_FUSION",
]);

export const EvidenceMeasurementSchema = z.object({
  metric: IdentifierSchema,
  value: NullableFiniteNumberSchema,
  unit: IdentifierSchema,
});

export const SourceMediaTimeBaseSchema = z.object({
  stream: z.enum(["AUDIO", "VIDEO", "CONTAINER", "UNKNOWN"]),
  clockId: IdentifierSchema,
  origin: z.enum([
    "HTML_MEDIA_TIMELINE",
    "DECODED_STREAM_ZERO",
    "CONTAINER_PRESENTATION",
    "UNSPECIFIED",
  ]),
  description: IdentifierSchema,
});

export const SourceMediaTimeIntervalSchema = z
  .object({
    timeBase: SourceMediaTimeBaseSchema,
    startSec: z.number().finite().nonnegative(),
    endSec: z.number().finite().nonnegative(),
    requestedStartSec: z.number().finite().nonnegative().optional(),
    requestedEndSec: z.number().finite().nonnegative().optional(),
  })
  .refine((interval) => interval.endSec >= interval.startSec, {
    message: "Source-media interval end must be at or after its start.",
    path: ["endSec"],
  })
  .superRefine((interval, context) => {
    if (
      interval.requestedStartSec !== undefined &&
      interval.requestedEndSec !== undefined &&
      interval.requestedEndSec < interval.requestedStartSec
    ) {
      context.addIssue({
        code: "custom",
        message: "Requested source-media interval end must be at or after its start.",
        path: ["requestedEndSec"],
      });
    }
  });

export const QualityConditionSchema = z.object({
  id: IdentifierSchema,
  status: z.enum(["PASS", "FAIL", "NOT_EVALUATED"]),
  description: IdentifierSchema,
  observed: z.string().nullable(),
});

export const EvidenceQualitySchema = z
  .object({
    status: z.enum(["PASS", "LIMITED", "FAIL", "UNASSESSED"]),
    conditions: z.array(QualityConditionSchema),
    summary: IdentifierSchema,
  })
  .superRefine((quality, context) => {
    const hasFailure = quality.conditions.some((condition) => condition.status === "FAIL");
    if (quality.status === "FAIL" && !hasFailure) {
      context.addIssue({
        code: "custom",
        message: "Failed quality assessment must identify at least one failed condition.",
        path: ["conditions"],
      });
    }
    if (quality.status !== "FAIL" && hasFailure) {
      context.addIssue({
        code: "custom",
        message: "A failed condition requires the overall quality status to be FAIL.",
        path: ["status"],
      });
    }
    if (
      quality.status === "UNASSESSED" &&
      quality.conditions.some((condition) => condition.status !== "NOT_EVALUATED")
    ) {
      context.addIssue({
        code: "custom",
        message: "Unassessed quality conditions must all be marked NOT_EVALUATED.",
        path: ["conditions"],
      });
    }
  });

export const EvidenceUncertaintySchema = z
  .object({
    kind: z.enum(["NOT_QUANTIFIED", "QUALITATIVE", "INTERVAL"]),
    lowerBound: NullableFiniteNumberSchema,
    upperBound: NullableFiniteNumberSchema,
    unit: z.string().trim().min(1).nullable(),
    intervalCoverage: z.number().finite().min(0).max(1).nullable(),
    explanation: IdentifierSchema,
  })
  .superRefine((uncertainty, context) => {
    if (uncertainty.kind === "INTERVAL") {
      if (
        uncertainty.lowerBound === null ||
        uncertainty.upperBound === null ||
        uncertainty.unit === null
      ) {
        context.addIssue({
          code: "custom",
          message: "Interval uncertainty requires finite bounds and a unit.",
        });
      } else if (uncertainty.upperBound < uncertainty.lowerBound) {
        context.addIssue({
          code: "custom",
          message: "Uncertainty interval upper bound must be at or above its lower bound.",
          path: ["upperBound"],
        });
      }
    } else if (
      uncertainty.lowerBound !== null ||
      uncertainty.upperBound !== null ||
      uncertainty.unit !== null ||
      uncertainty.intervalCoverage !== null
    ) {
      context.addIssue({
        code: "custom",
        message: "Numeric uncertainty bounds and confidence are only valid for INTERVAL.",
      });
    }
  });

export const EvidenceMethodSchema = z
  .object({
    id: IdentifierSchema,
    version: IdentifierSchema,
    evaluationStatus: z.enum(["NOT_EVALUATED", "EXPERIMENTAL", "INDEPENDENTLY_EVALUATED"]),
    evaluationReference: IdentifierSchema.nullable(),
  })
  .refine(
    (method) =>
      method.evaluationStatus !== "INDEPENDENTLY_EVALUATED" || method.evaluationReference !== null,
    {
      message: "Independently evaluated methods require a reference to their evaluation.",
      path: ["evaluationReference"],
    },
  );

export const EvidenceVersionSchema = z.object({
  id: IdentifierSchema,
  version: IdentifierSchema,
});

const ConfigurationValueSchema = z.union([z.string(), FiniteNumberSchema, z.boolean(), z.null()]);

export const EvidencePreprocessingSchema = z.object({
  id: IdentifierSchema,
  version: IdentifierSchema,
  configuration: z.record(z.string(), ConfigurationValueSchema),
});

export const EvidenceExplanationSchema = z.object({
  templateId: IdentifierSchema,
  summary: IdentifierSchema,
  limitations: z.array(IdentifierSchema),
});

export const EvidenceRecordSchema = z
  .object({
    schemaVersion: z.literal(EVIDENCE_SCHEMA_VERSION),
    id: IdentifierSchema,
    branch: EvidenceBranchSchema,
    category: IdentifierSchema,
    status: z.enum(["AVAILABLE", "UNAVAILABLE", "INSUFFICIENT_QUALITY", "INCONCLUSIVE"]),
    measurement: EvidenceMeasurementSchema,
    sourceInterval: SourceMediaTimeIntervalSchema.nullable(),
    quality: EvidenceQualitySchema,
    uncertainty: EvidenceUncertaintySchema,
    method: EvidenceMethodSchema,
    engine: EvidenceVersionSchema,
    preprocessing: EvidencePreprocessingSchema,
    explanation: EvidenceExplanationSchema,
  })
  .superRefine((evidence, context) => {
    if (evidence.status === "AVAILABLE") {
      if (evidence.measurement.value === null) {
        context.addIssue({
          code: "custom",
          message: "Available evidence requires a measured value.",
          path: ["measurement", "value"],
        });
      }
      if (evidence.quality.status !== "PASS") {
        context.addIssue({
          code: "custom",
          message: "Available evidence requires a passing quality assessment.",
          path: ["quality", "status"],
        });
      }
    }

    if (evidence.status === "UNAVAILABLE" && evidence.measurement.value !== null) {
      context.addIssue({
        code: "custom",
        message: "Unavailable evidence must preserve its measurement as null.",
        path: ["measurement", "value"],
      });
    }

    if (evidence.status === "INSUFFICIENT_QUALITY" && evidence.quality.status !== "FAIL") {
      context.addIssue({
        code: "custom",
        message: "Insufficient-quality evidence requires failed quality conditions.",
        path: ["quality"],
      });
    }

    if (evidence.status === "INCONCLUSIVE" && evidence.explanation.limitations.length === 0) {
      context.addIssue({
        code: "custom",
        message: "Inconclusive evidence must state at least one interpretation limitation.",
        path: ["explanation", "limitations"],
      });
    }
  });

export const RuleTraceConditionSchema = z.object({
  id: IdentifierSchema,
  description: IdentifierSchema,
  evaluation: z.enum(["TRUE", "FALSE", "UNKNOWN"]),
  evidenceIds: z.array(IdentifierSchema).min(1),
});

export const RuleTraceSchema = z
  .object({
    schemaVersion: z.literal(EVIDENCE_SCHEMA_VERSION),
    id: IdentifierSchema,
    ruleId: IdentifierSchema,
    ruleVersion: IdentifierSchema,
    inputEvidenceIds: z.array(IdentifierSchema).min(1),
    conditions: z.array(RuleTraceConditionSchema).min(1),
    outcome: z.enum(["SATISFIED", "NOT_SATISFIED", "INCONCLUSIVE", "CONFLICTING", "ABSTAINED"]),
    explanation: IdentifierSchema,
    abstentionReasons: z.array(IdentifierSchema),
    conflictingEvidenceIds: z.array(IdentifierSchema),
  })
  .superRefine((trace, context) => {
    const unique = (values: string[]) => new Set(values).size === values.length;
    if (!unique(trace.inputEvidenceIds)) {
      context.addIssue({
        code: "custom",
        message: "Rule input evidence references must be unique.",
        path: ["inputEvidenceIds"],
      });
    }
    if (!unique(trace.conflictingEvidenceIds)) {
      context.addIssue({
        code: "custom",
        message: "Conflicting evidence references must be unique.",
        path: ["conflictingEvidenceIds"],
      });
    }
    trace.conditions.forEach((condition, index) => {
      if (!unique(condition.evidenceIds)) {
        context.addIssue({
          code: "custom",
          message: "Condition evidence references must be unique.",
          path: ["conditions", index, "evidenceIds"],
        });
      }
      if (condition.evidenceIds.some((id) => !trace.inputEvidenceIds.includes(id))) {
        context.addIssue({
          code: "custom",
          message: "Condition evidence references must be listed as rule inputs.",
          path: ["conditions", index, "evidenceIds"],
        });
      }
    });

    if (trace.outcome === "CONFLICTING" && trace.conflictingEvidenceIds.length < 2) {
      context.addIssue({
        code: "custom",
        message: "Conflicting outcome requires references to at least two evidence records.",
        path: ["conflictingEvidenceIds"],
      });
    }
    if (trace.outcome !== "CONFLICTING" && trace.conflictingEvidenceIds.length > 0) {
      context.addIssue({
        code: "custom",
        message: "Conflicting evidence references require a CONFLICTING outcome.",
        path: ["conflictingEvidenceIds"],
      });
    }
    if (
      (trace.outcome === "ABSTAINED" || trace.outcome === "INCONCLUSIVE") &&
      trace.abstentionReasons.length === 0
    ) {
      context.addIssue({
        code: "custom",
        message: "Abstained or inconclusive rule traces must explain why.",
        path: ["abstentionReasons"],
      });
    }
    if (
      trace.outcome !== "ABSTAINED" &&
      trace.outcome !== "INCONCLUSIVE" &&
      trace.abstentionReasons.length > 0
    ) {
      context.addIssue({
        code: "custom",
        message: "Abstention reasons require an ABSTAINED or INCONCLUSIVE outcome.",
        path: ["abstentionReasons"],
      });
    }
  });

export const EvidenceBundleSchema = z
  .object({
    schemaVersion: z.literal(EVIDENCE_SCHEMA_VERSION),
    evidence: z.array(EvidenceRecordSchema),
    ruleTraces: z.array(RuleTraceSchema),
  })
  .superRefine((bundle, context) => {
    const evidenceIds = new Set(bundle.evidence.map((evidence) => evidence.id));
    if (evidenceIds.size !== bundle.evidence.length) {
      context.addIssue({
        code: "custom",
        message: "Evidence record identifiers must be unique within a bundle.",
        path: ["evidence"],
      });
    }

    const traceIds = new Set(bundle.ruleTraces.map((trace) => trace.id));
    if (traceIds.size !== bundle.ruleTraces.length) {
      context.addIssue({
        code: "custom",
        message: "Rule trace identifiers must be unique within a bundle.",
        path: ["ruleTraces"],
      });
    }

    bundle.ruleTraces.forEach((trace, index) => {
      const references = [
        ...trace.inputEvidenceIds,
        ...trace.conflictingEvidenceIds,
        ...trace.conditions.flatMap((condition) => condition.evidenceIds),
      ];
      if (references.some((id) => !evidenceIds.has(id))) {
        context.addIssue({
          code: "custom",
          message: "Rule traces may reference only evidence records in this bundle.",
          path: ["ruleTraces", index],
        });
      }
    });
  });

export type EvidenceBranch = z.infer<typeof EvidenceBranchSchema>;
export type EvidenceRecord = z.infer<typeof EvidenceRecordSchema>;
export type EvidenceBundle = z.infer<typeof EvidenceBundleSchema>;
export type RuleTrace = z.infer<typeof RuleTraceSchema>;
